/**
 * Analitik olay kaydı yardımcıları.
 *
 * Bütün kayıtlar "best-effort" çalışır: analitik tablosu yoksa, D1 hatası
 * olursa ya da istek iptal edilirse asıl yanıt etkilenmez. Hiçbir yerde ham
 * IP, çerez veya kullanıcı ajanı saklanmaz; ziyaretçi yalnızca günlük dönen
 * geri döndürülemez bir SHA-256 özetiyle sayılır.
 */

import { sha256Hex } from './index.js';

function unixNow() {
	return Math.floor(Date.now() / 1000);
}

/** İsteği yanıtı bekletmeden arka planda çalıştırır. */
export function runInBackground(context, work) {
	const task = Promise.resolve()
		.then(work)
		.catch(() => {});
	if (context && typeof context.waitUntil === 'function') {
		try {
			context.waitUntil(task);
			return;
		} catch {
			// waitUntil kullanılamıyorsa görevi yine de başlat.
		}
	}
	void task;
}

function clientIp(request) {
	return (
		request.headers.get('cf-connecting-ip') ||
		request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
		'unknown'
	);
}

/**
 * Günlük dönen ziyaretçi özeti. Tuz her gün değiştiği için aynı tarayıcı
 * ertesi gün farklı bir özet alır; günler arası takip yapılamaz.
 */
export async function visitorHash(request, env) {
	const day = new Date().toISOString().slice(0, 10);
	const salt = typeof env?.ANALYTICS_SALT === 'string' && env.ANALYTICS_SALT ? env.ANALYTICS_SALT : 'blockium-visitor';
	const ua = request.headers.get('user-agent') || '';
	return (await sha256Hex(`${salt}:${day}:${clientIp(request)}:${ua}`)).slice(0, 40);
}

/** Kaba cihaz ve tarayıcı sınıflandırması (istemciden gelen değere güvenilmez). */
export function classifyClient(userAgent) {
	const ua = String(userAgent || '').toLowerCase();
	let device = 'desktop';
	if (/ipad|tablet|playbook|silk|android(?!.*mobile)/.test(ua)) device = 'tablet';
	else if (/mobi|iphone|ipod|android/.test(ua)) device = 'mobile';

	let browser = 'other';
	if (/edg\/|edga\/|edgios\//.test(ua)) browser = 'edge';
	else if (/opr\/|opera/.test(ua)) browser = 'opera';
	else if (/firefox\/|fxios\//.test(ua)) browser = 'firefox';
	else if (/chrome\/|crios\//.test(ua)) browser = 'chrome';
	else if (/safari\//.test(ua)) browser = 'safari';
	else if (/curl\/|wget|node|undici|python|go-http/.test(ua)) browser = 'bot';

	return { device, browser };
}

/** Sayfa yolu: sorgu ve parça atılmış, baştaki eğik çizgili kısa yol. */
export function normalizePath(value) {
	let path = String(value ?? '').trim().slice(0, 300);
	if (!path.startsWith('/')) return null;
	path = path.split(/[?#]/)[0] || '/';
	if (!path.startsWith('/')) path = `/${path}`;
	if (path.length > 160) path = path.slice(0, 160);
	return path;
}

export async function trackPageView(env, request, { path, referrer = null } = {}) {
	if (!env?.DB) return;
	const clean = normalizePath(path);
	if (!clean) return;
	const { device, browser } = classifyClient(request.headers.get('user-agent'));
	const hash = await visitorHash(request, env);
	const now = unixNow();
	let ref = null;
	if (typeof referrer === 'string' && referrer.trim()) {
		try {
			ref = new URL(referrer).hostname.slice(0, 100) || null;
		} catch {
			ref = null;
		}
	}
	// Aynı ziyaretçi aynı sayfayı 30 dakika içinde tekrar açtıysa yeni satır açılmaz.
	await env.DB.prepare(
		`INSERT INTO page_views (path, visitor_hash, device, browser, referrer, created_at)
		 SELECT ?, ?, ?, ?, ?, ?
		 WHERE NOT EXISTS (
		   SELECT 1 FROM page_views WHERE visitor_hash = ? AND path = ? AND created_at > ?
		 )`,
	)
		.bind(clean, hash, device, browser, ref, now, hash, clean, now - 1800)
		.run();
}

export async function trackDownload(env, { kind, releaseId = null, version = null } = {}) {
	if (!env?.DB) return;
	if (kind !== 'site' && kind !== 'launcher') return;
	await env.DB.prepare(
		'INSERT INTO download_events (kind, release_id, version, created_at) VALUES (?, ?, ?, ?)',
	)
		.bind(kind, Number.isInteger(releaseId) ? releaseId : null, version ? String(version).slice(0, 40) : null, unixNow())
		.run();
}

export async function trackUpdateCheck(env, { current = null, result = 'none', version = null } = {}) {
	if (!env?.DB) return;
	const safeResult = ['update', 'uptodate', 'none'].includes(result) ? result : 'none';
	await env.DB.prepare(
		'INSERT INTO update_checks (current_version, result, version, created_at) VALUES (?, ?, ?, ?)',
	)
		.bind(
			current ? String(current).slice(0, 80) : null,
			safeResult,
			version ? String(version).slice(0, 40) : null,
			unixNow(),
		)
		.run();
}

export async function trackAuthEvent(env, { userId = null, kind, provider = null } = {}) {
	if (!env?.DB) return;
	if (kind !== 'login' && kind !== 'register') return;
	await env.DB.prepare(
		'INSERT INTO auth_events (user_id, kind, provider, created_at) VALUES (?, ?, ?, ?)',
	)
		.bind(userId ? String(userId).slice(0, 80) : null, kind, provider ? String(provider).slice(0, 20) : null, unixNow())
		.run();
}
