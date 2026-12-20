import { currentUser, json } from '../../_lib/index.js';
import {
	DISCORD_INVITE,
	guildStatus,
	isPlayAllowed,
	membershipMessage,
	refreshGuildStatus,
} from '../../_lib/discord.js';

/**
 * Oyun açma kapısının sunucu tarafı.
 *
 * `GET` önbellekli durumu döner (30 sn), `POST` Discord'dan taze okur. Launcher
 * oynatmadan önce buraya sorar; cevap `allowed: true` değilse oyun açılmaz.
 */
function bannedResponse() {
	return json(
		{
			error: 'banned',
			code: 'banned',
			allowed: false,
			member: false,
			role: false,
			message: 'Bu hesap yasaklandı.',
			invite: DISCORD_INVITE,
		},
		403,
	);
}

export async function onRequestGet({ request, env }) {
	const user = await currentUser(request, env);
	if (!user) return json({ error: 'unauthorized', code: 'sign_in_required' }, 401);
	if (user.banned) return bannedResponse();

	return describe(env, user.discord_id, await guildStatus(env, user.discord_id));
}

export async function onRequestPost({ request, env }) {
	const user = await currentUser(request, env);
	if (!user) return json({ error: 'unauthorized', code: 'sign_in_required' }, 401);
	if (user.banned) return bannedResponse();

	return describe(env, user.discord_id, await refreshGuildStatus(env, user.discord_id));
}

function describe(env, discordId, status) {
	const message = membershipMessage(status);
	return json({
		discordId,
		allowed: isPlayAllowed(status),
		member: Boolean(status.member),
		// Rol bilgi amaçlı; oyun kapısı yalnızca sunucu üyeliğine bakar.
		role: Boolean(status.role),
		pending: Boolean(status.pending),
		reason: message.code,
		message: message.message,
		invite: DISCORD_INVITE,
		server: env.DISCORD_GUILD_ID ?? '1577952961219399690',
	});
}
