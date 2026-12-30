import { json } from '../../../_lib/index.js';

/**
 * Sitedeki indirme bölümünün okuduğu güncel launcher kurucusu.
 * URL hiçbir yerde sabit değildir; sürüm panelden yayınlandığı anda bu uç
 * yeni dosyayı gösterir.
 */
export async function onRequestGet({ env, request }) {
	const row = await env.DB.prepare(
		`SELECT id, version, notes, filename, size_bytes, sha256, uploaded_at, published_at
		 FROM site_releases
		 WHERE active = 1 AND deleted_at IS NULL
		 ORDER BY published_at DESC LIMIT 1`,
	).first();

	if (!row) return json({ available: false, release: null });

	const origin = new URL(request.url).origin;
	return json({
		available: true,
		release: {
			id: row.id,
			version: row.version,
			notes: row.notes || '',
			filename: row.filename,
			sizeBytes: row.size_bytes,
			sha256: row.sha256,
			uploadedAt: row.uploaded_at,
			publishedAt: row.published_at,
			downloadUrl: `${origin}/api/launcher/site-update/file?id=${row.id}&sha=${row.sha256}`,
		},
	});
}
