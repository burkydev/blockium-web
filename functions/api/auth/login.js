import { cookie, origin, randomToken, STATE_COOKIE } from '../../_lib/index.js';

export const LAUNCHER_PORT_COOKIE = 'blockium_launcher_port';

/** Loopback port the launcher is listening on, or null when it is not a launcher sign-in. */
export function launcherPort(value) {
	if (typeof value !== 'string' || !/^\d{2,5}$/.test(value)) return null;
	const port = Number(value);
	if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
	return port;
}

/**
 * Starts the Discord OAuth2 authorization code flow. The client secret never
 * leaves Cloudflare; the browser only ever receives the public client id.
 *
 * When the launcher passes `port`, the finished code is sent straight to its
 * loopback listener instead of being kept in the browser.
 */
export async function onRequestGet({ request, env }) {
	const url = new URL(request.url);
	const clientId = env.DISCORD_CLIENT_ID;
	const port = launcherPort(url.searchParams.get('port') ?? '');

	if (!clientId || !env.DISCORD_CLIENT_SECRET) {
		// A launcher is waiting on the loopback listener, so tell it right away
		// instead of leaving the sign-in spinning until it times out.
		if (port) {
			const target = new URL(`http://127.0.0.1:${port}/callback`);
			target.searchParams.set('status', 'unconfigured');
			return new Response(null, { status: 302, headers: { Location: target.toString() } });
		}

		return new Response(null, {
			status: 302,
			headers: { Location: `${origin(request)}/?login=unconfigured` },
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
	const headers = new Headers({ Location: authorize.toString() });
	headers.append('Set-Cookie', cookie(STATE_COOKIE, state, { maxAge: 600, secure }));
	if (port) {
		headers.append(
			'Set-Cookie',
			cookie(LAUNCHER_PORT_COOKIE, String(port), { maxAge: 600, secure }),
		);
	} else {
		headers.append('Set-Cookie', cookie(LAUNCHER_PORT_COOKIE, '', { maxAge: 0, secure }));
	}

	return new Response(null, { status: 302, headers });
}
