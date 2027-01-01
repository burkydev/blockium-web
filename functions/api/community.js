import { currentUser, json } from '../_lib/index.js';
import { clientFingerprint, rateLimited, sameOrigin } from '../_lib/auth.js';
import {
	claimStreak,
	loadCommunityState,
	markAllNotificationsRead,
	markNotificationRead,
	nowSeconds,
	removeBanner,
	saveBanner,
	saveProfile,
} from '../_lib/community.js';

/**
 * Hesap içi topluluk uç noktası.
 *  GET  /api/community → giriş yapan kullanıcının profil, rozet, seri, cüzdan,
 *                        davet, VIP ve bildirim durumu.
 *  POST /api/community → profile-save, banner-upload, banner-remove,
 *                        notification-read, notification-read-all, streak-claim.
 */
export async function onRequestGet({ request, env }) {
	const user = await currentUser(request, env);
	if (!user) return json({ error: 'Giriş yapmalısın.' }, 401);
	const state = await loadCommunityState(env, user, nowSeconds());
	return json({ ok: true, ...state });
}

export async function onRequestPost({ request, env }) {
	if (!sameOrigin(request)) return json({ error: 'İstek kaynağı doğrulanamadı.' }, 403);
	const user = await currentUser(request, env);
	if (!user) return json({ error: 'Giriş yapmalısın.' }, 401);

	const limited = await rateLimited(
		env,
		`community:${user.discord_id}:${await clientFingerprint(request)}`,
		120,
		600,
	);
	if (limited) return limited;

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') return json({ error: 'Geçersiz istek.' }, 400);
	const action = String(body.action || '');
	const now = nowSeconds();

	if (action === 'profile-save') {
		const input = body.profile && typeof body.profile === 'object' ? body.profile : body;
		const result = await saveProfile(env, user.discord_id, input, now);
		if (result.error) return json({ error: result.error }, 400);
		return json({ ok: true, profile: result.profile, state: await loadCommunityState(env, user, now) });
	}

	if (action === 'banner-upload') {
		const dataUrl = body.dataUrl || body.image;
		const result = await saveBanner(env, user.discord_id, dataUrl, now);
		if (result.error) {
			return json(
				{ error: result.error, ...(result.code ? { code: result.code } : {}) },
				result.status || 400,
			);
		}
		return json({
			ok: true,
			bannerUrl: result.bannerUrl,
			state: await loadCommunityState(env, user, now),
		});
	}

	if (action === 'banner-remove') {
		const result = await removeBanner(env, user.discord_id);
		if (result.error) {
			return json(
				{ error: result.error, ...(result.code ? { code: result.code } : {}) },
				result.status || 400,
			);
		}
		return json({ ok: true, state: await loadCommunityState(env, user, now) });
	}

	if (action === 'notification-read') {
		const id = Number(body.id);
		if (!Number.isInteger(id) || id <= 0) return json({ error: 'Bildirim belirtilmedi.' }, 400);
		const result = await markNotificationRead(env, user.discord_id, user.created_at, id, now);
		if (result.error) return json({ error: result.error }, 404);
		return json({ ok: true, state: await loadCommunityState(env, user, now) });
	}

	if (action === 'notification-read-all') {
		const result = await markAllNotificationsRead(env, user.discord_id, user.created_at, now);
		return json({ ok: true, marked: result.marked, state: await loadCommunityState(env, user, now) });
	}

	if (action === 'streak-claim') {
		const result = await claimStreak(env, user.discord_id, now);
		if (result.error) {
			return json({ error: result.error, code: result.code || 'streak_error', streak: result.streak }, 409);
		}
		return json({
			ok: true,
			reward: result.reward,
			balance: result.balance,
			streak: result.streak,
			state: await loadCommunityState(env, user, now),
		});
	}

	return json({ error: 'Bilinmeyen işlem.' }, 400);
}
