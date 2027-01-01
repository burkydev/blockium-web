/**
 * Ortak hesap, MFA, imza ve hız sınırlama yardımcıları.
 *
 * Hiçbir gizli değer burada saklanmaz; imza özel anahtarı ve varsa diğer
 * sırlar yalnızca Cloudflare ortam değişkenlerinden okunur ve asla yanıt ya da
 * günlük çıktısına yazılmaz.
 */

import { currentUser, isAdmin, json, sha256Hex } from './index.js';

const encoder = new TextEncoder();

/* ------------------------------ sabitler ------------------------------ */

export const PBKDF2_ITERATIONS = 100000;
export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 200;
export const USERNAME_RE = /^[A-Za-z0-9_.]{3,20}$/;
export const LOCAL_PREFIX = 'local:';

/* --------------------------- rol ve izin matrisi --------------------------- */

/**
 * Yönetim paneli rolleri. `owner` yalnızca ADMIN_IDS hesaplarına verilir ve
 * veritabanından atanamaz. Diğer roller `admin_roles` tablosunda tutulur.
 */
export const ALL_PERMISSIONS = Object.freeze([
	'dashboard',
	'analytics',
	'users',
	'vip',
	'shop',
	'membership',
	'content',
	'settings',
	'releases',
	'cosmetics',
	'notifications',
	'badges',
	'audit',
	'health',
	'security',
	'updates',
	'maintenance',
	'roles',
]);

export const ROLE_DEFINITIONS = Object.freeze({
	owner: {
		label: 'Blockium Geliştiricisi',
		rank: 5,
		permissions: ['*'],
	},
	admin: {
		label: 'Yönetici',
		rank: 4,
		permissions: [
			'dashboard',
			'analytics',
			'users',
			'vip',
			'shop',
			'membership',
			'content',
			'settings',
			'releases',
			'cosmetics',
			'notifications',
			'audit',
			'health',
			'security',
		],
	},
	developer: {
		label: 'Developer',
		rank: 3,
		permissions: ['dashboard', 'analytics', 'health', 'updates', 'maintenance', 'audit', 'security', 'settings'],
	},
	moderator: {
		label: 'Moderatör',
		rank: 2,
		permissions: ['dashboard', 'users', 'membership', 'badges', 'audit', 'security'],
	},
	editor: {
		label: 'Editör',
		rank: 1,
		permissions: ['dashboard', 'analytics', 'content', 'shop', 'notifications', 'badges', 'audit', 'security'],
	},
});

export const ASSIGNABLE_ROLES = Object.freeze(['admin', 'developer', 'moderator', 'editor']);

export function isAssignableRole(role) {
	return ASSIGNABLE_ROLES.includes(String(role || ''));
}

export function isStaff(roles) {
	if (!roles) return false;
	const list = roles instanceof Set ? roles : new Set(roles);
	for (const role of list) {
		if (role !== 'owner' && !ASSIGNABLE_ROLES.includes(role)) continue;
		if (ROLE_DEFINITIONS[role]) return true;
	}
	return false;
}

/** Rollerin birleşik izin kümesi. `*` tüm izinleri açar. */
export function permissionsForRoles(roles) {
	const list = roles instanceof Set ? roles : new Set(roles);
	const out = new Set();
	for (const role of list) {
		const def = ROLE_DEFINITIONS[role];
		if (!def) continue;
		if (def.permissions.includes('*')) return new Set(ALL_PERMISSIONS);
		for (const permission of def.permissions) out.add(permission);
	}
	return out;
}

export function hasPermission(roles, permission) {
	if (!permission) return true;
	return permissionsForRoles(roles).has(permission);
}

/** Rollerin en yǬksek r��n�� (owner 5 ... edit��r 1; personel de�Yilse 0). */
export function highestRank(roles) {
	const list = roles instanceof Set ? roles : new Set(roles || []);
	let rank = 0;
	for (const role of list) {
		const def = ROLE_DEFINITIONS[role];
		if (def && def.rank > rank) rank = def.rank;
	}
	return rank;
}

/**
 * Akt��rǬn hedef Ǭzerinde i�Ylem yapma yetkisi var m��? Yaln��zca daha yǬksek
 * r��n��daki akt��rler daha d����k r��n��l�� hedeflere dokunabilir; e�Yit r��n�� (��rne�Yin
 * bir y��neticinin ba�Yka bir y��neticiyi yasaklamas��) engellenir.
 */
export async function outranksTarget(env, actorRoles, targetId) {
	if (!targetId || targetId === null) return false;
	if (isAdmin(targetId)) return false;
	const actorRank = highestRank(actorRoles);
	if (actorRank <= 0) return false;
	const targetRoles = await loadRoles(env, targetId);
	return actorRank > highestRank(targetRoles);
}

