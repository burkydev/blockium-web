import { currentUser, json, publicUser } from '../../_lib/index.js';

/**
 * Identity of whoever is calling. The launcher sends a bearer token, the site
 * sends its session cookie; `currentUser` accepts both.
 */
export async function onRequestGet({ request, env }) {
	const user = await currentUser(request, env);
	return json({ user: publicUser(user) });
}
