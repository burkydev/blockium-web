/**
 * VIP üyenin profil banner görselini sunar: `GET /api/banner/:id?v=<sürüm>`.
 *
 * Görsel yalnızca aktif VIP üyelikte döner; VIP olmayan hesaplar için kayıt
 * olsa bile 404 döner. URL sürüm parametresi taşıdığı için tarayıcı uzun süre
 * önbelleğe alabilir; banner değişince URL değişir.
 */
import { loadVipMembership } from '../../_lib/index.js';

export async function onRequestGet({ params, env }) {
	let raw = String(params.id || '');
	try {
		raw = decodeURIComponent(raw);
	} catch {
		// Bozuk yüzde kodlaması aşağıdaki desende reddedilir.
	}
	const id = raw.replace(/\.(png|jpe?g|webp)$/i, '');
	if (!/^(?:\d{15,25}|local:[a-f0-9]{8,64})$/i.test(id)) return new Response('not found', { status: 404 });

	const vip = await loadVipMembership(env, id);
	if (!vip.vip) return new Response('not found', { status: 404 });

	const row = await env.DB.prepare('SELECT mime, image FROM user_banners WHERE user_id = ?')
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
