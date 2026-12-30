import { apiError, nowSeconds, requireServiceToken } from '../../../_lib/service.js';
import { json, audit, randomToken, sha256Hex } from '../../../_lib/index.js';
import { timingSafeEqual } from '../../../_lib/auth.js';

const CODE_TTL_SECONDS = 600;
const MAX_ATTEMPTS = 5;

function normalizeCode(value) {
	return String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Discord <-> Blockium hesap eşleştirmesi.
 * Kod tek gerçek kaynaktır: API üretir, bot DM ile iletir, API doğrular.
 * Kod düz metin saklanmaz, yalnızca SHA-256 özeti tutulur.
 */
export async function onRequestPost({ request, env }) {
	const auth = await requireServiceToken(request, env);
	if (auth.error) return auth.error;

	const body = await request.json().catch(() => null);
	if (!body) return apiError('Gövde eksik.');

	const discordId = String(body.userId || '').trim();
	if (!/^\d{15,25}$/.test(discordId)) return apiError('Geçersiz Discord ID.');

	if (body.action === 'verify') {
		return verifyLink(env, discordId, body.code);
	}

	// Varsayılan eylem: yeni kod üret.
	const now = nowSeconds();

	// Kısa süre içinde tekrar istemeyi engelle.
	const last = await env.DB.prepare(
		'SELECT created_at FROM discord_link_codes WHERE discord_id = ? ORDER BY created_at DESC LIMIT 1',
	)
		.bind(discordId)
		.first();
	if (last && now - last.created_at < 30) {
		return apiError('Çok sık kod istendi, biraz bekle.', 429, 'cooldown');
	}

	const existing = await env.DB.prepare('SELECT blockium_id FROM discord_links WHERE discord_id = ?')
		.bind(discordId)
		.first();

	// 6 karakter, karışmayan alfabe.
	const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
	const bytes = crypto.getRandomValues(new Uint8Array(6));
	let code = '';
	for (const byte of bytes) code += alphabet[byte % alphabet.length];

	await env.DB.prepare('DELETE FROM discord_link_codes WHERE discord_id = ?').bind(discordId).run();
	await env.DB.prepare(
		'INSERT INTO discord_link_codes (code_hash, discord_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
	)
		.bind(await sha256Hex(normalizeCode(code)), discordId, now, now + CODE_TTL_SECONDS)
		.run();

	return json({
		code,
		expiresAt: (now + CODE_TTL_SECONDS) * 1000,
		alreadyLinked: Boolean(existing),
		blockiumId: existing?.blockium_id ?? null,
	});
}

async function verifyLink(env, discordId, rawCode) {
	const code = normalizeCode(rawCode);
	if (code.length < 4) return apiError('Geçersiz kod.', 400, 'invalid_code');

	const now = nowSeconds();
	const row = await env.DB.prepare('SELECT * FROM discord_link_codes WHERE discord_id = ?')
		.bind(discordId)
		.first();

	if (!row || row.expires_at <= now) {
		return apiError('Kodun süresi doldu.', 400, 'expired');
	}

	const hash = await sha256Hex(code);
	if (!timingSafeEqual(hash, String(row.code_hash || ''))) {
		const key = `fail:${discordId}`;
		const attempts = await env.DB.prepare(
			'SELECT COUNT(*) AS count FROM audit_log WHERE actor_discord_id = ? AND action = ? AND created_at > ?',
		)
			.bind(discordId, `link-fail:${key}`, now - CODE_TTL_SECONDS)
			.first();

		await env.DB.prepare(
			'INSERT INTO audit_log (actor_discord_id, action, target, detail, created_at) VALUES (?, ?, ?, ?, ?)',
		)
			.bind(discordId, `link-fail:${key}`, discordId, 'wrong-code', now)
			.run();

		const left = MAX_ATTEMPTS - (attempts?.count ?? 0) - 1;
		if (left <= 0) {
			await env.DB.prepare('DELETE FROM discord_link_codes WHERE discord_id = ?').bind(discordId).run();
			return apiError('Çok fazla hatalı deneme, kod iptal edildi.', 429, 'locked');
		}
		return apiError(`Kod eşleşmiyor. Kalan deneme: ${left}`, 400, 'invalid_code');
	}

	// Başarılı doğrulama: kayıt oluştur, kodu tüket.
	const blockiumId = String(env.DEFAULT_BLOCKIUM_PREFIX || 'blockium') + '-' + discordId.slice(-6);

	await env.DB.batch([
		env.DB.prepare(
			`INSERT INTO discord_links (discord_id, blockium_id, linked_at, updated_at)
			 VALUES (?, ?, ?, ?)
			 ON CONFLICT (discord_id) DO UPDATE SET updated_at = excluded.updated_at`,
		).bind(discordId, blockiumId, now, now),
		env.DB.prepare(
			'UPDATE discord_link_codes SET used_at = ? WHERE discord_id = ?',
		).bind(now, discordId),
	]);

	await audit(env, discordId, 'discord-link', discordId, blockiumId);

	return json({ ok: true, blockiumId, username: blockiumId });
}

export async function onRequestGet({ request, env, params }) {
	const auth = await requireServiceToken(request, env);
	if (auth.error) return auth.error;

	const discordId = params?.id;
	if (!/^\d{15,25}$/.test(String(discordId || ''))) return apiError('Geçersiz Discord ID.');

	const link = await env.DB.prepare('SELECT * FROM discord_links WHERE discord_id = ?')
		.bind(String(discordId))
		.first();

	return json({
		userId: discordId,
		linked: Boolean(link),
		blockiumId: link?.blockium_id ?? null,
		linkedAt: link ? link.linked_at * 1000 : null,
	});
}

export { randomToken };
