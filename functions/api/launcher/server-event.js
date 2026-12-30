import { json, sha256Hex } from '../../_lib/index.js';
import { clientFingerprint, rateLimited, sameOrigin } from '../../_lib/auth.js';

/**
 * Sponsor sunucu etkileşimleri.
 *
 * POST /api/launcher/server-event
 *   { serverId: number, kind: 'copy' | 'join', source: 'site' | 'launcher' }
 *
 * Yalnızca yayındaki sponsor sunucular (ingame = 1) için sayılır. Aynı kişinin
 * tekrar kopyalaması/katılması olay olarak yazılır; panelde hem toplam tıklama
 * hem de benzersiz kişi sayısı görünür. Ham IP saklanmaz, yalnızca sunucuya
 * özel geri döndürülemez özet (visitor_hash) tutulur.
 */
export async function onRequestPost({ request, env }) {
	if (!sameOrigin(request)) {
		return json({ error: 'bad_request', message: 'İstek kaynağı doğrulanamadı.' }, 403);
	}
	if (Number(request.headers.get('content-length') || 0) > 4096) {
		return json({ error: 'bad_request', message: 'İstek çok büyük.' }, 413);
	}

	const fingerprint = await clientFingerprint(request);
	const limited = await rateLimited(env, `server-event:${fingerprint}`, 150, 600);
	if (limited) return limited;

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') {
		return json({ error: 'bad_request', message: 'Geçersiz istek.' }, 400);
	}

	const serverId = Number(body.serverId);
	const kind = String(body.kind || '');
	const sourceRaw = String(body.source || 'site');
	if (!Number.isInteger(serverId) || serverId <= 0) {
		return json({ error: 'bad_request', message: 'Geçersiz sunucu.' }, 400);
	}
	if (kind !== 'copy' && kind !== 'join') {
		return json({ error: 'bad_request', message: 'Geçersiz olay.' }, 400);
	}
	const source = sourceRaw === 'launcher' ? 'launcher' : 'site';

	let server = null;
	try {
		server = await env.DB.prepare(
			'SELECT id FROM launcher_servers WHERE id = ? AND ingame = 1 AND published = 1',
		)
			.bind(serverId)
			.first();
	} catch {
		server = null;
	}
	if (!server) {
		return json({ error: 'not_found', message: 'Sponsor sunucu bulunamadı.' }, 404);
	}

	try {
		const now = Math.floor(Date.now() / 1000);
		const visitorHash = await sha256Hex(`server-event:${serverId}:${fingerprint}`);
		await env.DB.prepare(
			`INSERT INTO server_events (server_id, kind, source, visitor_hash, created_at)
			 VALUES (?, ?, ?, ?, ?)`,
		)
			.bind(serverId, kind, source, visitorHash, now)
			.run();
	} catch (error) {
		console.error('server-event:', error?.message || error);
		return json({ error: 'server_error', message: 'Olay kaydedilemedi.' }, 500);
	}

	return json({ ok: true });
}

export async function onRequestGet() {
	return json({ error: 'method_not_allowed' }, 405);
}
