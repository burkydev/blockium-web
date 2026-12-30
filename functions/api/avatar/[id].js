/**
 * Kullanıcının yüklediği profil fotoğrafını sunar: `GET /api/avatar/:id?v=<sürüm>`.
 *
 * Görsel D1'de BLOB olarak durur; tür yalnızca yükleme sırasında sihirli
 * baytlardan belirlenip kaydedilir. URL sürüm parametresi taşıdığı için
 * tarayıcı uzun süre önbelleğe alabilir; fotoğraf değişince URL değişir.
 */
export async function onRequestGet({ params, env }) {
	let raw = String(params.id || '');
	try {
		raw = decodeURIComponent(raw);
	} catch {
		// Bozuk yüzde kodlaması aşağıdaki desende reddedilir.
	}
	const id = raw.replace(/\.(png|jpe?g|webp)$/i, '');
	if (!/^(?:\d{15,25}|local:[a-f0-9]{8,64})$/i.test(id)) return new Response('not found', { status: 404 });

	const row = await env.DB.prepare('SELECT mime, image FROM user_avatars WHERE user_id = ?')
		.bind(id)
		.first();
	if (!row) return new Response('not found', { status: 404 });

	const bytes =
		row.image instanceof Uint8Array ? row.image : Uint8Array.from(row.image ?? []);

	return new Response(bytes, {
		headers: {
			'content-type': row.mime || 'image/jpeg',
			'cache-control': 'public, max-age=86400',
			'x-content-type-options': 'nosniff',
		},
	});
}
