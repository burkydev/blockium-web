import { json } from '../../_lib/index.js';

/**
 * Yayınlanmış launcher sürümleri. Site içindeki sürüm arşivi ve güvenlik
 * sayfası buradan beslenir; imza değeri dışarı verilmez.
 */
export async function onRequestGet({ env }) {
	const { results } = await env.DB.prepare(
		`SELECT version, released_at, download_url, sha256, size_bytes, notes, added, fixed
		 FROM launcher_releases
		 WHERE published = 1
		 ORDER BY released_at DESC LIMIT 50`,
	).all();

	const releases = (results || []).map((row) => ({
		version: row.version,
		releasedAt: row.released_at,
		downloadUrl: row.download_url,
		sha256: row.sha256 || null,
		sizeBytes: row.size_bytes ?? null,
		notes: parseList(row.notes),
		added: parseList(row.added),
		fixed: parseList(row.fixed),
	}));

	return new Response(JSON.stringify({ releases, latest: releases[0] || null }), {
		headers: {
			'content-type': 'application/json; charset=utf-8',
			'cache-control': 'public, max-age=60',
		},
	});
}

function parseList(value) {
	if (!value) return [];
	try {
		const parsed = JSON.parse(value);
		return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [];
	} catch {
		return [];
	}
}
