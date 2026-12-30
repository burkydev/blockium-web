import {
	SESSION_COOKIE,
	SESSION_TTL_SECONDS,
	cookie,
	currentUser,
	json,
	randomToken,
	readCookie,
	sha256Hex,
} from '../../_lib/index.js';
import { sameOrigin } from '../../_lib/auth.js';

/**
 * Oturum anahtarını döndürür (rotasyon): eski anahtar silinir, aynı bitiş
 * süresiyle yeni bir anahtar verilir. Çalınmış eski anahtar tekrar kullanılamaz.
 */
export async function onRequestPost({ request, env }) {
	if (!sameOrigin(request)) return json({ error: 'İstek kaynağı doğrulanamadı.' }, 403);
	const raw = readCookie(request, SESSION_COOKIE);
	if (!raw) return json({ error: 'Oturum bulunamadı.' }, 401);

	const user = await currentUser(request, env);
	if (!user) return json({ error: 'Oturum süresi doldu.' }, 401);

	const oldHash = await sha256Hex(raw);
	const old = await env.DB.prepare('SELECT expires_at FROM sessions WHERE token_hash = ?')
		.bind(oldHash)
		.first();
	if (!old) return json({ error: 'Oturum bulunamadı.' }, 401);

	const now = Math.floor(Date.now() / 1000);
	const token = randomToken(32);
	const tokenHash = await sha256Hex(token);
	const expires = Math.max(old.expires_at, now + 3600);
	await env.DB.batch([
		env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(oldHash),
		env.DB.prepare(
			`INSERT INTO sessions (token_hash, discord_id, created_at, expires_at, user_agent, ip_country, rotated_from)
			 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		).bind(
			tokenHash,
			user.discord_id,
			now,
			expires,
			(request.headers.get('User-Agent') || '').slice(0, 200),
			request.cf?.country ?? null,
			oldHash,
		),
	]);
	const secure = new URL(request.url).protocol === 'https:';
	return json(
		{ ok: true, token, expiresAt: expires },
		200,
		{
			'Set-Cookie': cookie(SESSION_COOKIE, token, {
				maxAge: Math.min(SESSION_TTL_SECONDS, Math.max(60, expires - now)),
				secure,
			}),
		},
	);
}