export function roleLabels(roles) {
	const list = roles instanceof Set ? roles : new Set(roles);
	return [...list].map((role) => ROLE_DEFINITIONS[role]?.label || role).filter(Boolean);
}

/* --------------------------- şifre yardımcıları --------------------------- */

function toBase64(bytes) {
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary);
}

function fromBase64(value) {
	const binary = atob(value);
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
	return out;
}

export function bytesToHex(bytes) {
	return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex) {
	const out = new Uint8Array(hex.length / 2);
	for (let i = 0; i < out.length; i += 1) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
	return out;
}

/** Sabit zamanlı karşılaştırma (zamanlama sızıntısını engeller). */
export function timingSafeEqual(a, b) {
	const left = typeof a === 'string' ? encoder.encode(a) : a;
	const right = typeof b === 'string' ? encoder.encode(b) : b;
	if (left.length !== right.length) return false;
	let diff = 0;
	for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
	return diff === 0;
}

/**
 * PBKDF2-SHA256 ile şifre özeti. Cloudflare Workers WebCrypto en fazla
 * 100.000 PBKDF2 iterasyonunu desteklediği için bu değer kullanılır; her
 * hesap için 128 bit rastgele tuz üretilir. Biçim:
 * `pbkdf2_sha256$<iterasyon>$<tuz b64>$<özet b64>`.
 */
