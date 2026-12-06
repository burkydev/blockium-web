import {
	LAUNCHER_CODE_TTL_SECONDS,
	currentUser,
	json,
	randomToken,
	readCookie,
	sha256Hex,
} from '../../../_lib/index.js';
import { guildStatus, isPlayAllowed } from '../../../_lib/discord.js';

const PENDING_COOKIE = 'blockium_join_port';

function launcherPort(value) {
	if (typeof value !== 'string' || !/^\d{2,5}$/.test(value)) return null;
	const port = Number(value);
	if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
	return port;
}

/**
 * Üyelik doğrulandıktan sonra launcher'a tek kullanımlık kodu teslim eder.
 * Kod yine `/api/launcher/token` ile taker'e çevrilir; orada da üyelik
 * yeniden kontrol edilir, böylece kapı iki katmanlı kalır.
 */
export async function onRequestGet({ request, env }) {
	const url = new URL(request.url);
	const port =
		launcherPort(url.searchParams.get('port') ?? '') ??
		launcherPort(readCookie(request, PENDING_COOKIE) ?? '');

	if (!port) return redirect(request, null, 'ok');

	const user = await currentUser(request, env);
	if (!user) return redirect(request, port, 'state');

	const membership = await guildStatus(env, user.discord_id);
	if (!isPlayAllowed(membership)) return redirect(request, port, 'discord_required');

	const now = Math.floor(Date.now() / 1000);
	const code = randomToken(32);
	await env.DB.prepare(
		'INSERT INTO launcher_codes (code_hash, discord_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
	)
		.bind(await sha256Hex(code), user.discord_id, now, now + LAUNCHER_CODE_TTL_SECONDS)
		.run();

	return redirect(request, port, 'ok', code);
}

function redirect(request, port, status, code = null) {
	const headers = new Headers();
	const secure = new URL(request.url).protocol === 'https:';
	if (port) {
		headers.append(
			'Set-Cookie',
			`${PENDING_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`,
		);
		const target = new URL(`http://127.0.0.1:${port}/callback`);
		target.searchParams.set('status', status);
		if (code) target.searchParams.set('code', code);
		headers.set('Location', target.toString());
	} else {
		const target = new URL(`${new URL(request.url).origin}/hesap/`);
		headers.set('Location', target.toString());
	}
	return new Response(null, { status: 302, headers });
}

export async function onRequestPost() {
	return json({ error: 'method_not_allowed' }, 405);
}
