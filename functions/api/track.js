import { json } from '../_lib/index.js';
import { sameOrigin } from '../_lib/auth.js';
import { runInBackground, trackPageView } from '../_lib/analytics.js';

/**
 * Sayfa görüntüleme kaydı. `POST /api/track` gövdesi: `{ path, referrer? }`.
 * Yalnızca aynı kökenden gelen istekler kabul edilir; kayıt best-effort'tur
 * ve yanıt her durumda hızlı döner. Görüntüleme sayımı panelde "Sayfa
 * görüntüleme" metriği olarak raporlanır; bot/isteğe bağlı olmayan trafiği
 * ayıklamak için yalnızca istemci tarafında çağrılır.
 */
export async function onRequestPost(context) {
	const { request, env } = context;
	if (!sameOrigin(request)) return json({ ok: true });

	if (String(request.headers.get('content-type') || '').toLowerCase().includes('application/json')) {
		const body = await request.json().catch(() => null);
		if (body && typeof body === 'object') {
			const path = typeof body.path === 'string' ? body.path : null;
			const referrer = typeof body.referrer === 'string' ? body.referrer : null;
			if (path) runInBackground(context, () => trackPageView(env, request, { path, referrer }));
		}
	}

	return json({ ok: true });
}
