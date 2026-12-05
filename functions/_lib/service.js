/**
 * Discord botu için servis kimlik doğrulaması.
 *
 * Bot her istekte `Authorization: Bearer <BLOCKIUM_API_TOKEN>` gönderir.
 * Beklenen anahtar yalnızca ortam değişkeninde tutulur; D1'de kopyası yoktur.
 * Karşılaştırma SHA-256 özetleri üzerinden sabit sürede yapılır.
 */
import { sha256Hex, json } from './index.js';

export async function requireServiceToken(request, env) {
	const header = request.headers.get('Authorization') || '';
	const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
	if (!match) return { error: json({ error: 'unauthorized', code: 'token_missing' }, 401) };

	const expected = env.BLOCKIUM_API_TOKEN;
	if (!expected) {
		return { error: json({ error: 'Sunucu yapılandırılmadı.', code: 'server_misconfigured' }, 503) };
	}

	// Zamanlama saldırılarına karşı sabit süreli karşılaştırma. Anahtar
	// veritabanına yazılmaz; yalnızca ortam değişkeninde yaşar.
	const provided = await sha256Hex(match[1]);
	const stored = await sha256Hex(expected);
	if (!constantTimeEqual(provided, stored)) {
		return { error: json({ error: 'Yetkisiz servis anahtarı.', code: 'unauthorized' }, 401) };
	}

	return { ok: true };
}

function constantTimeEqual(a, b) {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}

/** Bot isteklerinde kullanılan ortak hata yanıtı. */
export function apiError(message, status = 400, code = 'bad_request') {
	return json({ error: message, code }, status);
}

export function nowSeconds() {
	return Math.floor(Date.now() / 1000);
}

export function parseJson(value, fallback = null) {
	if (!value) return fallback;
	try {
		return JSON.parse(value);
	} catch {
		return fallback;
	}
}

/** VIP satırını API şekline çevirir. */
export function publicVip(row) {
	if (!row) return null;
	const expired = row.lifetime ? false : row.expires_at !== null && row.expires_at <= nowSeconds();
	return {
		userId: row.discord_id,
		active: Boolean(row.active) && !expired,
		tier: row.tier,
		lifetime: Boolean(row.lifetime),
		startedAt: row.started_at,
		// API milisaniye döndürür; bot tarafı böyle bekliyor.
		expiresAt: row.expires_at ? row.expires_at * 1000 : null,
		grantedBy: row.granted_by,
		reason: row.reason,
	};
}
