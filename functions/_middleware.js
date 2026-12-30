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

export async function onRequest(context) {
	const url = new URL(context.request.url);
	// Kanonik alan adı: www -> kök alan adı (Discord OAuth redirect_uri eşleşmesi için).
	if (url.hostname === 'www.blockium.com.tr') {
		const target = new URL(url.pathname + url.search, 'https://blockium.com.tr');
		const headers = new Headers({ Location: target.toString() });
		for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
		return new Response(null, { status: 301, headers });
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
