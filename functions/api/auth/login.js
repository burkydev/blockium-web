import {
	cookie,
	discordRequest,
	origin,
	publicUser,
	randomToken,
	STATE_COOKIE,
} from '../../_lib/index.js';

/**
 * Starts the Discord OAuth2 authorization code flow. The client secret never
 * leaves Cloudflare; the browser only ever receives the public client id.
 */
export async function onRequestGet({ request, env }) {
	const url = new URL(request.url);
	const clientId = env.DISCORD_CLIENT_ID;
	if (!clientId || !env.DISCORD_CLIENT_SECRET) {
		return new Response('Discord login is not configured yet.', {
			status: 503,
			headers: { 'content-type': 'text/plain; charset=utf-8' },
		});
	}

	const state = randomToken(24);
	const redirectUri = `${origin(request)}/api/auth/callback`;

	const authorize = new URL('https://discord.com/oauth2/authorize');
	authorize.searchParams.set('client_id', clientId);
	authorize.searchParams.set('response_type', 'code');
	authorize.searchParams.set('redirect_uri', redirectUri);
	authorize.searchParams.set('scope', 'identify');
	authorize.searchParams.set('state', state);
	authorize.searchParams.set('prompt', 'consent');

	const secure = url.protocol === 'https:';
	return new Response(null, {
		status: 302,
		headers: {
			Location: authorize.toString(),
			'Set-Cookie': cookie(STATE_COOKIE, state, { maxAge: 600, secure }),
		},
	});
}
