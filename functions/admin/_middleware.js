import { currentUser } from '../_lib/index.js';
import { loadRoles } from '../_lib/auth.js';

/**
 * Yönetim paneli sayfası için sunucu tarafı kapı.
 *
 * /admin ve /admin/* istekleri statik dosyaya ulaşmadan önce buradan geçer;
 * oturumu olmayan, yasaklı veya yönetici rolü olmayan ziyaretçiler ana
 * sayfaya yönlendirilir. Rol her istekte veritabanından okunur; API
 * tarafındaki requireAdmin kontrolü ayrıca durmaya devam eder.
 */
export async function onRequest(context) {
	const { request, env } = context;
	const user = await currentUser(request, env);

	let allowed = false;
	if (user && !user.banned) {
		const roles = await loadRoles(env, user.discord_id);
		// API tarafındaki requireAdmin ile aynı kural: yalnızca owner/admin.
		allowed = roles.has('owner') || roles.has('admin');
	}

	if (!allowed) {
		const target = new URL('/hesap/', new URL(request.url).origin);
		target.searchParams.set('giris', '1');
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
