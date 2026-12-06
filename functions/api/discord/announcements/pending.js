import { apiError, parseJson, requireServiceToken } from '../../../_lib/service.js';
import { json } from '../../../_lib/index.js';

/**
 * /api/discord/announcements/pending — bot otomatik duyuru döngüsü.
 * `since` saniye cinsinden son teslim zamanıdır. Bot `sent` işaretini
 * kendisi de tutar; burada yalnızca yeni kayıtlar döner.
 */
export async function onRequestGet({ request, env }) {
	const auth = await requireServiceToken(request, env);
	if (auth.error) return auth.error;

	const url = new URL(request.url);
	const since = Number(url.searchParams.get('since') || 0) || 0;

	const { results } = await env.DB.prepare(
		`SELECT id, kind, title, body, fields, url, version, published_at, ends_at
		 FROM discord_announcements
		 WHERE sent = 0 AND cancelled = 0 AND approved = 1 AND published_at > ?
		 ORDER BY published_at ASC LIMIT 20`,
	)
		.bind(since)
		.all();

	const items = (results || []).map((row) => ({
		id: String(row.id),
		kind: row.kind,
		title: row.title,
		body: row.body,
		fields: parseJson(row.fields, []) || [],
		url: row.url,
		version: row.version,
		publishedAt: row.published_at * 1000,
		endsAt: row.ends_at ? row.ends_at * 1000 : null,
	}));

	// Bot teslim ettiğini söylemeden `sent` işaretlenmez: ayrı bir uç gerekir.
	return json({ items });
}

/** Bot teslim onayı: aynı duyurunun tekrar gitmesini engeller. */
export async function onRequestPost({ request, env }) {
	const auth = await requireServiceToken(request, env);
	if (auth.error) return auth.error;

	const body = await request.json().catch(() => null);
	const ids = Array.isArray(body?.ids) ? body.ids.slice(0, 50) : [];
	if (ids.length === 0) return apiError('Teslim edilen duyuru belirtilmedi.');

	const statement = env.DB.prepare('UPDATE discord_announcements SET sent = 1 WHERE id = ?');
	await env.DB.batch(ids.map((id) => statement.bind(String(id))));

	return json({ ok: true, marked: ids.length });
}
