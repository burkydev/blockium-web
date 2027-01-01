import { currentUser, json, loadVipMembership } from '../../_lib/index.js';
import { clientFingerprint, rateLimited, sameOrigin } from '../../_lib/auth.js';

/**
 * Launcher'ın yayınladığı oyuncu görünümü (skin / pelerin / kanat).
 *
 * Gelen dokular `data:image/png;base64,...` biçimindedir; yalnızca gerçek PNG
 * baytları ve makul boyutlar kabul edilir. Metin alanları temizlenip
 * kısaltılır; istemciden gelen hiçbir alan başka bir kullanıcının kaydına
 * yazılamaz (kayıt her zaman oturumdaki kullanıcıya aittir).
 */

const MAX_SKIN_BYTES = 256 * 1024;
const MAX_TEXTURE_BYTES = 512 * 1024;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function decodePngDataUrl(value, maxBytes) {
	if (typeof value !== 'string') return null;
	const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value.trim());
	if (!match) return null;
	const base64 = match[1];
	if (base64.length > Math.ceil((maxBytes * 4) / 3) + 8) return null;
	let binary;
	try {
		binary = atob(base64);
	} catch {
		return null;
	}
	if (binary.length < PNG_SIGNATURE.length || binary.length > maxBytes) return null;
	for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
		if (binary.charCodeAt(i) !== PNG_SIGNATURE[i]) return null;
	}
	return `data:image/png;base64,${base64}`;
}

function cleanText(value, maxLength) {
	if (typeof value !== 'string') return null;
	// Kontrol karakterlerini ve yön değiştirme karakterlerini at.
	const cleaned = value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim();
	if (!cleaned) return null;
	return cleaned.slice(0, maxLength);
}

function cleanId(value) {
	if (typeof value !== 'string') return null;
	const id = value.trim();
	if (!/^[A-Za-z0-9._:-]{1,64}$/.test(id)) return null;
	return id;
}

function cleanCape(value) {
	if (!value || typeof value !== 'object') return null;
	const kind = ['site', 'local', 'vip'].includes(value.kind) ? value.kind : null;
	const id = cleanId(value.id);
	if (!kind || !id) return null;
	const cape = {
		kind,
		id,
		name: cleanText(value.name, 80) || '',
	};
	if (value.texture !== undefined && value.texture !== null) {
		const texture = decodePngDataUrl(value.texture, MAX_TEXTURE_BYTES);
		if (!texture) return null;
		cape.texture = texture;
	}
	return cape;
}

function cleanWings(value) {
	if (!value || typeof value !== 'object') return null;
	const id = cleanId(value.id);
	if (!id) return null;
	const wings = {
		id,
		name: cleanText(value.name, 80) || '',
	};
	if (value.texture !== undefined && value.texture !== null) {
		const texture = decodePngDataUrl(value.texture, MAX_TEXTURE_BYTES);
		if (!texture) return null;
		wings.texture = texture;
	}
	return wings;
}

export async function onRequestPost({ request, env }) {
	if (!sameOrigin(request)) return json({ error: 'İstek kaynağı doğrulanamadı.' }, 403);
	const user = await currentUser(request, env);
	if (!user) return json({ error: 'Giriş yapmalısın.' }, 401);
	if (user.banned) return json({ error: 'Bu hesap yasaklandı.' }, 403);

	const limit = await rateLimited(
		env,
		`cosmetics:${user.discord_id}:${await clientFingerprint(request)}`,
		60,
		600,
	);
	if (limit) return limit;

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		return json({ error: 'Geçersiz istek.' }, 400);
	}

	let player = null;
	if (body.player !== undefined && body.player !== null && body.player !== '') {
		const raw = String(body.player).trim();
		if (!/^[A-Za-z0-9_]{3,16}$/.test(raw)) {
			return json({ error: 'Oyuncu adı 3-16 karakter olmalı (harf, rakam, alt çizgi).' }, 400);
		}
		player = raw;
	}

	let skin = null;
	if (body.skin !== undefined && body.skin !== null && body.skin !== '') {
		skin = decodePngDataUrl(body.skin, MAX_SKIN_BYTES);
		if (!skin) return json({ error: 'Skin dokusu geçerli bir PNG değil.' }, 400);
	}

	let cape = null;
	if (body.cape !== undefined && body.cape !== null) {
		cape = cleanCape(body.cape);
		if (!cape) return json({ error: 'Pelerin verisi geçersiz.' }, 400);
		if (cape.kind === 'vip') {
			const vip = await loadVipMembership(env, user.discord_id);
			if (!vip.vip) return json({ error: 'VIP pelerinleri yalnızca VIP üyeler içindir.' }, 403);
		}
	}

	let wings = null;
	if (body.wings !== undefined && body.wings !== null) {
		wings = cleanWings(body.wings);
		if (!wings) return json({ error: 'Kanat verisi geçersiz.' }, 400);
	}

	const slim = body.slim ? 1 : 0;
	const wingsOpen = body.wingsOpen ? 1 : 0;
	let wingSpeed = Number(body.wingSpeed);
	if (!Number.isFinite(wingSpeed)) wingSpeed = 1;
	wingSpeed = Math.max(0.25, Math.min(3, wingSpeed));

	const now = Math.floor(Date.now() / 1000);
	await env.DB.prepare(
		`INSERT INTO cosmetics_profiles
		   (user_id, player, skin, slim, cape_json, wings_json, wings_open, wing_speed, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(user_id) DO UPDATE SET
		   player = excluded.player,
		   skin = excluded.skin,
		   slim = excluded.slim,
		   cape_json = excluded.cape_json,
		   wings_json = excluded.wings_json,
		   wings_open = excluded.wings_open,
		   wing_speed = excluded.wing_speed,
		   updated_at = excluded.updated_at`,
	)
		.bind(
			user.discord_id,
			player,
			skin,
			slim,
			cape ? JSON.stringify(cape) : null,
			wings ? JSON.stringify(wings) : null,
			wingsOpen,
			wingSpeed,
			now,
		)
		.run();

	return json({ ok: true, updatedAt: now });
}
