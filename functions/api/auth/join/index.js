/**
 * Eski "sunucuya katıl" adımı. Oyun artık Discord sunucu üyeliğine bağlı
 * olmadığı için bu yol yalnızca hesap sayfasına yönlendirir; eski bağlantılar
 * ve açık kalmış sekmeler kırılmaz.
 */
export async function onRequestGet({ request }) {
	const origin = new URL(request.url).origin;
	return new Response(null, {
		status: 302,
		headers: { Location: `${origin}/hesap/`, 'cache-control': 'no-store' },
	});
}

export async function onRequestPost() {
	return new Response(null, { status: 405 });
}
