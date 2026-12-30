import {
	SESSION_COOKIE,
	currentUser,
	json,
	readCookie,
	sha256Hex,
} from '../../_lib/index.js';
import {
	clientFingerprint,
	hashPassword,
	normalizeUsername,
	rateLimited,
	sameOrigin,
	validatePassword,
	validateUsername,
	verifyPassword,
} from '../../_lib/auth.js';

/** Yüklenen avatar baytlarının gerçek türünü sihirli baytlardan okur. */
function detectImageMime(bytes) {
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

/**
 * Hesap alanı: profil bilgisi, görünen ad, kullanıcı adı/şifre belirleme veya
 * değiştirme ve oturum iptali. Discord ile giriş yapmış bir hesap buradan
 * kullanıcı adı + şifre belirlerse aynı hesap launcher'da şifreyle de açılır.
 */
export async function onRequestGet({ request, env }) {
	const user = await currentUser(request, env);
	if (!user) return json({ error: 'Giriş yapmalısın.' }, 401);

	const cred = await env.DB.prepare(
		'SELECT username_norm, updated_at FROM auth_credentials WHERE user_id = ?',
	)
		.bind(user.discord_id)
		.first();
	const sessions = await env.DB.prepare(
		'SELECT COUNT(*) AS count FROM sessions WHERE discord_id = ? AND expires_at > ?',
	)
		.bind(user.discord_id, Math.floor(Date.now() / 1000))
		.first();
	const launcherTokens = await env.DB.prepare(
		'SELECT COUNT(*) AS count FROM launcher_tokens WHERE discord_id = ? AND expires_at > ?',
	)
		.bind(user.discord_id, Math.floor(Date.now() / 1000))
		.first();

	return json({
		account: {
			id: user.discord_id,
			username: user.username,
			displayName: user.global_name,
			provider: user.provider || 'discord',
			hasPassword: Boolean(cred),
			passwordUpdatedAt: cred?.updated_at ?? null,
			activeSessions: sessions?.count ?? 0,
			launcherSessions: launcherTokens?.count ?? 0,
			createdAt: user.created_at,
		},
	});
}

export async function onRequestPost({ request, env }) {
	if (!sameOrigin(request)) return json({ error: 'İstek kaynağı doğrulanamadı.' }, 403);
	const user = await currentUser(request, env);
	if (!user) return json({ error: 'Giriş yapmalısın.' }, 401);
	if (user.banned) return json({ error: 'Bu hesap yasaklandı.' }, 403);

	const limited = await rateLimited(
		env,
		`account:${user.discord_id}:${await clientFingerprint(request)}`,
		60,
		600,
	);
	if (limited) return limited;

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') return json({ error: 'Geçersiz istek.' }, 400);
	const action = String(body.action || '');
	const now = Math.floor(Date.now() / 1000);

	if (action === 'profile') {
		const displayName = String(body.displayName ?? '').trim().slice(0, 40);
		if (displayName.length > 40) return json({ error: 'Görünen ad en fazla 40 karakter olabilir.' }, 400);
		await env.DB.prepare('UPDATE users SET global_name = ? WHERE discord_id = ?')
			.bind(displayName || null, user.discord_id)
			.run();
		return json({ ok: true, displayName: displayName || null });
	}

	if (action === 'password') {
		const currentPassword = String(body.currentPassword ?? '');
		const newPassword = String(body.newPassword ?? '');
		const requestedUsername = String(body.username ?? '').trim();

		const cred = await env.DB.prepare('SELECT username_norm, password_hash FROM auth_credentials WHERE user_id = ?')
			.bind(user.discord_id)
			.first();

		if (cred && !currentPassword) {
			return json({ error: 'Mevcut şifreni girmelisin.' }, 400);
		}
		if (cred) {
			const ok = await verifyPassword(currentPassword, cred.password_hash);
			if (!ok) return json({ error: 'Mevcut şifre hatalı.' }, 401);
		}

		const username = requestedUsername || user.username;
		const usernameError = validateUsername(username);
		if (usernameError) return json({ error: usernameError }, 400);
		const usernameNorm = normalizeUsername(username);

		// Kullanıcı adı başka bir hesapta kullanılıyor mu? (kendi hesabı hariç)
		const clashCred = await env.DB.prepare(
			'SELECT user_id FROM auth_credentials WHERE username_norm = ? AND user_id != ?',
		)
			.bind(usernameNorm, user.discord_id)
			.first();
		const clashUser = await env.DB.prepare(
			'SELECT discord_id FROM users WHERE username = ? COLLATE NOCASE AND discord_id != ?',
		)
			.bind(username.trim(), user.discord_id)
			.first();
		if (clashCred || clashUser) {
			return json({ error: 'Bu kullanıcı adı kullanılamıyor; başka bir ad dene.' }, 409);
		}

		const passwordToSave = newPassword || null;
		if (!cred && !passwordToSave) {
			return json({ error: 'Yeni şifre gerekli.' }, 400);
		}
		let hash = cred?.password_hash ?? null;
		if (passwordToSave) {
			const passwordError = validatePassword(passwordToSave);
			if (passwordError) return json({ error: passwordError }, 400);
			hash = await hashPassword(passwordToSave);
		}

		const statements = [
			env.DB.prepare(
				cred
					? 'UPDATE auth_credentials SET username_norm = ?, password_hash = ?, updated_at = ? WHERE user_id = ?'
					: 'INSERT INTO auth_credentials (user_id, username_norm, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
			),
		];
		if (cred) {
			statements[0] = statements[0].bind(usernameNorm, hash, now, user.discord_id);
		} else {
			statements[0] = statements[0].bind(user.discord_id, usernameNorm, hash, now, now);
		}
		if (username.trim() !== user.username) {
			statements.push(
				env.DB.prepare('UPDATE users SET username = ? WHERE discord_id = ?').bind(
					username.trim(),
					user.discord_id,
				),
			);
		}
		// Şifre değişince diğer oturumlar düşer; mevcut tarayıcı oturumu kalır.
		const currentRaw = readCookie(request, SESSION_COOKIE);
		const currentHash = currentRaw ? await sha256Hex(currentRaw) : null;
		if (currentHash) {
			statements.push(
				env.DB.prepare('DELETE FROM sessions WHERE discord_id = ? AND token_hash != ?').bind(
					user.discord_id,
					currentHash,
				),
			);
		}
		statements.push(
			env.DB.prepare('DELETE FROM launcher_tokens WHERE discord_id = ?').bind(user.discord_id),
		);

		try {
			await env.DB.batch(statements);
		} catch (error) {
			if (/UNIQUE|constraint/i.test(String(error?.message || ''))) {
				return json({ error: 'Bu kullanıcı adı kullanılamıyor; başka bir ad dene.' }, 409);
			}
			return json({ error: 'Hesap güncellenemedi.' }, 500);
		}
		return json({ ok: true, username: username.trim(), hasPassword: true });
	}

	if (action === 'avatar') {
		const dataUrl = typeof body.image === 'string' ? body.image : '';
		const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
		if (!match) return json({ error: 'Desteklenmeyen görsel biçimi. PNG, JPEG veya WebP yükle.' }, 400);
		let bytes;
		try {
			const binary = atob(match[1].replace(/\s+/g, ''));
			bytes = new Uint8Array(binary.length);
			for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
		} catch {
			return json({ error: 'Görsel okunamadı.' }, 400);
		}
		if (bytes.length < 32 || bytes.length > 2 * 1024 * 1024) {
			return json({ error: 'Görsel boyutu 2 MB sınırını aşıyor.' }, 400);
		}
		const mime = detectImageMime(bytes);
		if (!mime) return json({ error: 'Dosya geçerli bir PNG, JPEG veya WebP görseli değil.' }, 400);

		const stamp = Date.now();
		await env.DB.prepare(
			`INSERT INTO user_avatars (user_id, mime, image, updated_at) VALUES (?, ?, ?, ?)
			 ON CONFLICT(user_id) DO UPDATE SET
			   mime = excluded.mime, image = excluded.image, updated_at = excluded.updated_at`,
		)
			.bind(user.discord_id, mime, bytes, stamp)
			.run();
		return json({
			ok: true,
			avatarUrl: `/api/avatar/${encodeURIComponent(user.discord_id)}?v=${stamp}`,
			hasCustomAvatar: true,
		});
	}

	if (action === 'remove-avatar') {
		await env.DB.prepare('DELETE FROM user_avatars WHERE user_id = ?')
			.bind(user.discord_id)
			.run();
		return json({ ok: true, hasCustomAvatar: false });
	}

	if (action === 'revoke-sessions') {
		const currentRaw = readCookie(request, SESSION_COOKIE);
		const currentHash = currentRaw ? await sha256Hex(currentRaw) : '';
		await env.DB.batch([
			env.DB.prepare('DELETE FROM sessions WHERE discord_id = ? AND token_hash != ?').bind(
				user.discord_id,
				currentHash,
			),
			env.DB.prepare('DELETE FROM launcher_tokens WHERE discord_id = ?').bind(user.discord_id),
		]);
		return json({ ok: true });
	}

	if (action === 'sign-out-everywhere') {
		await env.DB.batch([
			env.DB.prepare('DELETE FROM sessions WHERE discord_id = ?').bind(user.discord_id),
			env.DB.prepare('DELETE FROM launcher_tokens WHERE discord_id = ?').bind(user.discord_id),
		]);
		return json({ ok: true }, 200, {
			'Set-Cookie': `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure`,
		});
	}

	return json({ error: 'Bilinmeyen işlem.' }, 400);
}
