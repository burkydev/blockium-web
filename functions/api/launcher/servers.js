import { json } from '../../_lib/index.js';

/**
 * Launcher sunucu listesi. Giriş gerekmez; yalnızca yayında ve sıralı
 * kayıtlar döner.
 *
 * ingame = 1 olan kayıtlar "oyun içi sponsor sunucu"dur: launcher bunları her
 * kurulumun servers.dat dosyasına yazar, oyunda sunucu listesinde görünür ve
 * oyuncu tarafından silinemez.
 */
export async function onRequestGet({ env }) {
	const { results } = await env.DB.prepare(
		`SELECT id, name, address, description, icon_url, tag, ingame, created_at, expires_at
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
			ingame: Boolean(row.ingame),
			createdAt: row.created_at,
			expiresAt: row.expires_at ?? null,
		})),
	});
}
