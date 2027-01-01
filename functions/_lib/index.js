/**
 * Shared helpers for Pages Functions: JSON responses, cookies, sessions and
 * Discord API access. Secrets are read from the environment and never logged.
 */

export const SESSION_COOKIE = 'blockium_session';
export const STATE_COOKIE = 'blockium_oauth_state';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

/** Where to send the browser after a sign-in that started from the launcher. */
export const LAUNCHER_RETURN_COOKIE = 'blockium_launcher_return';
export const LAUNCHER_CODE_TTL_SECONDS = 60 * 5;
export const LAUNCHER_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30;

/** Discord accounts allowed to open the admin panel. */
export const ADMIN_IDS = ['1506993245547270184', '1546553370473402560'];

export function json(data, status = 200, extraHeaders = {}) {
	return new Response(JSON.stringify(data), {
		status,
		headers: {
			'content-type': 'application/json; charset=utf-8',
			'cache-control': 'no-store',
			...extraHeaders,
		},
	});
}

export function badRequest(message) {
	return json({ error: message }, 400);
}

/** Assembles a Set-Cookie value with hardened defaults. */
export function cookie(name, value, { maxAge, secure = true, sameSite = 'Lax', path = '/' } = {}) {
	const parts = [`${name}=${value}`, `Path=${path}`, `HttpOnly`, `SameSite=${sameSite}`];
	if (maxAge !== undefined) parts.push(`Max-Age=${maxAge}`);
	if (secure) parts.push('Secure');
	return parts.join('; ');
}

export function readCookie(request, name) {
	const header = request.headers.get('Cookie') || '';
	for (const part of header.split(';')) {
		const trimmed = part.trim();
		const index = trimmed.indexOf('=');
		if (index === -1) continue;
		if (trimmed.slice(0, index) === name) return trimmed.slice(index + 1);
	}
	return null;
}

