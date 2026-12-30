import { json } from '../../_lib/index.js';

/**
 * Launcher sunucu listesi. Giriş gerekmez; yalnızca yayında ve sıralı
 * kayıtlar döner.
 *
 * ingame = 1 olan kayıtlar "sponsor sunucu"dur: launcher'ın Sunucular
 * sekmesinde sponsor rozetiyle öne çıkarılır. `sortOrder` panelde girilen
 * sıralamayı taşır; launcher listeyi bu değere göre dizer.
 */
export async function onRequestGet({ env }) {
	const { results } = await env.DB.prepare(
		`SELECT id, name, address, description, icon_url, tag, sort_order, ingame, created_at, expires_at
		 FROM launcher_servers
		 WHERE published = 1 AND (expires_at IS NULL OR expires_at > unixepoch())
		 ORDER BY sort_order ASC, created_at DESC LIMIT 50`,
	).all();

	return json({
		servers: (results || []).map((row) => ({
			id: row.id,
			name: row.name,
			address: row.address,
			description: row.description || null,
			iconUrl: row.icon_url || null,
			tag: row.tag || null,
			sortOrder: row.sort_order ?? 0,
			ingame: Boolean(row.ingame),
			createdAt: row.created_at,
			expiresAt: row.expires_at ?? null,
		})),
	});
}
