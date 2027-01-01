import {
	bearerUser,
	cookie,
	currentUser,
	json,
	readCookie,
	SESSION_COOKIE,
	sha256Hex,
} from '../../_lib/index.js';
import { sameOrigin } from '../../_lib/auth.js';

/**
 * Oturumu kapatır. Çerezdeki ya da Authorization başlığındaki anahtarın
 * sahibine ait TÜM site oturumları ve launcher tokenleri iptal edilir.
 */
export async function onRequestPost({ request, env }) {
	if (!sameOrigin(request)) return json({ error: 'İstek kaynağı doğrulanamadı.' }, 403);

	const secure = new URL(request.url).protocol === 'https:';
	const clear = cookie(SESSION_COOKIE, '', { maxAge: 0, secure });

	// Launcher bir bearer token ile çıkış yapar: yalnızca launcher tokenleri
	// iptal edilir, tarayıcıdaki website oturumlarına dokunulmaz.
	const header = request.headers.get('Authorization') || '';
	const bearerToken = /^Bearer\s+(\S+)$/i.exec(header.trim())?.[1] || null;
	if (bearerToken && !(await currentUser(request, env))) {
		const launcherUser = await bearerUser(request, env);
		if (launcherUser) {
			await env.DB.prepare('DELETE FROM launcher_tokens WHERE discord_id = ?')
				.bind(launcherUser.discord_id)
				.run();
		} else {
			await env.DB.prepare('DELETE FROM launcher_tokens WHERE token_hash = ?')
				.bind(await sha256Hex(bearerToken))
				.run();
		}
		return json({ ok: true, scope: 'launcher' });
	}

	const user = (await currentUser(request, env)) || (await bearerUser(request, env));

	if (user) {
		await env.DB.batch([
			env.DB.prepare('DELETE FROM sessions WHERE discord_id = ?').bind(user.discord_id),
			env.DB.prepare('DELETE FROM launcher_tokens WHERE discord_id = ?').bind(user.discord_id),
			env.DB.prepare('DELETE FROM admin_stepups WHERE user_id = ?').bind(user.discord_id),
		]);
	} else {
		// Yalnızca gönderilen ham anahtar geçerliyse tek oturumu sil.
		const raw = readCookie(request, SESSION_COOKIE);
		const header = request.headers.get('Authorization') || '';
		const bearer = /^Bearer\s+(\S+)$/i.exec(header.trim())?.[1] || null;
		for (const token of [raw, bearer].filter(Boolean)) {
			const hash = await sha256Hex(token);
			await env.DB.batch([
				env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash),
				env.DB.prepare('DELETE FROM launcher_tokens WHERE token_hash = ?').bind(hash),
			]);
		}
	}

	return json({ ok: true }, 200, { 'Set-Cookie': clear });
}
