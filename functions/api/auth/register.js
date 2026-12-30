import {
	LOCAL_PREFIX,
	clientFingerprint,
	hashPassword,
	normalizeUsername,
	rateLimited,
	sameOrigin,
	validatePassword,
	validateUsername,
} from '../../_lib/auth.js';
import {
	createSession,
	json,
	loadUserTags,
	loadVipMembership,
	publicUser,
	readCookie,
} from '../../_lib/index.js';
import { runInBackground, trackAuthEvent } from '../../_lib/analytics.js';
import { applyReferral, evaluateBadges } from '../../_lib/community.js';

function randomId(bytes = 12) {
	const values = crypto.getRandomValues(new Uint8Array(bytes));
	return [...values].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Kullanıcı adı + şifre ile yeni Blockium hesabı oluşturur.
 * Gövde: { username, password, displayName? }
 * Yanıt: { ok, token, user } — token launcher tarafından çerez olarak kullanılır.
 */
export async function onRequestPost(context) {
	const { request, env } = context;
	if (!sameOrigin(request)) return json({ error: 'İstek kaynağı doğrulanamadı.' }, 403);

	const fingerprint = await clientFingerprint(request);
	const limited = await rateLimited(env, `register:${fingerprint}`, 8, 3600);
	if (limited) return limited;

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') return json({ error: 'Geçersiz istek.' }, 400);

	const username = String(body.username ?? '').trim();
	const displayName = String(body.displayName ?? '').trim().slice(0, 40) || null;
	const password = String(body.password ?? '');

	const usernameError = validateUsername(username);
	if (usernameError) return json({ error: usernameError }, 400);
	const passwordError = validatePassword(password);
	if (passwordError) return json({ error: passwordError }, 400);

	const usernameNorm = normalizeUsername(username);
	const now = Math.floor(Date.now() / 1000);

	const existingCred = await env.DB.prepare(
		'SELECT user_id FROM auth_credentials WHERE username_norm = ?',
	)
		.bind(usernameNorm)
		.first();
	const existingUser = await env.DB.prepare(
		'SELECT discord_id FROM users WHERE username = ? COLLATE NOCASE',
	)
		.bind(username.trim())
		.first();
	if (existingCred || existingUser) {
		return json({ error: 'Bu kullanıcı adı kullanılamıyor; başka bir ad dene.' }, 409);
	}

	const userId = `${LOCAL_PREFIX}${randomId()}`;
	const passwordHash = await hashPassword(password);

	try {
		await env.DB.batch([
			env.DB.prepare(
				`INSERT INTO users (discord_id, username, global_name, avatar, created_at, last_login_at, ban_reason, provider)
				 VALUES (?, ?, ?, NULL, ?, ?, NULL, 'password')`,
			).bind(userId, username.trim(), displayName, now, now),
			env.DB.prepare(
				`INSERT INTO auth_credentials (user_id, username_norm, password_hash, created_at, updated_at)
				 VALUES (?, ?, ?, ?, ?)`,
			).bind(userId, usernameNorm, passwordHash, now, now),
		]);
	} catch (error) {
		const message = String(error?.message || '');
		if (/UNIQUE|constraint/i.test(message)) {
			return json({ error: 'Bu kullanıcı adı kullanılamıyor; başka bir ad dene.' }, 409);
		}
		return json({ error: 'Hesap oluşturulamadı. Lütfen tekrar dene.' }, 500);
	}

	// Davet kodu (gövdedeki ref veya Discord akışından kalan çerez) yeni hesap
	// oluşturulduktan sonra işlenir; ödüller yalnızca bir kez yazılır.
	const referralCode = body.ref || readCookie(request, 'blockium_ref');
	if (referralCode) {
		await applyReferral(env, { code: referralCode, newUserId: userId, now }).catch(() => null);
	}
	await evaluateBadges(env, userId, now).catch(() => null);

	const session = await createSession(request, env, userId);
	runInBackground(context, () =>
		trackAuthEvent(env, { userId, kind: 'register', provider: 'password' }),
	);
	const [tags, vip] = await Promise.all([
		loadUserTags(env, userId),
		loadVipMembership(env, userId),
	]);
	const user = {
		discord_id: userId,
		username: username.trim(),
		global_name: displayName,
		avatar: null,
		created_at: now,
		banned: 0,
		provider: 'password',
		tags,
	};

	return json(
		{ ok: true, token: session.token, user: { ...publicUser(user), ...vip } },
		201,
		{ 'Set-Cookie': session.header },
	);
}
