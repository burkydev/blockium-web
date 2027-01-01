import { cookie, origin, randomToken, STATE_COOKIE } from '../../_lib/index.js';
import {
	clientFingerprint,
	hashPassword,
	normalizeUsername,
	rateLimited,
	sameOrigin,
	verifyPassword,
} from '../../_lib/auth.js';
import {
	createSession,
	json,
	loadUserTags,
	loadVipMembership,
	publicUser,
} from '../../_lib/index.js';
import { runInBackground, trackAuthEvent } from '../../_lib/analytics.js';
import { normalizeReferralCode } from '../../_lib/community.js';

export const LAUNCHER_PORT_COOKIE = 'blockium_launcher_port';
export const REFERRAL_COOKIE = 'blockium_ref';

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
	// Davet bağlantısıyla başlayan Discord girişi: kod OAuth dönüşüne kadar
	// kısa ömürlü çerezde taşınır, callback yeni hesapta işleyip temizler.
	const referralCode = normalizeReferralCode(url.searchParams.get('ref'));
	if (referralCode) {
		headers.append(
			'Set-Cookie',
			cookie(REFERRAL_COOKIE, referralCode, { maxAge: 1800, secure }),
		);
	}

	return new Response(null, { status: 302, headers });
}

/**
 * Kullanıcı adı + şifre ile giriş. Gövde: { username, password }
 * Yanıt: { ok, token, user }. Hatalar hesabın varlığını sızdırmayacak şekilde
 * geneldir; yasaklı hesap yalnızca şifre doğruysa 403 döner.
 */
export async function onRequestPost(context) {
	const { request, env } = context;
	if (!sameOrigin(request)) return json({ error: 'İstek kaynağı doğrulanamadı.' }, 403);
	const contentType = String(request.headers.get('Content-Type') || '').toLowerCase();
	if (!contentType.startsWith('application/json')) {
		return json({ error: 'İstek application/json olmalı.' }, 415);
	}

	const fingerprint = await clientFingerprint(request);
	const limited = await rateLimited(env, `login:${fingerprint}`, 12, 600);
	if (limited) return limited;

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') return json({ error: 'Geçersiz istek.' }, 400);

	const username = String(body.username ?? '').trim();
	const password = String(body.password ?? '');
	if (!username || !password) {
		return json({ error: 'Kullanıcı adı ve şifre gerekli.' }, 400);
	}

	const usernameNorm = normalizeUsername(username);
	const row = await env.DB.prepare(
		`SELECT c.user_id, c.password_hash, u.username, u.global_name, u.avatar, u.created_at,
		        u.banned, u.ban_reason, COALESCE(u.provider, 'discord') AS provider,
		        (SELECT updated_at FROM user_avatars a WHERE a.user_id = u.discord_id) AS avatar_updated_at
		 FROM auth_credentials c JOIN users u ON u.discord_id = c.user_id
		 WHERE c.username_norm = ?`,
	)
		.bind(usernameNorm)
		.first();

	if (!row) {
		// Zamanlama farkını azaltmak için yine de PBKDF2 çalıştır.
		await verifyPassword(password, await hashPassword('blockium-dummy-password-1'));
		return json({ error: 'Kullanıcı adı veya şifre hatalı.' }, 401);
	}

	const valid = await verifyPassword(password, row.password_hash);
	if (!valid) return json({ error: 'Kullanıcı adı veya şifre hatalı.' }, 401);

	if (row.banned) {
		return json({ error: 'Bu hesap yasaklandı. Destek için Discord sunucumuza başvurabilirsin.' }, 403);
	}

	const now = Math.floor(Date.now() / 1000);
	await env.DB.prepare('UPDATE users SET last_login_at = ? WHERE discord_id = ?')
		.bind(now, row.user_id)
		.run();

	const session = await createSession(request, env, row.user_id);
	runInBackground(context, () =>
		trackAuthEvent(env, { userId: row.user_id, kind: 'login', provider: 'password' }),
	);
	const [tags, vip] = await Promise.all([
		loadUserTags(env, row.user_id),
		loadVipMembership(env, row.user_id),
	]);

	return json(
		{
			ok: true,
			token: session.token,
			user: {
				...publicUser({ ...row, discord_id: row.user_id, tags }),
				...vip,
			},
		},
		200,
		{ 'Set-Cookie': session.header },
	);
}
