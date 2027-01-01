/**
 * Yayınlanmış bir oyuncunun skin dokusunu (skin.png) veya avatarını
 * (avatar.png) sunar. Avatar, Discord CDN adresi istemciye sızdırılmadan
 * aynı origin üzerinden proxy edilir.
 */
export async function onRequestGet({ params, env }) {
	const file = String(params.file || '').toLowerCase();
	if (file !== 'skin.png' && file !== 'avatar.png') {
		return new Response('not found', { status: 404 });
	}
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return new Response('not found', { status: 404 });
	}

	if (file === 'avatar.png') {
		const user = await env.DB.prepare(
			`SELECT u.discord_id, u.avatar,
			        (SELECT updated_at FROM user_avatars a WHERE a.user_id = u.discord_id) AS avatar_updated_at
			 FROM cosmetics_profiles c
			 JOIN users u ON u.discord_id = c.user_id
			 WHERE c.rowid = ? AND u.banned = 0`,
		)
			.bind(id)
			.first();
		if (!user) return new Response('not found', { status: 404 });

		const headers = {
			'cache-control': 'public, max-age=3600',
			'x-content-type-options': 'nosniff',
		};

		if (user.avatar_updated_at) {
			const custom = await env.DB.prepare('SELECT mime, image FROM user_avatars WHERE user_id = ?')
				.bind(user.discord_id)
				.first();
			if (!custom) return new Response('not found', { status: 404 });
			const bytes =
				custom.image instanceof Uint8Array ? custom.image : Uint8Array.from(custom.image ?? []);
			return new Response(bytes, {
				headers: { ...headers, 'content-type': custom.mime || 'image/jpeg' },
			});
		}

		if (!user.avatar) return new Response('not found', { status: 404 });
		const animated = String(user.avatar).startsWith('a_');
		const source = `https://cdn.discordapp.com/avatars/${encodeURIComponent(user.discord_id)}/${encodeURIComponent(user.avatar)}.${animated ? 'gif' : 'png'}?size=128`;
		try {
			const upstream = await fetch(source, { cf: { cacheTtl: 3600, cacheEverything: true } });
			if (!upstream.ok) return new Response('not found', { status: 404 });
			const bytes = new Uint8Array(await upstream.arrayBuffer());
			const mime = String(upstream.headers.get('content-type') || 'image/png');
			if (!/^image\/(png|jpeg|webp|gif)$/i.test(mime)) {
				return new Response('not found', { status: 404 });
			}
			return new Response(bytes, { headers: { ...headers, 'content-type': mime } });
		} catch {
			return new Response('not found', { status: 404 });
		}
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
