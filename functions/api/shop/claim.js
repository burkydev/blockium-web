import { currentUser, json } from '../../_lib/index.js';
import { clientFingerprint, rateLimited, sameOrigin } from '../../_lib/auth.js';

/**
 * Ücretsiz mağaza ürünleri: efektif fiyatı 0 veya altında olan bir ürün,
 * giriş yapmış kullanıcının hesabına Discord adımı olmadan doğrudan
 * tanımlanır. Ücretli ürünler buradan eklenemez; onlar Discord akışında kalır.
 */

function effectivePrice(price, salePrice) {
	const normal = Number(price) || 0;
	const sale = salePrice === null || salePrice === undefined ? null : Number(salePrice);
	if (sale !== null && Number.isFinite(sale) && sale < normal) return sale;
	return normal;
}

export async function onRequestGet({ request, env }) {
	const user = await currentUser(request, env);
	if (!user) return json({ signedIn: false, claims: [] });

	const origin = new URL(request.url).origin;
	const { results } = await env.DB.prepare(
		`SELECT c.product_id, c.product_name, c.price, c.created_at,
		        p.id AS live_id, p.image_width, p.image_height, cat.name AS category_name
		 FROM shop_claims c
		 LEFT JOIN shop_products p ON p.id = c.product_id
		 LEFT JOIN shop_categories cat ON cat.id = p.category_id
		 WHERE c.discord_id = ?
		 ORDER BY c.created_at DESC, c.id DESC
		 LIMIT 200`,
	)
		.bind(user.discord_id)
		.all();

	return json({
		signedIn: true,
		claims: (results || []).map((row) => ({
			productId: row.product_id,
			name: row.product_name,
			categoryName: row.category_name || null,
			price: Number(row.price) || 0,
			claimedAt: row.created_at,
			available: row.live_id !== null && row.live_id !== undefined,
			imageUrl:
				row.live_id !== null && row.live_id !== undefined
					? `${origin}/api/shop/image/${row.product_id}.png`
					: null,
		})),
	});
}

export async function onRequestPost({ request, env }) {
	if (!sameOrigin(request)) return json({ error: 'İstek kaynağı doğrulanamadı.' }, 403);
	const user = await currentUser(request, env);
	if (!user) return json({ error: 'Giriş yapmalısın.' }, 401);
	if (user.banned) return json({ error: 'Bu hesap yasaklandı.' }, 403);

	const limited = await rateLimited(
		env,
		`shop-claim:${user.discord_id}:${await clientFingerprint(request)}`,
		60,
		600,
	);
	if (limited) return limited;

	const body = await request.json().catch(() => null);
	const productId = Number(body?.productId);
	if (!Number.isInteger(productId) || productId < 1) {
		return json({ error: 'Geçersiz ürün.' }, 400);
	}

	const product = await env.DB.prepare(
		`SELECT p.id, p.name, p.price, p.sale_price, p.active, c.name AS category_name
		 FROM shop_products p
		 LEFT JOIN shop_categories c ON c.id = p.category_id
		 WHERE p.id = ?`,
	)
		.bind(productId)
		.first();
	if (!product || !product.active) return json({ error: 'Ürün bulunamadı.' }, 404);

	const current = effectivePrice(product.price, product.sale_price);
	if (current > 0) {
		return json({ error: 'Bu ürün ücretsiz değil. Satın almak için Discord sunucumuza katıl.' }, 400);
	}

	const now = Math.floor(Date.now() / 1000);
	const result = await env.DB.prepare(
		`INSERT OR IGNORE INTO shop_claims (discord_id, product_id, product_name, price, created_at)
		 VALUES (?, ?, ?, ?, ?)`,
	)
		.bind(user.discord_id, productId, product.name, current, now)
		.run();
	const alreadyClaimed = !(Number(result.meta?.changes) > 0);

	return json({
		ok: true,
		alreadyClaimed,
		claim: {
			productId,
			name: product.name,
			categoryName: product.category_name || null,
			price: current,
			claimedAt: now,
			imageUrl: `${new URL(request.url).origin}/api/shop/image/${productId}.png`,
		},
	});
}
