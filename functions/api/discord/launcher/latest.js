import { apiError, parseJson, requireServiceToken } from '../../../_lib/service.js';
import { json } from '../../../_lib/index.js';

/**
 * /api/discord/launcher/latest — bot /version ve /launcher komutları.
 * Sabit bağlantı yoktur; en yeni yayınlanmış sürüm D1'den okunur.
 */
export async function onRequestGet({ request, env }) {
	const auth = await requireServiceToken(request, env);
	if (auth.error) return auth.error;

	const row = await env.DB.prepare(
		`SELECT version, released_at, download_url, sha256, size_bytes, notes, added, fixed
		 FROM launcher_releases WHERE published = 1 ORDER BY released_at DESC LIMIT 1`,
	).first();

	if (!row) return apiError('Yayınlanmış launcher sürümü bulunamadı.', 404, 'not_found');

	return json({
		release: {
			version: row.version,
			releasedAt: row.released_at * 1000,
			downloadUrl: row.download_url,
			sha256: row.sha256 || null,
			sizeBytes: row.size_bytes || null,
			notes: parseJson(row.notes, []) || [],
			changes: {
				added: parseJson(row.added, []) || [],
				fixed: parseJson(row.fixed, []) || [],
			},
		},
	});
}
