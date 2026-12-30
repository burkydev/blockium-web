/**
 * Herkese açık topluluk profili: /u/:username
 *
 * Derin bağlantılar (/u/MrMace95 gibi) için /u/index.html varlığını döndürür.
 * Sayfanın kendisi istemcide path'teki kullanıcı adını okuyup
 * /api/profile/:username çağrısını yapar. `_redirects` içindeki rewrite
 * kuralı statik /u/index.html ile çakışıp döngü uyarısı ürettiği için burada
 * Pages Functions ASSETS bağlantısı kullanılır.
 */
export async function onRequestGet({ request, env }) {
	const assetUrl = new URL('/u/index.html', request.url);
	const assetRequest = new Request(assetUrl.toString(), {
		method: 'GET',
		headers: request.headers,
	});
	return env.ASSETS.fetch(assetRequest);
}
