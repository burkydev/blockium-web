import { streamParts } from '../../../_lib/stream.js';
import { runInBackground, trackDownload } from '../../../_lib/analytics.js';

/**
 * Launcher güncelleme paketini parçalardan akış olarak sunar.
 * `GET /api/launcher/update/file?id=<id>&sha=<sha256>`
 *
 * İstenen paket bu sırada değiştirildiyse 409 döner (launcher kullanıcıyı
 * yeniden dener); yalnızca yayındaki (active) paket indirilebilir.
 */
function requesterIp(request) {
	const direct = request.headers.get('cf-connecting-ip');
	if (direct) return direct.trim().toLowerCase();
	const forwarded = request.headers.get('x-forwarded-for');
	if (forwarded) return forwarded.split(',')[0].trim().toLowerCase();
	return '';
}

export async function onRequestGet(context) {
	const { request, env } = context;
	const url = new URL(request.url);
	const id = Number(url.searchParams.get('id'));
	const sha = (url.searchParams.get('sha') || '').trim().toLowerCase();

	const row = Number.isInteger(id) && id > 0
		? await env.DB.prepare(
				'SELECT id, version, filename, size_bytes, sha256, parts, target_ip FROM launcher_updates WHERE id = ? AND active = 1 AND deleted_at IS NULL',
			).bind(id).first()
		: await env.DB.prepare(
				'SELECT id, version, filename, size_bytes, sha256, parts, target_ip FROM launcher_updates WHERE active = 1 AND deleted_at IS NULL ORDER BY published_at DESC LIMIT 1',
			).first();

	if (!row) return new Response('Güncelleme bulunamadı.', { status: 404 });
	// Test hedefi varsa paket yalnızca hedef IP'den indirilebilir.
	if (row.target_ip && requesterIp(request) !== String(row.target_ip).trim().toLowerCase()) {
		return new Response('Güncelleme bulunamadı.', {
			status: 404,
			headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
		});
	}
	if ((Number.isInteger(id) && id > 0 && row.id !== id) || (sha && sha !== row.sha256)) {
		return new Response('Güncelleme bu sırada değişti; lütfen tekrar dene.', {
			status: 409,
			headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
		});
	}

	// Güncelleme paketi indirme sayımı best-effort.
	runInBackground(context, () =>
		trackDownload(env, { kind: 'launcher', releaseId: row.id, version: row.version }),
	);

	return streamParts(env, 'launcher_update_parts', 'update_id', row);
}
