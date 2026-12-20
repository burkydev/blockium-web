import { currentUser, isAdmin } from '../_lib/index.js';

/**
 * Yönetim paneli sayfası için sunucu tarafı kapı.
 *
 * /admin ve /admin/* istekleri statik dosyaya ulaşmadan önce buradan geçer;
 * oturumu olmayan veya yönetici olmayan ziyaretçiler ana sayfaya yönlendirilir.
 * API tarafındaki requireAdmin kontrolü ayrıca durmaya devam eder.
 */
export async function onRequest(context) {
	const { request, env } = context;
	const user = await currentUser(request, env);

	if (!user || !isAdmin(user.discord_id)) {
		const target = new URL('/', new URL(request.url).origin);
		return new Response(null, {
			status: 302,
			headers: {
				Location: target.toString(),
				'cache-control': 'no-store',
			},
		});
	}

	const response = await context.next();
	const headers = new Headers(response.headers);
	headers.set('cache-control', 'no-store');
	headers.set('x-robots-tag', 'noindex, nofollow');
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}
