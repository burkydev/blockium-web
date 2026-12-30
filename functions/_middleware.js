import { currentUser } from './_lib/index.js';
import { isStaff, loadRoles } from './_lib/auth.js';
import { readMaintenance } from './_lib/admin-community.js';

/**
 * API (Functions) yanıtlarına temel güvenlik başlıklarını ekler.
 * Statik dosyalar için aynı başlıklar `public/_headers` içinde tanımlıdır;
 * burada amaçlanan, Functions tarafından üretilen yanıtların da aynı
 * korumalara sahip olmasıdır.
 */
const SECURITY_HEADERS = {
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'strict-origin-when-cross-origin',
	'permissions-policy': 'geolocation=(), microphone=(), camera=(), payment=(), usb=()',
	'strict-transport-security': 'max-age=31536000; includeSubDomains',
	'x-frame-options': 'DENY',
	'cross-origin-opener-policy': 'same-origin',
};

const MAINTENANCE_CSP =
	"default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

function escapeHtml(value) {
	return String(value ?? '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

/** Bakımda dahi erişilebilen yollar (varlıklar, kimlik doğrulama, panel). */
function isMaintenanceExempt(pathname) {
	if (pathname.startsWith('/assets/')) return true;
	if (pathname.startsWith('/api/auth/')) return true;
	if (pathname === '/api/me') return true;
	if (pathname === '/api/admin' || pathname.startsWith('/api/admin/')) return true;
	if (pathname === '/admin' || pathname.startsWith('/admin/')) return true;
	return false;
}

async function isStaffRequest(request, env) {
	try {
		const user = await currentUser(request, env);
		if (!user || user.banned) return false;
		const roles = await loadRoles(env, user.discord_id);
		return isStaff(roles);
	} catch {
		return false;
	}
}

function maintenanceHtml(message) {
	const text = escapeHtml(message || 'Blockium kısa bir bakımda. Lütfen birazdan tekrar dene.');
	return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex, nofollow" />
<title>Bakım sürüyor | Blockium</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1120;color:#f5efe3;font-family:Georgia,'Times New Roman',serif;padding:24px}
main{max-width:540px;width:100%;text-align:center;background:#111c33;border:1px solid #c5a46d55;border-radius:18px;padding:36px 28px;box-shadow:0 24px 60px #0008}
img{width:64px;height:64px;object-fit:contain;margin-bottom:14px}
h1{margin:0 0 10px;font-size:1.75rem;color:#e6c88f}
p{margin:0 0 22px;line-height:1.65;color:#cbd5e1;font-family:system-ui,sans-serif;white-space:pre-line}
a{display:inline-block;padding:11px 20px;border-radius:999px;background:#c5a46d;color:#111827;text-decoration:none;font-family:system-ui,sans-serif;font-weight:700}
small{display:block;margin-top:18px;color:#94a3b8;font-family:system-ui,sans-serif}
</style>
</head>
<body>
<main>
<img src="/assets/img/logo.png" alt="" width="64" height="64" />
<h1>Bakım sürüyor</h1>
<p>${text}</p>
<a href="/hesap/?giris=1">Yönetici girişi</a>
<small>Blockium · Kısa süre içinde yeniden buradayız.</small>
</main>
</body>
</html>`;
}

export async function onRequest(context) {
	const url = new URL(context.request.url);
	// Kanonik alan adı: www -> kök alan adı (Discord OAuth redirect_uri eşleşmesi için).
	if (url.hostname === 'www.blockium.com.tr') {
		const target = new URL(url.pathname + url.search, 'https://blockium.com.tr');
		const headers = new Headers({ Location: target.toString() });
		for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
		return new Response(null, { status: 301, headers });
	}

	// Bakım modu: D1'deki system_state anahtarı yalnızca yayındayken okunur.
	const maintenance = await readMaintenance(context.env).catch(() => ({ enabled: false }));
	if (
		maintenance.enabled &&
		context.request.method !== 'OPTIONS' &&
		!isMaintenanceExempt(url.pathname) &&
		!(await isStaffRequest(context.request, context.env))
	) {
		const headers = new Headers();
		for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
		headers.set('cache-control', 'no-store');
		headers.set('retry-after', '300');
		headers.set('x-robots-tag', 'noindex, nofollow');
		if (url.pathname.startsWith('/api/')) {
			headers.set('content-security-policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
			return new Response(
				JSON.stringify({
					error: maintenance.message || 'Site şu anda bakımda. Lütfen birazdan tekrar dene.',
					code: 'maintenance',
				}),
				{ status: 503, headers: { ...Object.fromEntries(headers), 'content-type': 'application/json; charset=utf-8' } },
			);
		}
		headers.set('content-security-policy', MAINTENANCE_CSP);
		headers.set('content-type', 'text/html; charset=utf-8');
		return new Response(maintenanceHtml(maintenance.message), { status: 503, headers });
	}

	const response = await context.next();
	const headers = new Headers(response.headers);
	for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
		if (!headers.has(name)) headers.set(name, value);
	}
	if (!headers.has('content-security-policy')) {
		headers.set('content-security-policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
	}
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}
