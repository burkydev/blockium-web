import { streamParts } from '../../../_lib/stream.js';
import { runInBackground, trackDownload } from '../../../_lib/analytics.js';

/** Yayındaki launcher kurucusunu akış olarak indirir. */
export async function onRequestGet(context) {
	const { request, env } = context;
	const url = new URL(request.url);
	const id = Number(url.searchParams.get('id'));
	const sha = (url.searchParams.get('sha') || '').trim().toLowerCase();

	// Bütünlük/IDOR savunması: istek mutlaka 64 haneli SHA-256 taşımalı.
	if (!/^[a-f0-9]{64}$/.test(sha)) {
		return new Response('Eksik veya geçersiz dosya özeti.', {
			status: 400,
			headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
		});
	}

	const row = Number.isInteger(id) && id > 0
		? await env.DB.prepare(
				'SELECT id, version, filename, size_bytes, sha256, parts FROM site_releases WHERE id = ? AND active = 1 AND deleted_at IS NULL',
			).bind(id).first()
		: await env.DB.prepare(
				'SELECT id, version, filename, size_bytes, sha256, parts FROM site_releases WHERE active = 1 AND deleted_at IS NULL ORDER BY published_at DESC LIMIT 1',
			).first();

	if (!row) return new Response('Dosya bulunamadı.', { status: 404 });
	if ((Number.isInteger(id) && id > 0 && row.id !== id) || sha !== row.sha256) {
		return new Response('Dosya bu sırada güncellendi; lütfen tekrar dene.', {
			status: 409,
			headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
		});
	}

	// İndirme sayımı best-effort: analitik yazılamazsa indirme yine devam eder.
	runInBackground(context, () =>
		trackDownload(env, { kind: 'site', releaseId: row.id, version: row.version }),
	);

	return streamParts(env, 'site_release_parts', 'release_id', row);
}
