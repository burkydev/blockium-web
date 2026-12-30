/**
 * Yayınlanmış bir oyuncunun skin dokusunu PNG olarak sunar.
 * Yol: /api/cosmetics/<sayısal-kimlik>/skin.png
 */
export async function onRequestGet({ params, env }) {
	if (String(params.file || '').toLowerCase() !== 'skin.png') {
		return new Response('not found', { status: 404 });
	}
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return new Response('not found', { status: 404 });
	}

	const row = await env.DB.prepare(
		`SELECT c.skin FROM cosmetics_profiles c
		 JOIN users u ON u.discord_id = c.user_id
		 WHERE c.rowid = ? AND u.banned = 0`,
	)
		.bind(id)
		.first();

	if (!row || typeof row.skin !== 'string') {
		return new Response('not found', { status: 404 });
	}

	const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(row.skin);
	if (!match) return new Response('not found', { status: 404 });

	let binary;
	try {
		binary = atob(match[1]);
	} catch {
		return new Response('not found', { status: 404 });
	}
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);

	return new Response(bytes, {
		headers: {
			'content-type': 'image/png',
			'cache-control': 'public, max-age=300',
			'x-content-type-options': 'nosniff',
			'content-security-policy': "default-src 'none'; sandbox",
		},
	});
}
