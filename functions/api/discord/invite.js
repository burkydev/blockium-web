/**
 * Discord davet özeti.
 *
 * Davet kodu sunucuda çözülür ki tarayıcı doğrudan Discord'a istek atmasın
 * (CSP ve oran sınırı). Sonuç system_state tablosunda kısa süre önbelleklenir;
 * Discord yavaşlar veya kotaya takılırsa site eski değerle ayakta kalır.
 */

const INVITE_CODE = 'blockium';
const CACHE_KEY = 'discord.invite_snapshot';
const CACHE_SECONDS = 300;

function fallback() {
	return {
		configured: false,
		guildName: 'Blockium',
		guildId: null,
		icon: null,
		description: null,
		banner: null,
		memberCount: null,
		onlineCount: null,
		inviteUrl: `https://discord.gg/${INVITE_CODE}`,
	};
}

function snapshot(payload) {
	return {
		configured: true,
		guildName: payload.guild?.name || 'Blockium',
		guildId: payload.guild?.id || null,
		icon: payload.guild?.icon || null,
		description: payload.guild?.description || null,
		banner: payload.guild?.banner || null,
		memberCount: payload.approximate_member_count ?? null,
		onlineCount: payload.approximate_presence_count ?? null,
		inviteUrl: `https://discord.gg/${INVITE_CODE}`,
	};
}

async function readCache(env) {
	if (!env.DB) return null;
	try {
		const row = await env.DB.prepare('SELECT value FROM system_state WHERE key = ?')
			.bind(CACHE_KEY)
			.first();
		if (!row?.value) return null;
		const parsed = JSON.parse(row.value);
		if (!parsed || typeof parsed.at !== 'number') return null;
		if (Math.floor(Date.now() / 1000) - parsed.at > CACHE_SECONDS) return null;
		return parsed.data ?? null;
	} catch {
		return null;
	}
}

async function writeCache(env, data) {
	if (!env.DB) return;
	const now = Math.floor(Date.now() / 1000);
	try {
		await env.DB.prepare(
			`INSERT INTO system_state (key, value, updated_at) VALUES (?, ?, ?)
			 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
		)
			.bind(CACHE_KEY, JSON.stringify({ at: now, data }), now)
			.run();
	} catch {
		// Önbellek yazılamazsa yanıt yine döner.
	}
}

export async function onRequestGet({ env }) {
	const cached = await readCache(env);
	if (cached) {
		return new Response(JSON.stringify(cached), {
			headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60' },
		});
	}

	try {
		const headers = {
			accept: 'application/json',
			'user-agent': 'BlockiumSite/1.0 (+https://blockium.com.tr)',
		};
		if (env.DISCORD_BOT_TOKEN) headers.authorization = `Bot ${env.DISCORD_BOT_TOKEN}`;
		const response = await fetch(`https://discord.com/api/v10/invites/${INVITE_CODE}?with_counts=true`, { headers });
		if (!response.ok) throw new Error(`HTTP ${response.status}`);

		const data = snapshot(await response.json());
		await writeCache(env, data);

		return new Response(JSON.stringify(data), {
			headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60' },
		});
	} catch {
		// Discord'a ulaşılamadı: sayfa yine de çalışsın, sayılar gizlenir.
		return new Response(JSON.stringify(fallback()), {
			headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
		});
	}
}
