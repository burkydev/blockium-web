/**
 * Tauri updater uç noktası.
 *
 * Launcher başlangıçta ve 5 dakikada bir buraya sorar; adres şablonu
 * `/api/launcher/update/{{target}}/{{arch}}/{{current_version}}` biçimindedir.
 * Yayınlanmış daha yeni bir sürüm varsa indirme bağlantısı ve imzası döner,
 * yoksa 204 ile "güncelleme yok" denir.
 *
 * Güncelleme yalnızca imzalı dosyayla kurulabildiği için imzası olmayan
 * kayıtlar hiçbir zaman güncelleme olarak sunulmaz.
 */
export async function onRequestGet({ params, env }) {
	const current = parseVersion(params.current_version);
	if (!current) return respond({ error: 'invalid_version' }, 400);

	const row = await env.DB.prepare(
		`SELECT version, released_at, download_url, signature, notes, added, fixed
		 FROM launcher_releases
		 WHERE published = 1 AND signature IS NOT NULL AND signature != ''
		 ORDER BY released_at DESC LIMIT 1`,
	).first();

	if (!row) return noContent();

	const latest = parseVersion(row.version);
	if (!latest || compareVersions(latest, current) <= 0) {
		return noContent();
	}

	if (!/^https:\/\//i.test(row.download_url || '')) return noContent();

	// NSIS kurulumu kullanıldığı için plugin önce `windows-x86_64-nsis`
	// anahtarını arar; iki anahtarı da aynı dosyayla dolduruyoruz.
	const platform = { url: row.download_url, signature: row.signature };

	return respond({
		version: row.version,
		notes: buildNotes(row),
		pub_date: new Date(row.released_at * 1000).toISOString(),
		platforms: {
			'windows-x86_64-nsis': platform,
			'windows-x86_64': platform,
		},
	});
}

function noContent() {
	return new Response(null, {
		status: 204,
		headers: { 'cache-control': 'no-store, max-age=0' },
	});
}

function respond(data, status = 200) {
	return new Response(JSON.stringify(data), {
		status,
		headers: {
			'content-type': 'application/json; charset=utf-8',
			'cache-control': 'no-store, max-age=0',
		},
	});
}

function buildNotes(row) {
	const lines = [];
	const notes = parseList(row.notes);
	const added = parseList(row.added);
	const fixed = parseList(row.fixed);

	for (const note of notes) lines.push(`- ${note}`);
	if (added.length) {
		if (lines.length) lines.push('');
		lines.push('**Eklenenler**');
		for (const item of added) lines.push(`- ${item}`);
	}
	if (fixed.length) {
		if (lines.length) lines.push('');
		lines.push('**Düzeltmeler**');
		for (const item of fixed) lines.push(`- ${item}`);
	}

	return lines.join('\n');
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

/** "1.0.10" > "1.0.9" olacak şekilde sayısal karşılaştırma. */
function parseVersion(value) {
	if (typeof value !== 'string') return null;
	const cleaned = value.trim().replace(/^v/i, '');
	const match = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(cleaned);
	if (!match) return null;
	return [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
}

function compareVersions(a, b) {
	for (let index = 0; index < 3; index += 1) {
		if (a[index] !== b[index]) return a[index] - b[index];
	}
	return 0;
}
