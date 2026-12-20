import { json } from '../../_lib/index.js';

/**
 * Public shop catalogue: categories and active products. Images are streamed
 * from /api/shop/image/<id>.png so the listing stays small and cacheable.
 */
export async function onRequestGet({ request, env }) {
	const origin = new URL(request.url).origin;

	const [categories, products] = await env.DB.batch([
		env.DB.prepare('SELECT id, name, sort_order FROM shop_categories ORDER BY sort_order ASC, id ASC'),
		env.DB.prepare(
			`SELECT p.id, p.category_id, p.name, p.description, p.badge, p.price, p.sale_price,
			        p.image_width, p.image_height, p.sort_order, p.created_at, c.name AS category_name
			 FROM shop_products p
			 LEFT JOIN shop_categories c ON c.id = p.category_id
			 WHERE p.active = 1
			 ORDER BY c.sort_order ASC, p.sort_order ASC, p.created_at DESC
			 LIMIT 300`,
		),
	]);

	return json({
		categories: (categories.results || []).map((row) => ({
			id: row.id,
			name: row.name,
			sortOrder: row.sort_order ?? 0,
		})),
		products: (products.results || []).map((row) => ({
			id: row.id,
			categoryId: row.category_id,
			categoryName: row.category_name || null,
			name: row.name,
			description: row.description || null,
			badge: row.badge || null,
			price: Number(row.price) || 0,
			salePrice: row.sale_price === null || row.sale_price === undefined ? null : Number(row.sale_price),
			imageUrl: `${origin}/api/shop/image/${row.id}.png`,
			width: row.image_width ?? null,
			height: row.image_height ?? null,
			sortOrder: row.sort_order ?? 0,
			createdAt: row.created_at,
		})),
		discordUrl: 'https://discord.gg/blockium',
	});
}