export async function hashPassword(password) {
	const salt = crypto.getRandomValues(new Uint8Array(16));
	const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
		'deriveBits',
	]);
	const bits = await crypto.subtle.deriveBits(
		{ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS },
		key,
		256,
	);
	return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(new Uint8Array(bits))}`;
}

export async function verifyPassword(password, stored) {
	if (typeof stored !== 'string') return false;
	const parts = stored.split('$');
	if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
	const iterations = Number(parts[1]);
	if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 600000) return false;
	let salt;
	let expected;
	try {
		salt = fromBase64(parts[2]);
		expected = fromBase64(parts[3]);
	} catch {
		return false;
	}
	const key = await crypto.subtle.importKey('raw', encoder.encode(String(password)), 'PBKDF2', false, [
		'deriveBits',
	]);
	const bits = new Uint8Array(
		await crypto.subtle.deriveBits(
			{ name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
			key,
			expected.length * 8,
		),
	);
	return timingSafeEqual(bits, expected);
}

/* --------------------------- doğrulama kuralları --------------------------- */

export function normalizeUsername(value) {
	return String(value ?? '').trim().toLowerCase();
}

export function validateUsername(value) {
	const raw = String(value ?? '').trim();
	if (!USERNAME_RE.test(raw)) {
		return 'Kullanıcı adı 3-20 karakter olmalı; yalnızca harf, rakam, nokta ve alt çizgi içerebilir.';
	}
	return null;
}

export function validatePassword(value) {
	const password = String(value ?? '');
	if (password.length < MIN_PASSWORD) return `Şifre en az ${MIN_PASSWORD} karakter olmalı.`;
	if (password.length > MAX_PASSWORD) return 'Şifre çok uzun.';
	if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
		return 'Şifre en az bir harf ve bir rakam içermeli.';
	}
	return null;
}

export function isLocalUserId(id) {
	return typeof id === 'string' && id.startsWith(LOCAL_PREFIX);
}

/* ------------------------------ hız sınırlama ------------------------------ */

/**
 * Basit, D1 tabanlı sabit pencere hız sınırı. İzin verilirse `{ ok: true }`,
 * aşılırsa `{ ok: false, retryAfter }` döner.
 */
export async function rateLimit(env, key, limit, windowSeconds) {
	if (!env?.DB) return { ok: true };
	const now = Math.floor(Date.now() / 1000);
	const reset = now + windowSeconds;
	try {
		await env.DB.prepare(
			`INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
			 ON CONFLICT(key) DO UPDATE SET
			   count = CASE WHEN rate_limits.reset_at <= ? THEN 1 ELSE rate_limits.count + 1 END,
			   reset_at = CASE WHEN rate_limits.reset_at <= ? THEN ? ELSE rate_limits.reset_at END`,
		)
			.bind(key, reset, now, now, reset)
			.run();
		const row = await env.DB.prepare('SELECT count, reset_at FROM rate_limits WHERE key = ?')
			.bind(key)
			.first();
		if (row && row.count > limit) {
			return { ok: false, retryAfter: Math.max(1, row.reset_at - now) };
		}
		return { ok: true };
	} catch {
		// Ölçüm tablosu yoksa isteği engellemek yerine devam et (DB hatası ayrıca görülür).
		return { ok: true };
	}
}

export async function rateLimited(env, key, limit, windowSeconds) {
	const result = await rateLimit(env, key, limit, windowSeconds);
	if (result.ok) return null;
	return json(
		{ error: `Çok fazla deneme yaptın. Lütfen ${result.retryAfter} saniye sonra tekrar dene.` },
		429,
		{ 'retry-after': String(result.retryAfter) },
	);
}

/** İstemci IP'sini güvenli biçimde özetler (ham IP saklanmaz). */
export async function clientFingerprint(request) {
	const ip =
		request.headers.get('cf-connecting-ip') ||
		request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
		'unknown';
	return (await sha256Hex(`rl:${ip}`)).slice(0, 24);
}

/** Aynı kökene ait JSON isteği mi? CSRF için ek savunma katmanı. */
export function sameOrigin(request) {
	const originHeader = request.headers.get('Origin');
	if (!originHeader) {
		// Tarayıcı dışı istemciler (launcher) Origin göndermez; ancak modern
		// tarayıcılar çapraz siteli isteklerde Sec-Fetch-Site: cross-site yollar.
		const fetchSite = String(request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
		return fetchSite !== 'cross-site' && fetchSite !== 'same-site';
	}
	try {
		return new URL(originHeader).origin === new URL(request.url).origin;
	} catch {
		return false;
	}
}

/* --------------------------------- TOTP --------------------------------- */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes) {
	let bits = 0;
	let value = 0;
	let out = '';
	for (const byte of bytes) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
			bits -= 5;
		}
	}
	if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
	return out;
}

export function base32Decode(value) {
	const clean = String(value || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
	let bits = 0;
	let acc = 0;
	const out = [];
	for (const char of clean) {
		const index = BASE32_ALPHABET.indexOf(char);
		if (index === -1) continue;
		acc = (acc << 5) | index;
		bits += 5;
		if (bits >= 8) {
			out.push((acc >>> (bits - 8)) & 255);
			bits -= 8;
		}
	}
	return new Uint8Array(out);
}

export function generateTotpSecret() {
	return base32Encode(crypto.getRandomValues(new Uint8Array(20)));
}

/** RFC 6238 uyumlu 6 haneli TOTP kodu (30 saniyelik adım). */
export async function totpCode(secretBase32, counter) {
	const key = await crypto.subtle.importKey(
		'raw',
		base32Decode(secretBase32),
		{ name: 'HMAC', hash: 'SHA-1' },
		false,
		['sign'],
	);
	const buffer = new ArrayBuffer(8);
	const view = new DataView(buffer);
	view.setUint32(0, Math.floor(counter / 0x100000000));
	view.setUint32(4, counter >>> 0);
	const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, buffer));
	const offset = mac[mac.length - 1] & 0x0f;
	const binary =
		((mac[offset] & 0x7f) << 24) |
		((mac[offset + 1] & 0xff) << 16) |
		((mac[offset + 2] & 0xff) << 8) |
		(mac[offset + 3] & 0xff);
	return String(binary % 1000000).padStart(6, '0');
}

/** ±1 adım (30 sn) toleransla TOTP doğrular. */
export async function verifyTotp(secretBase32, code) {
	const clean = String(code ?? '').replace(/\s+/g, '');
	if (!/^\d{6}$/.test(clean)) return false;
	const step = Math.floor(Date.now() / 30000);
	for (const delta of [-1, 0, 1]) {
		const expected = await totpCode(secretBase32, step + delta);
		if (timingSafeEqual(clean, expected)) return true;
	}
	return false;
}

export function totpUri(secret, accountName, issuer = 'Blockium') {
	const label = encodeURIComponent(`${issuer}:${accountName}`);
	return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

/* ------------------------------ Ed25519 imza ------------------------------ */

export function base64ToBytes(value) {
	const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
	return out;
}

function bytesToBase64Url(bytes) {
	let binary = '';
	for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function updatePublicKey(env) {
	const value = env?.UPDATE_PUBLIC_KEY;
	return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function signingKeyConfigured(env) {
	const value = typeof env?.UPDATE_SIGNING_KEY === 'string' ? env.UPDATE_SIGNING_KEY.trim() : '';
	if (!value) return false;
	if (/^[0-9a-fA-F]{64}$/.test(value)) return true;
	try {
		// importSigningKey base64 anahtarları en az 32 bayt bekler (fazlası kırpılır).
		return base64ToBytes(value).length >= 32;
	} catch {
		return false;
	}
}

const PKCS8_PREFIX = hexToBytes('302e020100300506032b657004220420');

async function importSigningKey(rawKey) {
	const trimmed = rawKey.trim();
	let seed;
	if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
		seed = hexToBytes(trimmed);
	} else {
		try {
			seed = base64ToBytes(trimmed);
		} catch {
			throw new Error('UPDATE_SIGNING_KEY geçersiz (base64 ya da 64 haneli hex olmalı).');
		}
	}
	if (seed.length > 32) seed = seed.slice(0, 32);
	if (seed.length !== 32) throw new Error('UPDATE_SIGNING_KEY 32 bayt olmalı.');
	const pkcs8 = new Uint8Array(PKCS8_PREFIX.length + seed.length);
	pkcs8.set(PKCS8_PREFIX, 0);
	pkcs8.set(seed, PKCS8_PREFIX.length);
	for (const algorithm of [{ name: 'Ed25519' }, { name: 'NODE-ED25519', namedCurve: 'NODE-ED25519' }]) {
		try {
			return await crypto.subtle.importKey('pkcs8', pkcs8, algorithm, false, ['sign']);
		} catch {
			// Sıradaki algoritma adını dene.
		}
	}
	throw new Error('Ed25519 imza anahtarı bu ortamda içe aktarılamadı.');
}

/** Manifest metnini Ed25519 ile imzalar ve base64url imzayı döner. */
export async function signManifest(env, payload) {
	const key = await importSigningKey(env.UPDATE_SIGNING_KEY);
	let signature;
	try {
		signature = await crypto.subtle.sign({ name: 'Ed25519' }, key, encoder.encode(payload));
	} catch {
		signature = await crypto.subtle.sign({ name: 'NODE-ED25519' }, key, encoder.encode(payload));
	}
	return bytesToBase64Url(signature);
}

/* ------------------------------ yönetici kapısı ------------------------------ */

/**
 * Sunucu tarafı admin koruması: oturum + rol (ADMIN_IDS veya admin_roles
 * tablosundaki `admin` rolü). Rol değişikliği yalnızca veritabanından okunur;
 * istemciden gelen hiçbir alan yetkiyi yükseltemez.
 */
export async function loadRoles(env, userId) {
	const roles = new Set();
	if (isAdmin(userId)) roles.add('owner');
	if (!env?.DB || !userId) return roles;
	try {
		const { results } = await env.DB.prepare(
			'SELECT role FROM admin_roles WHERE user_id = ? AND active = 1',
		)
			.bind(userId)
			.all();
		for (const row of results || []) {
			const role = String(row.role || '').toLowerCase();
			// `owner` yalnızca ADMIN_IDS üzerinden gelir; veritabanı satırı owner açamaz.
			if (ASSIGNABLE_ROLES.includes(role)) roles.add(role);
		}
	} catch {
		// admin_roles tablosu henüz yoksa yalnızca yerleşik yöneticiler geçerli.
	}
	return roles;
}

/**
 * Personel kapısı: oturum + en az bir tanımlı personel rolü. `options.permission`
 * verilirse ilgili izin de aranır; `options.stepUp` kritik işlem onayı ister.
 */
export async function requireAdmin(request, env, options = {}) {
	if (!sameOrigin(request)) {
		return { error: json({ error: 'İstek kaynağı doğrulanamadı.' }, 403) };
	}
	const user = await currentUser(request, env);
	if (!user) return { error: json({ error: 'Giriş yapmalısın.' }, 401) };
	if (user.banned) return { error: json({ error: 'Bu hesap yasaklandı.' }, 403) };
	const roles = await loadRoles(env, user.discord_id);
	if (!isStaff(roles)) {
		return { error: json({ error: 'Yetkin yok.' }, 403) };
	}
	if (options.permission && !hasPermission(roles, options.permission)) {
		return { error: json({ error: 'Bu işlem için rolünün yetkisi yok.', code: 'forbidden_permission' }, 403) };
	}
	if (options.stepUp) {
		const ok = await hasStepUp(request, env, user.discord_id);
		if (!ok) {
			return {
				error: json(
					{
						error: 'Bu kritik işlem için yeniden kimlik doğrulaması gerekiyor.',
						code: 'step_up_required',
					},
					403,
				),
			};
		}
	}
	return { user, roles, permissions: permissionsForRoles(roles) };
}

export async function hasStepUp(request, env, userId) {
	const token = request.headers.get('X-Admin-Stepup') || readCookieValue(request, 'blockium_stepup');
	if (!token) return false;
	const hash = await sha256Hex(token);
	const now = Math.floor(Date.now() / 1000);
	const row = await env.DB.prepare(
		'SELECT user_id FROM admin_stepups WHERE token_hash = ? AND expires_at > ?',
	)
		.bind(hash, now)
		.first();
	return Boolean(row && row.user_id === userId);
}

function readCookieValue(request, name) {
	const header = request.headers.get('Cookie') || '';
	for (const part of header.split(';')) {
		const trimmed = part.trim();
		const index = trimmed.indexOf('=');
		if (index !== -1 && trimmed.slice(0, index) === name) return trimmed.slice(index + 1);
	}
	return null;
}
