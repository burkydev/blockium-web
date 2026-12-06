import { json } from '../../_lib/index.js';

/**
 * Launcher sidebar haberleri. Kimlik doğrulaması gerekmez; yalnızca yayında
 * olan kayıtlar döner. Panelden eklenen en yeni 6 haber gönderilir.
 */
export async function onRequestGet({ env }) {
	const { results } = await env.DB.prepare(
		`SELECT id, title, body, badge, created_at
		 FROM launcher_news WHERE published = 1
		 ORDER BY created_at DESC LIMIT 6`,
	).all();

	return json({
		news: (results || []).map((row) => ({
			id: row.id,
			title: row.title,
			body: row.body,
			badge: row.badge || null,
			createdAt: row.created_at,
		})),
	});
}
