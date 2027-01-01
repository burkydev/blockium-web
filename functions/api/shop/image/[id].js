import { detectImageMime } from '../../../_lib/index.js';

/**
 * Streams one product image by id. The response content-type is derived from
 * the stored bytes so the declared type always matches the actual image.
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
	const detected = detectImageMime(bytes);
	const mime = detected || (String(row.image_mime || '').startsWith('image/') ? row.image_mime : 'image/png');

	return new Response(bytes, {
		headers: {
			'content-type': mime,
			'cache-control': 'public, max-age=3600',
			'x-content-type-options': 'nosniff',
		},
	});
}
