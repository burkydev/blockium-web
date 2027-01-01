import { json, loadVipMembership } from '../../_lib/index.js';

/**
 * Launcher oyuncu listesi: görünümünü yayınlamış hesaplar.
 *
 * Her kaydın sayısal bir genel kimliği (`id`) ve skin dokusunun adresi
 * (`skinUrl`) döner; launcher `id` alanını `/api/cosmetics/<id>/skin.png`
 * isteğinde kullanır. D1 satır kimliği (rowid) yalnızca bu genel kimlik
 * olarak dışa verilir; kullanıcı kimliği veya oturum bilgisi sızmaz.
 */

function parseJson(value, fallback) {
	if (!value) return fallback;
	try {
		return JSON.parse(value);
	} catch {
		return fallback;
	}
}

export async function onRequestGet({ env, request }) {
	const origin = new URL(request.url).origin;
	const { results } = await env.DB.prepare(
		`SELECT c.rowid AS public_id, c.user_id, c.player, c.skin IS NOT NULL AND c.skin != '' AS has_skin,
		        c.slim, c.cape_json, c.wings_json, c.updated_at,
		        u.username, u.global_name, u.avatar, COALESCE(u.provider, 'discord') AS provider,
		        (SELECT updated_at FROM user_avatars a WHERE a.user_id = u.discord_id) AS avatar_updated_at
		 FROM cosmetics_profiles c
		 JOIN users u ON u.discord_id = c.user_id
		 WHERE u.banned = 0
		 ORDER BY c.updated_at DESC
		 LIMIT 60`,
	).all();

	const players = [];
	for (const row of results || []) {
		const vip = await loadVipMembership(env, row.user_id);
		players.push({
			id: String(row.public_id),
			username: row.username || '',
			name: row.player || row.global_name || row.username || '',
			// Discord CDN adresi yerine kendi proxy'miz: yanıtta ham Discord ID'si
			// ve avatar hash'i görünmez.
			avatarUrl:
				row.avatar_updated_at || row.avatar
					? `${origin}/api/cosmetics/${row.public_id}/avatar.png?v=${
							row.avatar_updated_at || row.updated_at
						}`
					: null,
			provider: row.provider,
			vip: vip.vip,
			vipTier: vip.vipTier,
			slim: Boolean(row.slim),
			hasSkin: Boolean(row.has_skin),
			skinUrl: row.has_skin
				? `${origin}/api/cosmetics/${row.public_id}/skin.png?v=${row.updated_at}`
				: null,
			cape: parseJson(row.cape_json, null),
			wings: parseJson(row.wings_json, null),
			updatedAt: row.updated_at,
		});
	}

	return json({ players });
}
