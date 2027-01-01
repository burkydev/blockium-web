/**
 * Yönetim paneli ek modülü:
 *  - A) Launcher Site Güncellemesi (site üzerinden indirilen kurucu/exe)
 *  - B) Launcher Güncelleme (mevcut kurulumlar için imzalı otomatik paket)
 *  - Yönetici MFA (TOTP), kritik işlem adımı ve rol yönetimi
 *
 * Eski admin API'si (functions/api/admin.js) bu modüldeki işleyicileri kendi
 * GET/POST akışının başında çağırır; bilinmeyen görünüm/eylemlerde `null`
 * döner ve eski kod yolu değişmeden çalışmaya devam eder.
 */

import {
	ASSIGNABLE_ROLES,
	base64ToBytes,
	bytesToHex,
	clientFingerprint,
	generateTotpSecret,
	hasStepUp,
	isAssignableRole,
	isLocalUserId,
	loadRoles,
	rateLimited,
	signManifest,
	signingKeyConfigured,
	timingSafeEqual,
	totpUri,
	verifyPassword,
	verifyTotp,
} from './auth.js';
import { audit, isAdmin, json, randomToken, sha256Hex } from './index.js';

const MAX_PART_BYTES = 256 * 1024;
const MAX_PARTS = 800;
const MIN_RELEASE_BYTES = 16 * 1024;
// Launcher istemcisi 1 MB altındaki güncelleme paketlerini reddeder.
const MIN_LAUNCHER_UPDATE_BYTES = 1024 * 1024;
const MAX_RELEASE_BYTES = 160 * 1024 * 1024;
const STEPUP_TTL_SECONDS = 600;

/* ------------------------------ yardımcılar ------------------------------ */

function toBase64(bytes) {
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary);
}

