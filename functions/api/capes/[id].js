/**
 * Streams one cape texture by id. The path uses `<id>.png` so browsers and the
 * launcher can cache it as an image; the real mime type comes from the row.
 */
export async function onRequestGet({ params, env }) {
	const raw = String(params.id || '').replace(/\.png$/i, '');
	const id = Number(raw);
	if (!Number.isInteger(id)) return new Response('not found', { status: 404 });

	const row = await env.DB.prepare('SELECT texture, mime FROM capes WHERE id = ? AND active = 1')
		.bind(id)
		.first();

	if (!row) return new Response('not found', { status: 404 });

	// D1 returns BLOB columns as arrays of byte values, which Response would
	// coerce to a string; wrap them so the bytes are sent untouched.
	const bytes =
		row.texture instanceof Uint8Array ? row.texture : Uint8Array.from(row.texture ?? []);

	return new Response(bytes, {
		headers: {
			'content-type': row.mime || 'image/png',
			'cache-control': 'public, max-age=86400',
			'x-content-type-options': 'nosniff',
		},
	});
}
