import { currentUser, json } from '../../_lib/index.js';
import { clientFingerprint, rateLimited, sameOrigin } from '../../_lib/auth.js';

/**
 * Free cape gallery. Every list entry exposes only a stable texture URL; the
 * PNG bytes are served by /api/capes/<id>.png so they can be cached by the
 * browser and reused by the launcher.
 */
export async function onRequestGet({ request, env }) {
	const url = new URL(request.url);

	const { results } = await env.DB.prepare(
		`SELECT id, name, created_at, tex_width, tex_height, crop_x, crop_y, crop_w, crop_h
		 FROM capes WHERE active = 1 ORDER BY created_at DESC LIMIT 60`,
	).all();

	const viewer = await currentUser(request, env);
	let equippedId = null;

	if (viewer) {
		const row = await env.DB.prepare('SELECT cape_id FROM user_capes WHERE discord_id = ?')
			.bind(viewer.discord_id)
			.first();
		equippedId = row?.cape_id ?? null;
	}

	return json({
		capes: (results || []).map((row) => ({
			id: row.id,
			name: row.name,
			url: `${url.origin}/api/capes/${row.id}.png`,
			vipOnly: false,
			equipped: row.id === equippedId,
			width: row.tex_width,
			height: row.tex_height,
			crop: { x: row.crop_x, y: row.crop_y, w: row.crop_w, h: row.crop_h },
		})),
		signedIn: Boolean(viewer),
	});
}

/** Equips or clears the signed-in member's cape. */
export async function onRequestPost({ request, env }) {
	if (!sameOrigin(request)) return json({ error: 'İstek kaynağı doğrulanamadı.' }, 403);
	const viewer = await currentUser(request, env);
	if (!viewer) return json({ error: 'Giriş yapmalısın.' }, 401);
	if (viewer.banned) return json({ error: 'Bu hesap yasaklandı.' }, 403);

	const limited = await rateLimited(
		env,
		`capes:${viewer.discord_id}:${await clientFingerprint(request)}`,
		60,
		600,
	);
	if (limited) return limited;

	const body = await request.json().catch(() => null);
	const capeId = body?.capeId === null ? null : Number(body?.capeId);

	if (capeId !== null && !Number.isInteger(capeId)) {
		return json({ error: 'Geçersiz pelerin.' }, 400);
	}

	if (capeId !== null) {
		const exists = await env.DB.prepare('SELECT id FROM capes WHERE id = ? AND active = 1')
			.bind(capeId)
			.first();
		if (!exists) return json({ error: 'Pelerin bulunamadı.' }, 404);
	}

	await env.DB.prepare(
		`INSERT INTO user_capes (discord_id, cape_id, updated_at) VALUES (?, ?, ?)
		 ON CONFLICT(discord_id) DO UPDATE SET cape_id = excluded.cape_id, updated_at = excluded.updated_at`,
	)
		.bind(viewer.discord_id, capeId, Math.floor(Date.now() / 1000))
		.run();

	return json({ ok: true, capeId });
}
