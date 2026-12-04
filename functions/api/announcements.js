import { json } from '../_lib/index.js';

/** Public announcements shown on the site; no authentication required. */
export async function onRequestGet({ env }) {
	const { results } = await env.DB.prepare(
		'SELECT id, title, body, created_at FROM announcements WHERE published = 1 ORDER BY created_at DESC LIMIT 5',
	).all();

	return json({
		announcements: (results || []).map((row) => ({
			id: row.id,
			title: row.title,
			body: row.body,
			createdAt: row.created_at,
		})),
	});
}
