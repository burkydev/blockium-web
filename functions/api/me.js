import { currentUser, destroySession, json, loadUserTags, publicUser } from '../_lib/index.js';

/** Returns the signed-in member (with role tags), or null when there is no valid session. */
export async function onRequestGet({ request, env }) {
	const user = await currentUser(request, env);
	if (user) user.tags = await loadUserTags(env, user.discord_id);
	return json({ user: publicUser(user) });
}

/** Signs out by deleting the session row and clearing the cookie. */
export async function onRequestDelete({ request, env }) {
	const clear = await destroySession(request, env);
	return json({ ok: true }, 200, { 'Set-Cookie': clear });
}
