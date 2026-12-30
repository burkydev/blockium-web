import {
	currentUser,
	json,
	loadUserTags,
	loadVipMembership,
	publicUser,
} from '../../_lib/index.js';
import {
	DISCORD_INVITE,
	guildStatus,
	isPlayAllowed,
	membershipMessage,
} from '../../_lib/discord.js';

/**
 * Identity of whoever is calling. The launcher sends a bearer token, the site
 * sends its session cookie; `currentUser` accepts both.
 *
 * Membership is reported alongside for information only; playing does not
 * require joining the Discord server. Avatar URLs are made absolute so the
 * launcher webview can load a custom uploaded photo.
 */
export async function onRequestGet({ request, env }) {
	const user = await currentUser(request, env);
	if (!user) return json({ user: null });

	const [tags, vip, membership] = await Promise.all([
		loadUserTags(env, user.discord_id),
		loadVipMembership(env, user.discord_id),
		guildStatus(env, user.discord_id),
	]);
	user.tags = tags;
	const message = membershipMessage(membership);

	return json({
		user: { ...publicUser(user, new URL(request.url).origin), ...vip },
		membership: {
			allowed: isPlayAllowed(membership),
			member: Boolean(membership.member),
			role: Boolean(membership.role),
			reason: message.code,
			message: message.message,
			invite: DISCORD_INVITE,
		},
	});
}
