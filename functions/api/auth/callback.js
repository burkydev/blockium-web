import {
	LAUNCHER_CODE_TTL_SECONDS,
	STATE_COOKIE,
	createSession,
	cookie,
	origin,
	randomToken,
	readCookie,
	sha256Hex,
} from '../../_lib/index.js';
import { LAUNCHER_PORT_COOKIE, REFERRAL_COOKIE } from './login.js';
import { runInBackground, trackAuthEvent } from '../../_lib/analytics.js';
import { timingSafeEqual } from '../../_lib/auth.js';
import { applyReferral, evaluateBadges } from '../../_lib/community.js';

/** Loopback port the launcher is listening on, or null. */
function launcherPort(value) {
	if (typeof value !== 'string' || !/^\d{2,5}$/.test(value)) return null;
	const port = Number(value);
	if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
	return port;
}

/**
 * Exchanges the authorization code for a Discord access token, loads the
 * member's identity, upserts the account and starts a session.
 *
 * A sign-in started with a launcher `port` ends by handing that launcher a
 * single-use code over loopback; the session cookie is still set so the same
 * browser stays signed in on the site.
 */
export async function onRequestGet(context) {
	const { request, env } = context;
	const url = new URL(request.url);
	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');
	const expectedState = readCookie(request, STATE_COOKIE);
	const port = launcherPort(readCookie(request, LAUNCHER_PORT_COOKIE) ?? '');
	const referralCode = readCookie(request, REFERRAL_COOKIE);
	const secure = url.protocol === 'https:';
	const clear = [
		cookie(STATE_COOKIE, '', { maxAge: 0, secure }),
		cookie(LAUNCHER_PORT_COOKIE, '', { maxAge: 0, secure }),
		cookie(REFERRAL_COOKIE, '', { maxAge: 0, secure }),
	];

	if (url.searchParams.has('error')) {
		return finish(request, port, 'cancelled', null, clear);
	}

	if (!code || !state || !expectedState || !timingSafeEqual(state, expectedState)) {
		return finish(request, port, 'state', null, clear);
	}

	if (!env.DISCORD_CLIENT_SECRET) {
		return finish(request, port, 'unconfigured', null, clear);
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
		return finish(request, port, 'token', null, clear);
	}

	const token = await tokenResponse.json();

	const userResponse = await fetch('https://discord.com/api/v10/users/@me', {
		headers: { authorization: `Bearer ${token.access_token}` },
	});

	if (!userResponse.ok) {
		return finish(request, port, 'profile', null, clear);
	}

	const profile = await userResponse.json();
	if (!profile.id) {
		return finish(request, port, 'profile', null, clear);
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
		return finish(request, port, 'banned', null, clear);
	}

	const session = await createSession(request, env, profile.id);

	// Analitik: yeni hesaplar (az önce oluşturulan satır) kayıt + giriş sayılır.
	const isNewAccount = Number(account?.created_at) >= now - 10;
	if (isNewAccount) {
		if (referralCode) {
			await applyReferral(env, { code: referralCode, newUserId: profile.id, now }).catch(() => null);
		}
		await evaluateBadges(env, profile.id, now).catch(() => null);
		runInBackground(context, () =>
			trackAuthEvent(env, { userId: profile.id, kind: 'register', provider: 'discord' }),
		);
	}
	runInBackground(context, () =>
		trackAuthEvent(env, { userId: profile.id, kind: 'login', provider: 'discord' }),
	);

	const handoffCode = port ? await createLauncherCode(env, profile.id, now) : null;

	return finish(request, port, 'ok', handoffCode, clear, session.header);
}

/**
 * Where the browser lands after signing in. Launcher sign-ins go straight back
 * to the launcher's loopback listener; site sign-ins return to the site.
 */
function finish(request, port, status, handoffCode, clearCookies, sessionCookie = null) {
	const headers = new Headers();
	for (const value of clearCookies) headers.append('Set-Cookie', value);
	if (sessionCookie) headers.append('Set-Cookie', sessionCookie);

	if (port) {
		const target = new URL(`http://127.0.0.1:${port}/callback`);
		target.searchParams.set('status', status);
		if (handoffCode) target.searchParams.set('code', handoffCode);
		headers.set('Location', target.toString());
	} else {
		const target = new URL(`${origin(request)}/`);
		target.searchParams.set('login', status);
		headers.set('Location', target.toString());
	}

	return new Response(null, { status: 302, headers });
}

/**
 * Mints the one-time code the launcher exchanges for a bearer token. Only the
 * hash is stored, so a leaked database cannot be replayed into a launcher.
 */
async function createLauncherCode(env, discordId, now) {
	const code = randomToken(32);
	await env.DB.prepare(
		'INSERT INTO launcher_codes (code_hash, discord_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
	)
		.bind(await sha256Hex(code), discordId, now, now + LAUNCHER_CODE_TTL_SECONDS)
		.run();
	return code;
}
