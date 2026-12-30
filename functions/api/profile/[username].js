import { json } from '../../_lib/index.js';
import { loadPublicProfile } from '../../_lib/community.js';

/**
 * Herkese açık profil: GET /api/profile/:username
 * Yalnızca herkese açık alanlar döner; e-posta, oturum, Discord ID gibi
 * bilgiler yanıta dahil edilmez.
 */
export async function onRequestGet({ params, env }) {
	let username = String(params.username || '');
	try {
		username = decodeURIComponent(username);
	} catch {
		// Bozuk kodlama aşağıdaki doğrulamada reddedilir.
	}
	const result = await loadPublicProfile(env, username);
	if (!result) return json({ error: 'Profil bulunamadı.' }, 404);
	return json({ ok: true, ...result });
}
