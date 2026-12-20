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

export function isAdmin(discordId) {
	return typeof discordId === 'string' && ADMIN_IDS.includes(discordId);
}

/** Kullanıcı adının sağındaki etiketler için izin verilen renkler. */
export const TAG_COLORS = ['gold', 'red', 'blue', 'green', 'purple', 'orange', 'pink', 'gray'];

export function normalizeTagColor(value) {
	const color = String(value ?? '').trim().toLowerCase();
	return TAG_COLORS.includes(color) ? color : 'gold';
}

/**
 * Kullanıcının etiketleri: aktif VIP üyeliği varsa VIP etiketi otomatik
 * eklenir, ardından panelden verilen roller gelir.
 */
export async function loadUserTags(env, discordId) {
	if (!env?.DB || !discordId) return [];
	try {
		const now = Math.floor(Date.now() / 1000);
		const [roles, vip] = await env.DB.batch([
			env.DB.prepare(
				'SELECT label, color FROM user_roles WHERE discord_id = ? ORDER BY sort_order ASC, id ASC',
			).bind(discordId),
			env.DB.prepare(
				'SELECT lifetime, expires_at, active FROM vip_memberships WHERE discord_id = ?',
			).bind(discordId),
		]);

		const tags = [];
		const vipRow = vip.results?.[0];
		const vipActive = Boolean(
			vipRow?.active && (vipRow.lifetime || (vipRow.expires_at && vipRow.expires_at > now)),
		);
		if (vipActive) tags.push({ label: 'VIP', color: 'gold', auto: true });

		const seen = new Set(['VIP']);
		for (const row of roles.results || []) {
			const label = String(row.label || '').trim().slice(0, 24);
			if (!label || seen.has(label.toUpperCase())) continue;
			seen.add(label.toUpperCase());
			tags.push({ label, color: normalizeTagColor(row.color) });
		}
		return tags;
	} catch {
		return [];
	}
}

export function avatarUrl(user) {
	if (!user?.avatar) return null;
	const animated = user.avatar.startsWith('a_');
	return `https://cdn.discordapp.com/avatars/${user.discord_id}/${user.avatar}.${animated ? 'gif' : 'png'}?size=128`;
}

/** Shape sent to the browser. The Discord ID is only exposed to its owner. */
export function publicUser(user) {
	if (!user) return null;
	return {
		id: user.discord_id,
		username: user.username,
		globalName: user.global_name,
		avatarUrl: avatarUrl(user),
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
			`SELECT u.discord_id, u.username, u.global_name, u.avatar, u.created_at, u.banned, u.ban_reason
			 FROM sessions s JOIN users u ON u.discord_id = s.discord_id
			 WHERE s.token_hash = ? AND s.expires_at > ?`,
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
		`SELECT u.discord_id, u.username, u.global_name, u.avatar, u.created_at, u.banned, u.ban_reason
		 FROM launcher_tokens t JOIN users u ON u.discord_id = t.discord_id
		 WHERE t.token_hash = ? AND t.expires_at > ?`,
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
	return `${url.protocol}//${url.host}`;
}
