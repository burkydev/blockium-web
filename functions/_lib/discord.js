/**
 * Discord sunucu üyeliği kontrolü.
 *
 * Launcher'da oynayabilmek için üyenin Blockium Discord sunucusunda olması
 * şarttır. Kontrol, sunucuda bulunan bir bot ile yapılır; bot yalnızca üyelik
 * sorgular (kullanıcı eklemez, rol vermez).
 */

/** Bot tokeni olmadan kontrol yapılamaz; bu durum ayrıca raporlanır. */
const CACHE_SECONDS = 30;

export const DISCORD_INVITE = 'https://discord.gg/pzB6xfGWMA';

function guildId(env) {
	return env.DISCORD_GUILD_ID ?? '1577952961219399690';
}

function memberRoleId(env) {
	return env.DISCORD_MEMBER_ROLE_ID ?? '1577961121493549087';
}

/**
 * Üyeyi sunucuda arar. Bot tokeni yoksa `configured: false` döner; bu durumda
 * kontrol yapılamaz ve çağıran taraf bunu ayrı ele almalıdır.
 */
export async function guildStatus(env, discordId) {
	const token = env.DISCORD_BOT_TOKEN;
	if (!token) {
		return { configured: false, member: false, role: false, reason: 'not_configured' };
	}

	if (env.DB) {
		const cached = await readCache(env, discordId);
		if (cached) return { ...cached, configured: true, cached: true };
	}

	const member = await fetchMember(env, token, discordId);
	if (member.error) return { ...member, configured: true };

	if (env.DB) await writeCache(env, discordId, member);

	return { ...member, configured: true, cached: false };
}

async function fetchMember(env, token, discordId) {
	const url = `https://discord.com/api/v10/guilds/${guildId(env)}/members/${discordId}`;
	const response = await fetch(url, {
		headers: { authorization: `Bot ${token}` },
	});

	if (response.status === 404) {
		return { member: false, role: false, reason: 'not_member' };
	}

	if (!response.ok) {
		const text = await response.text().catch(() => '');
		return {
			member: false,
			role: false,
			reason: 'discord_error',
			detail: `${response.status} ${text.slice(0, 120)}`,
		};
	}

	const data = await response.json();
	const roles = Array.isArray(data.roles) ? data.roles : [];
	const hasRole = roles.includes(memberRoleId(env));
	return {
		member: true,
		role: hasRole,
		pending: Boolean(data.pending),
		// Rol bilgi amaçlı taşınır; oyun kapısı yalnızca sunucu üyeliğine bakar.
		reason: 'ok',
	};
}

async function readCache(env, discordId) {
	const now = Math.floor(Date.now() / 1000);
	const row = await env.DB.prepare(
		'SELECT member, role, pending, reason, checked_at FROM discord_membership WHERE discord_id = ?',
	)
		.bind(discordId)
		.first()
		.catch(() => null);

	if (!row) return null;
	if (now - row.checked_at > CACHE_SECONDS) return null;

	return {
		member: Boolean(row.member),
		role: Boolean(row.role),
		pending: Boolean(row.pending),
		reason: row.reason,
	};
}

async function writeCache(env, discordId, status) {
	const now = Math.floor(Date.now() / 1000);
	await env.DB.prepare(
		`INSERT INTO discord_membership (discord_id, member, role, pending, reason, checked_at)
		 VALUES (?, ?, ?, ?, ?, ?)
		 ON CONFLICT(discord_id) DO UPDATE SET
		   member = excluded.member,
		   role = excluded.role,
		   pending = excluded.pending,
		   reason = excluded.reason,
		   checked_at = excluded.checked_at`,
	)
		.bind(discordId, status.member ? 1 : 0, status.role ? 1 : 0, status.pending ? 1 : 0, status.reason, now)
		.run()
		.catch(() => {});
}

/** Önbelleği atlayıp sunucudan taze durum okur. */
export async function refreshGuildStatus(env, discordId) {
	if (env.DB) {
		await env.DB.prepare('DELETE FROM discord_membership WHERE discord_id = ?')
			.bind(discordId)
			.run()
			.catch(() => {});
	}
	return guildStatus(env, discordId);
}

/**
 * Üyeliğin oyun açmaya yetip yetmediği.
 *
 * Sunucuda olmak yeterlidir. Rol ayrı bir bot tarafından verilir ve mevcut
 * üyelerin hepsinde bulunmadığı için oyun kapısında zorunlu tutulmaz; yoksa
 * gerçek üyeler de oyundan men edilirdi.
 */
export function isPlayAllowed(status) {
	return Boolean(status?.member);
}

/** Siteye ve launcher'a gösterilecek insan dili durum. */
export function membershipMessage(status) {
	if (!status?.configured) {
		return {
			code: 'not_configured',
			message: 'Sunucu üyeliği kontrolü yapılandırılmamış.',
		};
	}
	if (status.member) {
		return { code: 'ok', message: 'Discord sunucusunda üyesin.' };
	}
	return {
		code: 'not_member',
		message: 'Oynamak için Blockium Discord sunucusuna katılman gerekiyor.',
	};
}
