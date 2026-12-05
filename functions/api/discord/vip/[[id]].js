import {
	apiError,
	nowSeconds,
	publicVip,
	requireServiceToken,
} from '../../../_lib/service.js';
import { json, audit } from '../../../_lib/index.js';

const DURATIONS = {
	7: 7 * 86400,
	30: 30 * 86400,
	90: 90 * 86400,
	365: 365 * 86400,
};

/**
 * VIP'nin tek gerçek kaynağı. Discord botu buraya yazar, launcher ve web
 * sitesi buradan okur. Bot başarılı yanıt almadan Discord rolü vermez.
 */
export async function onRequestPost({ request, env }) {
	const auth = await requireServiceToken(request, env);
	if (auth.error) return auth.error;

	const body = await request.json().catch(() => null);
	const action = body?.action;
	if (!action) return apiError('Eylem belirtilmedi.');

	if (action === 'grant') {
		const discordId = String(body.userId || '').trim();
		if (!/^\d{15,25}$/.test(discordId)) return apiError('Geçersiz Discord ID.');

		const lifetime = Boolean(body.lifetime);
		const seconds = Number(body.durationSeconds) || 0;
		if (!lifetime && seconds < 3600) return apiError('Süre en az 1 saat olmalı.');

		const now = nowSeconds();
		const row = await env.DB.prepare('SELECT * FROM vip_memberships WHERE discord_id = ?')
			.bind(discordId)
			.first();

		// Süre, mevcut bitişin üzerine eklenir (uzatma davranışı).
		const currentEnd = row && row.active && !row.lifetime && row.expires_at > now ? row.expires_at : now;
		const expiresAt = lifetime ? null : currentEnd + seconds;

		await env.DB.prepare(
			`INSERT INTO vip_memberships (discord_id, tier, lifetime, granted_by, reason, started_at, expires_at, active, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
			 ON CONFLICT (discord_id) DO UPDATE SET
			   tier = excluded.tier,
			   lifetime = excluded.lifetime,
			   granted_by = excluded.granted_by,
			   reason = excluded.reason,
			   expires_at = excluded.expires_at,
			   active = 1,
			   updated_at = excluded.updated_at`,
		)
			.bind(
				discordId,
				String(body.tier || row?.tier || 'vip').slice(0, 32),
				lifetime ? 1 : 0,
				String(body.grantedBy || 'unknown').slice(0, 32),
				body.reason ? String(body.reason).slice(0, 300) : null,
				now,
				expiresAt,
				now,
			)
			.run();

		await audit(env, String(body.grantedBy || 'discord-bot'), 'vip-grant', discordId, lifetime ? 'lifetime' : String(seconds));

		const fresh = await env.DB.prepare('SELECT * FROM vip_memberships WHERE discord_id = ?')
			.bind(discordId)
			.first();
		return json({ ok: true, vip: publicVip(fresh) });
	}

	if (action === 'remove') {
		const discordId = String(body.userId || '').trim();
		if (!/^\d{15,25}$/.test(discordId)) return apiError('Geçersiz Discord ID.');

		await env.DB.prepare(
			'UPDATE vip_memberships SET active = 0, updated_at = ? WHERE discord_id = ?',
		)
			.bind(nowSeconds(), discordId)
			.run();

		await audit(env, String(body.removedBy || 'discord-bot'), 'vip-remove', discordId, body.reason || null);
		return json({ ok: true });
	}

	return apiError('Bilinmeyen eylem.');
}

/** Bot listesi ve tek üye sorgusu. */
export async function onRequestGet({ request, env, params }) {
	const auth = await requireServiceToken(request, env);
	if (auth.error) return auth.error;

	const url = new URL(request.url);
	const userId = params?.id || url.searchParams.get('userId');

	if (userId) {
		const now = nowSeconds();
		// Süresi geçmiş kayıtları ilk okumada pasifleştir.
		await env.DB.prepare(
			'UPDATE vip_memberships SET active = 0, updated_at = ? WHERE lifetime = 0 AND expires_at IS NOT NULL AND expires_at <= ? AND active = 1',
		)
			.bind(now, now)
			.run();

		const row = await env.DB.prepare('SELECT * FROM vip_memberships WHERE discord_id = ?')
			.bind(String(userId))
			.first();
		return json({ vip: row && row.active ? publicVip(row) : null });
	}

	const guildId = url.searchParams.get('guildId');
	const { results } = await env.DB.prepare(
		'SELECT * FROM vip_memberships WHERE active = 1 ORDER BY updated_at DESC LIMIT 200',
	).all();

	return json({
		guildId: guildId || null,
		members: (results || []).map(publicVip).filter(Boolean),
	});
}

export { DURATIONS };