function toBase64Url(bytes) {
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomToken(byteLength = 32) {
	return toBase64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

/** SHA-256 hex digest, used so the database never stores raw session tokens. */
export async function sha256Hex(value) {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Yüklenen görsel baytlarının gerçek türünü sihirli baytlardan okur. */
export function detectImageMime(bytes) {
	if (
		bytes.length >= 8 &&
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47 &&
		bytes[4] === 0x0d &&
		bytes[5] === 0x0a &&
		bytes[6] === 0x1a &&
		bytes[7] === 0x0a
	) {
		return 'image/png';
	}
	if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
		return 'image/jpeg';
	}
	if (
		bytes.length >= 12 &&
		bytes[0] === 0x52 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[3] === 0x46 &&
		bytes[8] === 0x57 &&
		bytes[9] === 0x45 &&
		bytes[10] === 0x42 &&
		bytes[11] === 0x50
	) {
		return 'image/webp';
	}
	return null;
}

export function isAdmin(discordId) {
	return typeof discordId === 'string' && ADMIN_IDS.includes(discordId);
}

/**
 * Kullanıcı adının sağındaki etiketler: yalnızca site sahiplerinde "Owner"
 * rozeti gösterilir; başka hiçbir etiket yoktur.
 */
export function loadUserTags(_env, discordId) {
	if (typeof discordId !== 'string' || !ADMIN_IDS.includes(discordId)) return [];
	return [{ label: 'Owner', color: 'red' }];
}

/**
 * Site üzerindeki VIP üyeliği. VIP'nin tek kaynağı `vip_memberships`
 * tablosudur; launcher ve web sitesi aynı kaydı okur.
 *
 * `vipUntil` saniye cinsindendir, `vipLifetime` ömür boyu üyelikte true olur.
 */
export async function loadVipMembership(env, discordId) {
	const empty = { vip: false, vipTier: null, vipUntil: null, vipLifetime: false };
	if (!env?.DB || !discordId) return empty;
	try {
		const now = Math.floor(Date.now() / 1000);
		const row = await env.DB.prepare(
			'SELECT tier, lifetime, expires_at, active FROM vip_memberships WHERE discord_id = ?',
		)
			.bind(discordId)
			.first();
		if (!row) return empty;

		const lifetime = Boolean(row.lifetime);
		const active = Boolean(row.active) && (lifetime || (row.expires_at && row.expires_at > now));
		if (!active) return empty;

		return {
			vip: true,
			vipTier: String(row.tier || 'VIP').toUpperCase(),
			vipUntil: lifetime ? null : row.expires_at,
			vipLifetime: lifetime,
		};
	} catch {
		return empty;
	}
}

export function avatarUrl(user) {
	if (!user?.avatar) return null;
	const animated = user.avatar.startsWith('a_');
	return `https://cdn.discordapp.com/avatars/${user.discord_id}/${user.avatar}.${animated ? 'gif' : 'png'}?size=128`;
}

/**
 * Shape sent to the browser. The Discord ID is only exposed to its owner.
 * `origin` verilirse kullanıcının yüklediği avatarın göreli yolunu mutlak
 * adrese çevirir (launcher gibi tarayıcı dışı istemciler için).
 */
export function publicUser(user, origin) {
	if (!user) return null;
	const customAvatar = user.avatar_updated_at
		? `/api/avatar/${encodeURIComponent(user.discord_id)}?v=${user.avatar_updated_at}`
		: null;
	let resolvedAvatar = customAvatar || avatarUrl(user);
	if (resolvedAvatar && resolvedAvatar.startsWith('/') && origin) {
		resolvedAvatar = `${String(origin).replace(/\/+$/, '')}${resolvedAvatar}`;
	}
	return {
		id: user.discord_id,
		username: user.username,
		globalName: user.global_name,
		avatarUrl: resolvedAvatar,
		hasCustomAvatar: Boolean(customAvatar),
		provider: user.provider || 'discord',
		admin: isAdmin(user.discord_id),
		banned: Boolean(user.banned),
		tags: Array.isArray(user.tags) ? user.tags : [],
		createdAt: user.created_at,
	};
}

export function isSecureRequest(url) {
	return new URL(url).protocol === 'https:';
}

export async function currentUser(request, env) {
	const raw = readCookie(request, SESSION_COOKIE);
	if (raw) {
		const tokenHash = await sha256Hex(raw);
		const now = Math.floor(Date.now() / 1000);
		const row = await env.DB.prepare(
			`SELECT u.discord_id, u.username, u.global_name, u.avatar, u.created_at, u.banned, u.ban_reason,
			        COALESCE(u.provider, 'discord') AS provider,
			        (SELECT updated_at FROM user_avatars a WHERE a.user_id = u.discord_id) AS avatar_updated_at
			 FROM sessions s JOIN users u ON u.discord_id = s.discord_id
			 WHERE s.token_hash = ? AND s.expires_at > ? AND u.banned = 0`,
		)
			.bind(tokenHash, now)
			.first();

		if (row) return row;
	}

	return bearerUser(request, env);
}

/**
 * Resolves a launcher bearer token to its account. The launcher has no cookies,
 * so it sends `Authorization: Bearer <token>` on every request.
 */
export async function bearerUser(request, env) {
	const header = request.headers.get('Authorization') || '';
	const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
	if (!match) return null;

	const tokenHash = await sha256Hex(match[1]);
	const now = Math.floor(Date.now() / 1000);
	const row = await env.DB.prepare(
		`SELECT u.discord_id, u.username, u.global_name, u.avatar, u.created_at, u.banned, u.ban_reason,
		        COALESCE(u.provider, 'discord') AS provider,
		        (SELECT updated_at FROM user_avatars a WHERE a.user_id = u.discord_id) AS avatar_updated_at
		 FROM launcher_tokens t JOIN users u ON u.discord_id = t.discord_id
		 WHERE t.token_hash = ? AND t.expires_at > ? AND u.banned = 0`,
	)
		.bind(tokenHash, now)
		.first();

	if (!row) return null;

	await env.DB.prepare('UPDATE launcher_tokens SET last_used_at = ? WHERE token_hash = ?')
		.bind(now, tokenHash)
		.run();

	return row;
}

export async function createSession(request, env, discordId) {
	const token = randomToken(32);
	const tokenHash = await sha256Hex(token);
	const now = Math.floor(Date.now() / 1000);
	const expires = now + SESSION_TTL_SECONDS;
	const country = request.cf?.country ?? null;
	const agent = (request.headers.get('User-Agent') || '').slice(0, 200);

	await env.DB.prepare(
		`INSERT INTO sessions (token_hash, discord_id, created_at, expires_at, user_agent, ip_country)
		 VALUES (?, ?, ?, ?, ?, ?)`,
	)
		.bind(tokenHash, discordId, now, expires, agent, country)
		.run();

	const secure = isSecureRequest(request.url);
	return {
		token,
		header: cookie(SESSION_COOKIE, token, { maxAge: SESSION_TTL_SECONDS, secure }),
		expires,
	};
}

export async function destroySession(request, env) {
	const raw = readCookie(request, SESSION_COOKIE);
	const secure = isSecureRequest(request.url);
	if (raw) {
		const tokenHash = await sha256Hex(raw);
		await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
	}
	return cookie(SESSION_COOKIE, '', { maxAge: 0, secure });
}

export async function discordRequest(env, path, options = {}) {
	const response = await fetch(`https://discord.com/api/v10${path}`, {
		...options,
		headers: {
			// Bot tokenleri `Bot` öneki ister; `Bearer` OAuth2 kullanıcı tokeni içindir.
			authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
			'content-type': 'application/json',
			...options.headers,
		},
	});
	if (!response.ok) {
		const text = await response.text().catch(() => '');
		throw new Error(`Discord ${path} failed (${response.status}): ${text.slice(0, 200)}`);
	}
	return response.status === 204 ? null : response.json();
}

export async function audit(env, actorId, action, target = null, detail = null) {
	await env.DB.prepare(
		'INSERT INTO audit_log (actor_discord_id, action, target, detail, created_at) VALUES (?, ?, ?, ?, ?)',
	)
		.bind(actorId, action, target, detail, Math.floor(Date.now() / 1000))
		.run();
}

export function origin(request) {
	const url = new URL(request.url);
	// Discord OAuth'ta yalnızca kök alan adı kayıtlı; www istekleri de kök adrese sabitlenir.
	if (url.hostname === 'www.blockium.com.tr') return 'https://blockium.com.tr';
	return `${url.protocol}//${url.host}`;
}
