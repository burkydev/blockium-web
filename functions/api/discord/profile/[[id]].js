import { apiError, nowSeconds, publicVip, requireServiceToken } from '../../../_lib/service.js';
import { json, avatarUrl } from '../../../_lib/index.js';

/**
 * /api/discord/profile/:id — botun /profile ve /stats komutları için.
 * Yalnızca gerçekten var olan veriyi döndürür; sahte istatistik üretmez.
 */
export async function onRequestGet({ request, env, params }) {
	const auth = await requireServiceToken(request, env);
	if (auth.error) return auth.error;

	const discordId = String(params?.id || '');
	if (!/^\d{15,25}$/.test(discordId)) return apiError('Geçersiz Discord ID.');

	const now = nowSeconds();

	const [user, vip, link, launcherTokens, sessions] = await env.DB.batch([
		env.DB.prepare(
			'SELECT discord_id, username, global_name, avatar, created_at, last_login_at, banned FROM users WHERE discord_id = ?',
		).bind(discordId),
		env.DB.prepare('SELECT * FROM vip_memberships WHERE discord_id = ?').bind(discordId),
		env.DB.prepare('SELECT * FROM discord_links WHERE discord_id = ?').bind(discordId),
		env.DB.prepare(
			'SELECT COUNT(*) AS count FROM launcher_tokens WHERE discord_id = ? AND expires_at > ?',
		)
			.bind(discordId, now),
		env.DB.prepare('SELECT COUNT(*) AS count FROM sessions WHERE discord_id = ? AND expires_at > ?')
			.bind(discordId, now),
	]);

	const account = user.results?.[0] ?? null;
	const vipRow = vip.results?.[0] ?? null;
	const linkRow = link.results?.[0] ?? null;

	// Yalnızca API'de karşılığı olan alanlar. Uydurma yok.
	const stats = [];
	if (account) {
		stats.push({ key: 'Üyelik Tarihi', value: new Date(account.created_at * 1000).toISOString().slice(0, 10) });
		stats.push({ key: 'Son Giriş', value: new Date(account.last_login_at * 1000).toISOString().slice(0, 16).replace('T', ' ') });
		stats.push({ key: 'Aktif Launcher Oturumu', value: String(launcherTokens.results?.[0]?.count ?? 0) });
	}

	const statsMap = Object.fromEntries(stats.map((row) => [row.key, row.value]));

	return json({
		profile: {
			userId: discordId,
			username: account?.username ?? null,
			globalName: account?.global_name ?? null,
			avatar: account ? avatarUrl(account) : null,
			linked: Boolean(linkRow),
			blockiumId: linkRow?.blockium_id ?? null,
			createdAt: account ? account.created_at * 1000 : null,
			banned: Boolean(account?.banned),
			vip: vipRow && vipRow.active ? publicVip(vipRow) : null,
			stats: Object.keys(statsMap).length ? statsMap : null,
		},
	});
}