function decodePartBase64(data) {
	if (typeof data !== 'string' || data.length === 0 || data.length > 350000) return null;
	if (data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
	let binary;
	try {
		binary = atob(data);
	} catch {
		return null;
	}
	if (binary.length > MAX_PART_BYTES) return null;
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

function cleanVersion(value) {
	const version = String(value ?? '').trim().replace(/^v/i, '');
	if (!/^\d+\.\d+(?:\.\d+)?(?:[-+][A-Za-z0-9.-]+)?$/.test(version)) return null;
	return version.slice(0, 32);
}

function versionTuple(value) {
	const match = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(value || ''));
	if (!match) return null;
	return [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
}

function compareVersions(a, b) {
	const left = versionTuple(a);
	const right = versionTuple(b);
	if (!left || !right) return 0;
	for (let i = 0; i < 3; i += 1) if (left[i] !== right[i]) return left[i] - right[i];
	return 0;
}

function cleanFilename(value, fallback) {
	const name = String(value ?? '').trim().split(/[\\/]/).pop() || '';
	const safe = name.replace(/[^A-Za-z0-9._ -]/g, '_').slice(0, 100);
	return safe || fallback;
}

function cleanSha(value) {
	const sha = String(value ?? '').trim().toLowerCase();
	return /^[a-f0-9]{64}$/.test(sha) ? sha : null;
}

/** Boş değer hedef yok (herkes) demektir; geçersiz IP null döner. */
function cleanIp(value) {
	const raw = String(value ?? '').trim().toLowerCase();
	if (!raw) return null;
	if (/^\d{1,3}(\.\d{1,3}){3}$/.test(raw)) {
		return raw.split('.').every((part) => Number(part) <= 255) ? raw : null;
	}
	if (raw.length <= 45 && raw.includes(':') && /^[0-9a-f:.]+$/.test(raw)) return raw;
	return null;
}

function requesterIp(request) {
	if (!request) return '';
	const direct = request.headers.get('cf-connecting-ip');
	if (direct) return direct.trim().toLowerCase();
	const forwarded = request.headers.get('x-forwarded-for');
	if (forwarded) return forwarded.split(',')[0].trim().toLowerCase();
	return '';
}

async function readPartsHash(env, partsTable, idColumn, id, parts, sizeBytes) {
	const supportsDigest = typeof crypto.DigestStream === 'function';
	const digestStream = supportsDigest ? new crypto.DigestStream('SHA-256') : null;
	const writer = digestStream ? digestStream.getWriter() : null;
	const chunks = [];
	let total = 0;

	for (let index = 0; index < parts; index += 1) {
		const row = await env.DB.prepare(
			`SELECT data FROM ${partsTable} WHERE ${idColumn} = ? AND part_index = ?`,
		)
			.bind(id, index)
			.first();
		if (!row) return { error: `Parça ${index + 1} eksik.` };
		const bytes = decodePartBase64(row.data);
		if (!bytes) return { error: `Parça ${index + 1} bozuk.` };
		total += bytes.length;
		if (writer) await writer.write(bytes);
		else chunks.push(bytes);
	}
	if (total !== sizeBytes) {
		if (writer) await writer.abort().catch(() => {});
		return { error: `Dosya boyutu beklenenden farklı (${total} / ${sizeBytes} bayt).` };
	}

	if (writer) {
		await writer.close();
		const digest = await digestStream.digest;
		return { sha256: bytesToHex(digest) };
	}
	const merged = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		merged.set(chunk, offset);
		offset += chunk.length;
	}
	const digest = await crypto.subtle.digest('SHA-256', merged);
	return { sha256: bytesToHex(digest) };
}

async function requireStepUp(request, env, actorId) {
	if (await hasStepUp(request, env, actorId)) return null;
	return json(
		{
			error:
				'Bu kritik işlem için yeniden kimlik doğrulaması gerekiyor. Yönetici adım şifresini gir.',
			code: 'step_up_required',
		},
		403,
	);
}

/* --------------------------------- GET --------------------------------- */

export async function handleAdminExtGet(env, url, actorId, request = null) {
	const view = url.searchParams.get('view');

	if (view === 'site-updates') {
		const { results } = await env.DB.prepare(
			`SELECT id, version, notes, filename, size_bytes, sha256, parts, signature,
			        uploaded_by, uploaded_at, published_at, published_by, active
			 FROM site_releases WHERE deleted_at IS NULL
			 ORDER BY uploaded_at DESC LIMIT 100`,
		).all();
		return json({
			view,
			releases: (results || []).map((row) => ({
				id: row.id,
				version: row.version,
				notes: row.notes || '',
				filename: row.filename,
				sizeBytes: row.size_bytes,
				sha256: row.sha256,
				parts: row.parts,
				signed: Boolean(row.signature),
				uploadedBy: row.uploaded_by,
				uploadedAt: row.uploaded_at,
				publishedAt: row.published_at,
				publishedBy: row.published_by,
				active: Boolean(row.active),
			})),
		});
	}

	if (view === 'launcher-updates') {
		const { results } = await env.DB.prepare(
			`SELECT id, version, notes, filename, size_bytes, sha256, parts, manifest, signature,
			        key_id, target_ip, uploaded_by, uploaded_at, published_at, published_by, active
			 FROM launcher_updates WHERE deleted_at IS NULL
			 ORDER BY uploaded_at DESC LIMIT 100`,
		).all();
		const signingReady = signingKeyConfigured(env);
		return json({
			view,
			signingReady,
			publicKey: typeof env.UPDATE_PUBLIC_KEY === 'string' ? env.UPDATE_PUBLIC_KEY : null,
			keyId: env.UPDATE_KEY_ID || 'v1',
			requestIp: requesterIp(request) || null,
			updates: (results || []).map((row) => ({
				id: row.id,
				version: row.version,
				notes: row.notes || '',
				filename: row.filename,
				sizeBytes: row.size_bytes,
				sha256: row.sha256,
				parts: row.parts,
				manifest: row.manifest,
				signature: row.signature,
				keyId: row.key_id,
				targetIp: row.target_ip || null,
				uploadedBy: row.uploaded_by,
				uploadedAt: row.uploaded_at,
				publishedAt: row.published_at,
				publishedBy: row.published_by,
				active: Boolean(row.active),
			})),
		});
	}

	if (view === 'security') {
		const mfa = await env.DB.prepare(
			'SELECT confirmed, created_at, confirmed_at FROM admin_mfa WHERE user_id = ?',
		)
			.bind(actorId)
			.first();
		const roles = [...(await loadRoles(env, actorId))];
		const stepup = await hasStepUp(
			new Request('https://local/', {
				headers: { Authorization: '' },
			}),
			env,
			actorId,
		).catch(() => false);
		void stepup;
		const { results } = await env.DB.prepare(
			`SELECT r.user_id, r.role, r.active, r.created_at, u.username, u.global_name
			 FROM admin_roles r LEFT JOIN users u ON u.discord_id = r.user_id
			 ORDER BY r.created_at DESC LIMIT 100`,
		).all();
		return json({
			view,
			mfa: {
				enrolled: Boolean(mfa?.confirmed),
				createdAt: mfa?.created_at ?? null,
				confirmedAt: mfa?.confirmed_at ?? null,
			},
			roles,
			assignableRoles: [...ASSIGNABLE_ROLES],
			admins: results || [],
		});
	}

	return null;
}

/* --------------------------------- POST --------------------------------- */

export async function handleAdminExtPost(request, env, body, actor, roles) {
	const action = String(body?.action || '');
	const now = Math.floor(Date.now() / 1000);

	/* --------------------------- güvenlik: MFA --------------------------- */

	if (action === 'mfa-setup') {
		const limitedSetup = await rateLimited(
			env,
			`mfa-setup:${actor.discord_id}:${await clientFingerprint(request)}`,
			10,
			600,
		);
		if (limitedSetup) return limitedSetup;
		const existing = await env.DB.prepare('SELECT confirmed FROM admin_mfa WHERE user_id = ?')
			.bind(actor.discord_id)
			.first();
		if (existing?.confirmed) return json({ error: 'MFA zaten etkin.' }, 400);
		const secret = generateTotpSecret();
		await env.DB.prepare(
			`INSERT INTO admin_mfa (user_id, secret, confirmed, recovery_hashes, created_at)
			 VALUES (?, ?, 0, '[]', ?)
			 ON CONFLICT(user_id) DO UPDATE SET secret = excluded.secret, confirmed = 0, recovery_hashes = '[]', created_at = excluded.created_at, confirmed_at = NULL`,
		)
			.bind(actor.discord_id, secret, now)
			.run();
		return json({
			ok: true,
			secret,
			otpauthUri: totpUri(secret, actor.username || actor.discord_id),
		});
	}

	if (action === 'mfa-enable') {
		const limited = await rateLimited(
			env,
			`mfa-enable:${actor.discord_id}:${await clientFingerprint(request)}`,
			10,
			600,
		);
		if (limited) return limited;
		const row = await env.DB.prepare('SELECT secret, confirmed FROM admin_mfa WHERE user_id = ?')
			.bind(actor.discord_id)
			.first();
		if (!row || row.confirmed) return json({ error: 'Önce MFA kurulumunu başlat.' }, 400);
		const valid = await verifyTotp(row.secret, body.code);
		if (!valid) return json({ error: 'Doğrulama kodu geçersiz.' }, 400);
		const recoveryCodes = [];
		const hashes = [];
		for (let i = 0; i < 8; i += 1) {
			const code = randomToken(6).replace(/[-_]/g, '').slice(0, 8).toUpperCase();
			recoveryCodes.push(code);
			hashes.push(await sha256Hex(`recovery:${actor.discord_id}:${code}`));
		}
		await env.DB.prepare(
			'UPDATE admin_mfa SET confirmed = 1, confirmed_at = ?, recovery_hashes = ? WHERE user_id = ?',
		)
			.bind(now, JSON.stringify(hashes), actor.discord_id)
			.run();
		return json({ ok: true, recoveryCodes });
	}

	if (action === 'mfa-disable') {
		const guard = await requireStepUp(request, env, actor.discord_id);
		if (guard) return guard;
		await env.DB.batch([
			env.DB.prepare('DELETE FROM admin_mfa WHERE user_id = ?').bind(actor.discord_id),
			env.DB.prepare('DELETE FROM admin_stepups WHERE user_id = ?').bind(actor.discord_id),
		]);
		return json({ ok: true });
	}

	if (action === 'mfa-stepup') {
		const limited = await rateLimited(
			env,
			`stepup:${actor.discord_id}:${await clientFingerprint(request)}`,
			15,
			600,
		);
		if (limited) return limited;

		const row = await env.DB.prepare(
			'SELECT secret, confirmed, recovery_hashes FROM admin_mfa WHERE user_id = ?',
		)
			.bind(actor.discord_id)
			.first();

		let verified = false;
		// Cloudflare secret'ı olarak tanımlı sabit yönetici adım şifresi.
		// Koda gömülmez; karşılaştırma SHA-256 özetleri üzerinden sabit sürede yapılır.
		const configuredPassword =
			typeof env.ADMIN_STEPUP_PASSWORD === 'string' ? env.ADMIN_STEPUP_PASSWORD : '';
		const providedPassword =
			typeof body.password === 'string' && body.password
				? body.password
				: typeof body.code === 'string'
					? body.code
					: '';
		if (configuredPassword && providedPassword) {
			const providedHash = await sha256Hex(providedPassword);
			const expectedHash = await sha256Hex(configuredPassword);
			if (timingSafeEqual(providedHash, expectedHash)) verified = true;
		}
		if (!verified && row?.confirmed && body.code) {
			const code = String(body.code).trim();
			if (/^\d{6}$/.test(code)) {
				verified = await verifyTotp(row.secret, code);
			} else if (code.length >= 6) {
				const hash = await sha256Hex(`recovery:${actor.discord_id}:${code.toUpperCase()}`);
				let hashes = [];
				try {
					hashes = JSON.parse(row.recovery_hashes || '[]');
				} catch {
					hashes = [];
				}
				if (hashes.some((item) => timingSafeEqual(item, hash))) {
					// Atomik tüketim: yalnızca okunan liste hâlâ aynıysa güncelle.
					// Eşzamanlı iki istekten yalnızca biri kodu kullanabilir.
					const remaining = hashes.filter((item) => !timingSafeEqual(item, hash));
					const consumed = await env.DB.prepare(
						'UPDATE admin_mfa SET recovery_hashes = ? WHERE user_id = ? AND recovery_hashes = ?',
					)
						.bind(JSON.stringify(remaining), actor.discord_id, row.recovery_hashes || '[]')
						.run();
					if ((consumed.meta?.changes ?? 0) === 1) verified = true;
				}
			}
		}
		if (!verified && body.password && isLocalUserId(actor.discord_id)) {
			const cred = await env.DB.prepare(
				'SELECT password_hash FROM auth_credentials WHERE user_id = ?',
			)
				.bind(actor.discord_id)
				.first();
			if (cred) verified = await verifyPassword(String(body.password), cred.password_hash);
		}
		if (!verified) {
			return json(
				{
					error: row?.confirmed
						? 'Doğrulama kodu geçersiz.'
						: 'Önce Güvenlik bölümünden iki adımlı doğrulamayı (MFA) etkinleştirmelisin.',
					code: row?.confirmed ? 'invalid_code' : 'mfa_not_enrolled',
				},
				403,
			);
		}
		const token = randomToken(32);
		await env.DB.prepare(
			'INSERT INTO admin_stepups (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
		)
			.bind(await sha256Hex(token), actor.discord_id, now, now + STEPUP_TTL_SECONDS)
			.run();
		return json({
			ok: true,
			token,
			expiresAt: now + STEPUP_TTL_SECONDS,
			header: 'X-Admin-Stepup',
		});
	}

	/* ------------------------ rol yönetimi (owner) ------------------------ */

	if (action === 'role-grant' || action === 'role-revoke') {
		if (!roles.has('owner')) return json({ error: 'Bu işlem yalnızca Blockium Geliştiricisi içindir.' }, 403);
		const guard = await requireStepUp(request, env, actor.discord_id);
		if (guard) return guard;
		const target = String(body.userId ?? '').trim().slice(0, 80);
		const role = String(body.role ?? '').trim().toLowerCase();
		// `owner` veritabanından atanamaz; yalnızca dört personel rolü verilebilir.
		if (!target || !isAssignableRole(role)) {
			return json({ error: 'Geçersiz kullanıcı veya rol.' }, 400);
		}
		// Yerleşik kurucuların/yöneticilerin rolleri panelden değiştirilemez.
		if (isAdmin(target)) {
			return json({ error: 'Blockium Geliştiricisi hesaplarının rolleri değiştirilemez.' }, 400);
		}
		const exists = await env.DB.prepare('SELECT discord_id FROM users WHERE discord_id = ?')
			.bind(target)
			.first();
		if (!exists) return json({ error: 'Kullanıcı bulunamadı.' }, 404);
		if (action === 'role-grant') {
			await env.DB.prepare(
				`INSERT INTO admin_roles (user_id, role, active, granted_by, created_at)
				 VALUES (?, ?, 1, ?, ?)
				 ON CONFLICT(user_id, role) DO UPDATE SET active = 1, granted_by = excluded.granted_by`,
			)
				.bind(target, role, actor.discord_id, now)
				.run();
		} else {
			await env.DB.prepare(
				'UPDATE admin_roles SET active = 0 WHERE user_id = ? AND role = ?',
			)
				.bind(target, role)
				.run();
		}
		await audit(
			env,
			actor.discord_id,
			action === 'role-grant' ? 'role-grant' : 'role-revoke',
			target,
			role,
		);
		return json({ ok: true });
	}

	/* ------------------- A) Launcher Site Güncellemesi ------------------- */

	if (action === 'site-release-init') {
		const version = cleanVersion(body.version);
		if (!version) return json({ error: 'Sürüm biçimi geçersiz (örn. 1.0.7).' }, 400);
		const filename = cleanFilename(body.filename, 'blockium-app.exe');
		if (!/\.exe$/i.test(filename)) return json({ error: 'Yalnızca .exe dosyası yüklenebilir.' }, 400);
		const sizeBytes = Number(body.sizeBytes);
		if (!Number.isInteger(sizeBytes) || sizeBytes < MIN_RELEASE_BYTES || sizeBytes > MAX_RELEASE_BYTES) {
			return json({ error: 'Dosya boyutu 16 KB - 160 MB arasında olmalı.' }, 400);
		}
		const sha256 = cleanSha(body.sha256);
		if (!sha256) return json({ error: 'SHA-256 özeti geçersiz.' }, 400);
		const parts = Number(body.parts);
		if (!Number.isInteger(parts) || parts < 1 || parts > MAX_PARTS) {
			return json({ error: 'Parça sayısı geçersiz.' }, 400);
		}
		const notes = String(body.notes ?? '').trim().slice(0, 4000) || null;
		const result = await env.DB.prepare(
			`INSERT INTO site_releases (version, notes, filename, size_bytes, sha256, parts, uploaded_by, uploaded_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		)
			.bind(version, notes, filename, sizeBytes, sha256, parts, actor.discord_id, now)
			.run();
		return json({ ok: true, id: result.meta?.last_row_id });
	}

	if (action === 'site-release-part') {
		const id = Number(body.id);
		const index = Number(body.index);
		const row = await env.DB.prepare(
			'SELECT id, parts, published_at FROM site_releases WHERE id = ? AND deleted_at IS NULL',
		)
			.bind(id)
			.first();
		if (!row) return json({ error: 'Yükleme bulunamadı.' }, 404);
		if (row.published_at) return json({ error: 'Yayınlanmış sürüm değiştirilemez.' }, 409);
		if (!Number.isInteger(index) || index < 0 || index >= row.parts) {
			return json({ error: 'Parça sırası geçersiz.' }, 400);
		}
		const bytes = decodePartBase64(body.data);
		if (!bytes) return json({ error: 'Parça verisi geçersiz veya çok büyük.' }, 400);
		await env.DB.prepare(
			`INSERT INTO site_release_parts (release_id, part_index, data) VALUES (?, ?, ?)
			 ON CONFLICT(release_id, part_index) DO UPDATE SET data = excluded.data`,
		)
			.bind(id, index, toBase64(bytes))
			.run();
		return json({ ok: true, index });
	}

	if (action === 'site-release-finish') {
		const id = Number(body.id);
		const row = await env.DB.prepare(
			'SELECT id, sha256, size_bytes, parts, published_at FROM site_releases WHERE id = ? AND deleted_at IS NULL',
		)
			.bind(id)
			.first();
		if (!row) return json({ error: 'Yükleme bulunamadı.' }, 404);
		if (row.published_at) return json({ error: 'Bu sürüm zaten yayınlandı.' }, 409);
		const hash = await readPartsHash(env, 'site_release_parts', 'release_id', id, row.parts, row.size_bytes);
		if (hash.error) return json({ error: hash.error }, 400);
		if (hash.sha256 !== row.sha256) {
			return json({ error: 'Yüklenen dosyanın SHA-256 özeti beyan edilenle uyuşmuyor.' }, 400);
		}
		return json({ ok: true, verified: true, sha256: hash.sha256 });
	}

	if (action === 'site-release-cancel') {
		const id = Number(body.id);
		const row = await env.DB.prepare(
			'SELECT id, published_at FROM site_releases WHERE id = ? AND deleted_at IS NULL',
		)
			.bind(id)
			.first();
		if (!row) return json({ error: 'Yükleme bulunamadı.' }, 404);
		if (row.published_at) return json({ error: 'Yayınlanmış sürüm iptal edilemez.' }, 409);
		await env.DB.batch([
			env.DB.prepare('DELETE FROM site_release_parts WHERE release_id = ?').bind(id),
			env.DB.prepare('DELETE FROM site_releases WHERE id = ?').bind(id),
		]);
		return json({ ok: true });
	}

	if (action === 'site-release-publish') {
		const guard = await requireStepUp(request, env, actor.discord_id);
		if (guard) return guard;
		const id = Number(body.id);
		const row = await env.DB.prepare(
			'SELECT id, sha256, size_bytes, parts, published_at FROM site_releases WHERE id = ? AND deleted_at IS NULL',
		)
			.bind(id)
			.first();
		if (!row) return json({ error: 'Sürüm bulunamadı.' }, 404);
		// Yayından önce bütünlük her zaman yeniden doğrulanır.
		const hash = await readPartsHash(env, 'site_release_parts', 'release_id', id, row.parts, row.size_bytes);
		if (hash.error) return json({ error: hash.error }, 400);
		if (hash.sha256 !== row.sha256) {
			return json({ error: 'Dosya doğrulanamadı; yayınlanmadı (SHA-256 uyuşmuyor).' }, 400);
		}
		// Atomik geçiş: önce eski aktifler pasife alınır, sonra yeni sürüm aktif olur.
		// Eski sürümün parçaları silinmez; yeni sürüm doğrulanana kadar korunur.
		await env.DB.batch([
			env.DB.prepare('UPDATE site_releases SET active = 0 WHERE active = 1 AND id != ?').bind(id),
			env.DB.prepare(
				'UPDATE site_releases SET active = 1, published_at = ?, published_by = ? WHERE id = ?',
			).bind(now, actor.discord_id, id),
		]);
		return json({ ok: true, activeId: id });
	}

	if (action === 'site-release-delete') {
		const guard = await requireStepUp(request, env, actor.discord_id);
		if (guard) return guard;
		const id = Number(body.id);
		const row = await env.DB.prepare(
			'SELECT id, active, published_at FROM site_releases WHERE id = ? AND deleted_at IS NULL',
		)
			.bind(id)
			.first();
		if (!row) return json({ error: 'Sürüm bulunamadı.' }, 404);
		if (row.active) {
			return json({ error: 'Yayındaki sürüm silinemez; önce yeni bir sürüm yayınla.' }, 409);
		}
		await env.DB.batch([
			env.DB.prepare('DELETE FROM site_release_parts WHERE release_id = ?').bind(id),
			env.DB.prepare('UPDATE site_releases SET deleted_at = ? WHERE id = ?').bind(now, id),
		]);
		return json({ ok: true });
	}

	/* ---------------------- B) Launcher Güncelleme ---------------------- */

	if (action === 'launcher-update-init') {
		const version = cleanVersion(body.version);
		if (!version) return json({ error: 'Sürüm biçimi geçersiz (örn. 1.0.7).' }, 400);
		const filename = cleanFilename(body.filename, 'Blockium Launcher.exe');
		// Launcher kendini güncellerken indirilen dosyayı çalışan uygulama
		// dosyasının yerine koyar; bu yüzden yalnızca uygulama .exe dosyası
		// kabul edilir. Setup/installer veya arşiv yüklenirse kurulum bozulur.
		if (!/\.exe$/i.test(filename) || /(setup|installer|kurulum)/i.test(filename)) {
			return json(
				{
					error:
						'Launcher güncellemesi için kurulum (setup) dosyası değil, launcher uygulama dosyası (.exe) yüklenmeli (ör. Blockium Launcher.exe).',
				},
				400,
			);
		}
		const sizeBytes = Number(body.sizeBytes);
		if (
			!Number.isInteger(sizeBytes) ||
			sizeBytes < MIN_LAUNCHER_UPDATE_BYTES ||
			sizeBytes > MAX_RELEASE_BYTES
		) {
			return json({ error: 'Launcher uygulama dosyası 1 MB - 160 MB arasında olmalı.' }, 400);
		}
		const sha256 = cleanSha(body.sha256);
		if (!sha256) return json({ error: 'SHA-256 özeti geçersiz.' }, 400);
		const parts = Number(body.parts);
		if (!Number.isInteger(parts) || parts < 1 || parts > MAX_PARTS) {
			return json({ error: 'Parça sayısı geçersiz.' }, 400);
		}
		const notes = String(body.notes ?? '').trim().slice(0, 4000);
		const rawTarget = String(body.targetIp ?? '').trim();
		const targetIp = cleanIp(rawTarget);
		if (rawTarget && !targetIp) {
			return json({ error: 'Test hedefi IP adresi geçersiz (ör. 149.86.141.103).' }, 400);
		}
		const result = await env.DB.prepare(
			`INSERT INTO launcher_updates (version, notes, filename, size_bytes, sha256, parts, manifest, signature, target_ip, uploaded_by, uploaded_at)
			 VALUES (?, ?, ?, ?, ?, ?, '', '', ?, ?, ?)`,
		)
			.bind(version, notes, filename, sizeBytes, sha256, parts, targetIp, actor.discord_id, now)
			.run();
		return json({ ok: true, id: result.meta?.last_row_id });
	}

	if (action === 'launcher-update-part') {
		const id = Number(body.id);
		const index = Number(body.index);
		const row = await env.DB.prepare(
			'SELECT id, parts, published_at FROM launcher_updates WHERE id = ? AND deleted_at IS NULL',
		)
			.bind(id)
			.first();
		if (!row) return json({ error: 'Yükleme bulunamadı.' }, 404);
		if (row.published_at) return json({ error: 'Yayınlanmış paket değiştirilemez.' }, 409);
		if (!Number.isInteger(index) || index < 0 || index >= row.parts) {
			return json({ error: 'Parça sırası geçersiz.' }, 400);
		}
		const bytes = decodePartBase64(body.data);
		if (!bytes) return json({ error: 'Parça verisi geçersiz veya çok büyük.' }, 400);
		await env.DB.prepare(
			`INSERT INTO launcher_update_parts (update_id, part_index, data) VALUES (?, ?, ?)
			 ON CONFLICT(update_id, part_index) DO UPDATE SET data = excluded.data`,
		)
			.bind(id, index, toBase64(bytes))
			.run();
		return json({ ok: true, index });
	}

	if (action === 'launcher-update-finish') {
		const id = Number(body.id);
		const row = await env.DB.prepare(
			`SELECT id, version, notes, filename, size_bytes, sha256, parts, uploaded_at, published_at
			 FROM launcher_updates WHERE id = ? AND deleted_at IS NULL`,
		)
			.bind(id)
			.first();
		if (!row) return json({ error: 'Yükleme bulunamadı.' }, 404);
		if (row.published_at) return json({ error: 'Bu paket zaten yayınlandı.' }, 409);
		const hash = await readPartsHash(env, 'launcher_update_parts', 'update_id', id, row.parts, row.size_bytes);
		if (hash.error) return json({ error: hash.error }, 400);
		if (hash.sha256 !== row.sha256) {
			return json({ error: 'Yüklenen paketin SHA-256 özeti beyan edilenle uyuşmuyor.' }, 400);
		}
		const manifest = JSON.stringify({
			version: row.version,
			notes: row.notes || '',
			filename: row.filename,
			sizeBytes: row.size_bytes,
			sha256: row.sha256,
			parts: row.parts,
			uploadedAt: row.uploaded_at,
		});
		// İmza anahtarı tanımlıysa paket imzalanır; tanımlı değilse SHA-256
		// bütünlük doğrulamasıyla imzasız olarak doğrudan yayınlanabilir.
		let signature = '';
		let keyId = null;
		if (signingKeyConfigured(env)) {
			try {
				signature = await signManifest(env, manifest);
				keyId = env.UPDATE_KEY_ID || 'v1';
			} catch (error) {
				return json({ error: `İmzalama başarısız: ${String(error?.message || error)}`, code: 'signing_failed' }, 500);
			}
		}
		await env.DB.prepare(
			'UPDATE launcher_updates SET manifest = ?, signature = ?, key_id = ? WHERE id = ?',
		)
			.bind(manifest, signature, keyId, id)
			.run();
		return json({ ok: true, verified: true, signed: Boolean(signature), keyId });
	}

	if (action === 'launcher-update-publish') {
		const guard = await requireStepUp(request, env, actor.discord_id);
		if (guard) return guard;
		const id = Number(body.id);
		const row = await env.DB.prepare(
			`SELECT id, version, sha256, size_bytes, parts, manifest, signature, published_at
			 FROM launcher_updates WHERE id = ? AND deleted_at IS NULL`,
		)
			.bind(id)
			.first();
		if (!row) return json({ error: 'Paket bulunamadı.' }, 404);
		if (!row.manifest) {
			return json({ error: 'Paket henüz doğrulanmadı; önce yükleme/doğrulama adımını tamamla.' }, 400);
		}
		const active = await env.DB.prepare(
			'SELECT version FROM launcher_updates WHERE active = 1 AND deleted_at IS NULL LIMIT 1',
		).first();
		if (active && compareVersions(row.version, active.version) <= 0) {
			return json(
				{ error: `Yeni sürüm (${row.version}) mevcut yayındaki sürümden (${active.version}) büyük olmalı.` },
				400,
			);
		}
		const hash = await readPartsHash(env, 'launcher_update_parts', 'update_id', id, row.parts, row.size_bytes);
		if (hash.error) return json({ error: hash.error }, 400);
		if (hash.sha256 !== row.sha256) {
			return json({ error: 'Paket doğrulanamadı; yayınlanmadı.' }, 400);
		}
		await env.DB.batch([
			env.DB.prepare('UPDATE launcher_updates SET active = 0 WHERE active = 1 AND id != ?').bind(id),
			env.DB.prepare(
				'UPDATE launcher_updates SET active = 1, published_at = ?, published_by = ? WHERE id = ?',
			).bind(now, actor.discord_id, id),
		]);
		return json({ ok: true, activeId: id });
	}

	if (action === 'launcher-update-cancel') {
		const id = Number(body.id);
		const row = await env.DB.prepare(
			'SELECT id, published_at FROM launcher_updates WHERE id = ? AND deleted_at IS NULL',
		)
			.bind(id)
			.first();
		if (!row) return json({ error: 'Yükleme bulunamadı.' }, 404);
		if (row.published_at) return json({ error: 'Yayınlanmış paket iptal edilemez.' }, 409);
		await env.DB.batch([
			env.DB.prepare('DELETE FROM launcher_update_parts WHERE update_id = ?').bind(id),
			env.DB.prepare('DELETE FROM launcher_updates WHERE id = ?').bind(id),
		]);
		return json({ ok: true });
	}

	if (action === 'launcher-update-delete') {
		const guard = await requireStepUp(request, env, actor.discord_id);
		if (guard) return guard;
		const id = Number(body.id);
		const row = await env.DB.prepare(
			'SELECT id, active FROM launcher_updates WHERE id = ? AND deleted_at IS NULL',
		)
			.bind(id)
			.first();
		if (!row) return json({ error: 'Paket bulunamadı.' }, 404);
		if (row.active) {
			return json({ error: 'Yayındaki paket silinemez; önce yeni bir sürüm yayınla.' }, 409);
		}
		await env.DB.batch([
			env.DB.prepare('DELETE FROM launcher_update_parts WHERE update_id = ?').bind(id),
			env.DB.prepare('UPDATE launcher_updates SET deleted_at = ? WHERE id = ?').bind(now, id),
		]);
		return json({ ok: true });
	}

	return null;
}

/** Adım şifresi gerektiren POST istekleri için ortak yardımcı. */
export async function adminStepUpError(request, env, actorId) {
	return requireStepUp(request, env, actorId);
}

/** Base64 yardımcısı testler ve diğer modüller için dışa aktarılır. */
export { base64ToBytes };
