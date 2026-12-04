import { STATE_COOKIE, createSession, cookie, origin, readCookie } from '../../_lib/index.js';

/**
 * Exchanges the authorization code for a Discord access token, loads the
 * member's identity, upserts the account and starts a session.
 */
export async function onRequestGet({ request, env }) {
	const url = new URL(request.url);
	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');
	const expectedState = readCookie(request, STATE_COOKIE);
	const secure = url.protocol === 'https:';
	const clearState = cookie(STATE_COOKIE, '', { maxAge: 0, secure });

	if (url.searchParams.has('error')) {
		return redirect(`${origin(request)}/?login=cancelled`, clearState);
	}

	if (!code || !state || !expectedState || state !== expectedState) {
		return redirect(`${origin(request)}/?login=state`, clearState);
	}

	if (!env.DISCORD_CLIENT_SECRET) {
		return redirect(`${origin(request)}/?login=unconfigured`, clearState);
	}

	const body = new URLSearchParams({
		client_id: env.DISCORD_CLIENT_ID,
		client_secret: env.DISCORD_CLIENT_SECRET,
		grant_type: 'authorization_code',
		code,
		redirect_uri: `${origin(request)}/api/auth/callback`,
	});

	const tokenResponse = await fetch('https://discord.com/api/v10/oauth2/token', {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body,
	});

	if (!tokenResponse.ok) {
		await tokenResponse.text().catch(() => '');
		return redirect(`${origin(request)}/?login=token`, clearState);
	}

	const token = await tokenResponse.json();

	const userResponse = await fetch('https://discord.com/api/v10/users/@me', {
		headers: { authorization: `Bearer ${token.access_token}` },
	});

	if (!userResponse.ok) {
		return redirect(`${origin(request)}/?login=profile`, clearState);
	}

	const profile = await userResponse.json();
	if (!profile.id) {
		return redirect(`${origin(request)}/?login=profile`, clearState);
	}

	const now = Math.floor(Date.now() / 1000);
	await env.DB.prepare(
		`INSERT INTO users (discord_id, username, global_name, avatar, created_at, last_login_at)
		 VALUES (?, ?, ?, ?, ?, ?)
		 ON CONFLICT(discord_id) DO UPDATE SET
		   username = excluded.username,
		   global_name = excluded.global_name,
		   avatar = excluded.avatar,
		   last_login_at = excluded.last_login_at`,
	)
		.bind(profile.id, profile.username, profile.global_name ?? null, profile.avatar ?? null, now, now)
		.run();

	const account = await env.DB.prepare(
		'SELECT discord_id, username, global_name, avatar, created_at, banned FROM users WHERE discord_id = ?',
	)
		.bind(profile.id)
		.first();

	if (account?.banned) {
		return redirect(`${origin(request)}/?login=banned`, clearState);
	}

	const session = await createSession(request, env, profile.id);
	const headers = new Headers({ Location: `${origin(request)}/?login=ok` });
	headers.append('Set-Cookie', clearState);
	headers.append('Set-Cookie', session.header);

	return new Response(null, { status: 302, headers });
}

function redirect(location, clearStateCookie) {
	return new Response(null, {
		status: 302,
		headers: { Location: location, 'Set-Cookie': clearStateCookie },
	});
}
