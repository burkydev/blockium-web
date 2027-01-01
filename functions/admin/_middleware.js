import { currentUser } from '../_lib/index.js';
import { isStaff, loadRoles } from '../_lib/auth.js';

/**
 * Yönetim paneli sayfası için sunucu tarafı kapı.
 *
 * /admin ve /admin/* istekleri statik dosyaya ulaşmadan önce buradan geçer;
 * oturumu olmayan, yasaklı veya hiçbir personel rolü olmayan ziyaretçiler
 * hesap sayfasına yönlendirilir. Rol her istekte veritabanından okunur; API
 * tarafındaki requireAdmin + izin kontrolleri ayrıca durmaya devam eder.
 */
export async function onRequest(context) {
	const { request, env } = context;
	const user = await currentUser(request, env);

	let allowed = false;
	if (user && !user.banned) {
		const roles = await loadRoles(env, user.discord_id);
		allowed = isStaff(roles);
	}

	if (!allowed) {
		const target = new URL('/hesap/', new URL(request.url).origin);
		target.searchParams.set('giris', '1');
		return new Response(null, {
			status: 302,
			headers: {
				Location: target.toString(),
				'cache-control': 'no-store',
				'x-robots-tag': 'noindex, nofollow',
			},
		});
	}

	return context.next();
}
