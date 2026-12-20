/**
 * Streams one product image by id. The path ends in `.png` so browsers can
 * cache it as an image even when the stored bytes are JPEG.
 */
export async function onRequestGet({ params, env }) {
	const raw = String(params.id || '').replace(/\.(png|jpe?g|webp)$/i, '');
	const id = Number(raw);
	if (!Number.isInteger(id) || id < 1) return new Response('not found', { status: 404 });

	const row = await env.DB.prepare('SELECT image, image_mime FROM shop_products WHERE id = ?')
		.bind(id)
		.first();
	if (!row) return new Response('not found', { status: 404 });

	const bytes =
		row.image instanceof Uint8Array ? row.image : Uint8Array.from(row.image ?? []);

	return new Response(bytes, {
		headers: {
			'content-type': row.image_mime || 'image/png',
			'cache-control': 'public, max-age=3600',
			'x-content-type-options': 'nosniff',
		},
	});
}
