import {
	LAUNCHER_CODE_TTL_SECONDS,
	currentUser,
	json,
	randomToken,
	readCookie,
	sha256Hex,
} from '../../../_lib/index.js';

const PENDING_COOKIE = 'blockium_join_port';

function launcherPort(value) {
	if (typeof value !== 'string' || !/^\d{2,5}$/.test(value)) return null;
	const port = Number(value);
	if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
	return port;
}

/**
 * Giriş sonrası launcher'a tek kullanımlık kodu teslim eder.
 *
 * Kod `/api/launcher/token` ile token'a çevrilir. Burada oyun kapısı yoktur:
 * Discord sunucusuna katılmak zorunlu değildir.
 */
export async function onRequestGet({ request, env }) {
	const url = new URL(request.url);
	// Port yalnızca sunucunun yazdığı HttpOnly çerezden okunur; adres
	// çubuğundaki ?port= parametresi kabul edilmez (oturum kodu sızıntısı).
	const port = launcherPort(readCookie(request, PENDING_COOKIE) ?? '');

	if (!port) return redirect(request, null, 'ok');

	const user = await currentUser(request, env);
	if (!user) return redirect(request, port, 'state');
	if (user.banned) return redirect(request, port, 'banned');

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
