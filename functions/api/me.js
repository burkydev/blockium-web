import {
	currentUser,
	destroySession,
	json,
	loadUserTags,
	loadVipMembership,
	publicUser,
} from '../_lib/index.js';

/**
 * Returns the signed-in member (with role tags and VIP membership), or null
 * when there is no valid session. VIP fields come from `vip_memberships` so
 * the launcher mirrors grants/removals made on the site.
 */
export async function onRequestGet({ request, env }) {
	const user = await currentUser(request, env);
	if (!user) return json({ user: null });

	const [tags, vip] = await Promise.all([
		loadUserTags(env, user.discord_id),
		loadVipMembership(env, user.discord_id),
	]);
	user.tags = tags;
	return json({ user: { ...publicUser(user), ...vip } });
}

/** Signs out by deleting the session row and clearing the cookie. */
export async function onRequestDelete({ request, env }) {
	const clear = await destroySession(request, env);
	return json({ ok: true }, 200, { 'Set-Cookie': clear });
}
