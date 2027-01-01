import { json } from '../../../_lib/index.js';
import { runInBackground, trackUpdateCheck } from '../../../_lib/analytics.js';

/**
 * Launcher otomatik güncelleme kontrolü.
 * `GET /api/launcher/update?current=<sha256>` →
 * { available, current, update: { version, notes, filename, sizeBytes, sha256,
 *   parts, uploadedAt, downloadUrl, manifest, signature, keyId } | null }
 *
 * Yalnızca yayında (active = 1) ve doğrulanmış paket sunulur. İmza anahtarı
 * tanımlıysa imzalı, değilse SHA-256 bütünlük doğrulamalı imzasız paket döner.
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
	const rawCurrent = (url.searchParams.get('current') || '').trim().toLowerCase();
	const current = /^[a-f0-9]{64}$/.test(rawCurrent) ? rawCurrent : '';

	const row = await env.DB.prepare(
		`SELECT id, version, notes, filename, size_bytes, sha256, parts, uploaded_at,
		        manifest, signature, key_id, target_ip
		 FROM launcher_updates
		 WHERE active = 1 AND deleted_at IS NULL
		 ORDER BY published_at DESC LIMIT 1`,
	).first();

	if (!row) {
		runInBackground(context, () => trackUpdateCheck(env, { current, result: 'none' }));
		return json({ available: false, current, update: null });
	}
	// Test hedefi girilmişse güncelleme yalnızca o internet IP'sine sunulur.
	if (row.target_ip && requesterIp(request) !== String(row.target_ip).trim().toLowerCase()) {
		runInBackground(context, () => trackUpdateCheck(env, { current, result: 'none' }));
		return json({ available: false, current, update: null });
	}
	if (current && row.sha256 === current) {
		runInBackground(context, () => trackUpdateCheck(env, { current, result: 'uptodate', version: row.version }));
		return json({ available: false, current, update: null });
	}

	runInBackground(context, () => trackUpdateCheck(env, { current, result: 'update', version: row.version }));

	const origin = url.origin;
	return json({
		available: true,
		current,
		update: {
			id: row.id,
			version: row.version,
			notes: row.notes || '',
			filename: row.filename,
			sizeBytes: row.size_bytes,
			sha256: row.sha256,
			parts: row.parts,
			uploadedAt: row.uploaded_at,
			downloadUrl: `${origin}/api/launcher/update/file?id=${row.id}&sha=${row.sha256}`,
			manifest: row.manifest,
			signature: row.signature,
			keyId: row.key_id || null,
		},
	});
}
