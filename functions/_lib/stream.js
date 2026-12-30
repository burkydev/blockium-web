/**
 * D1'de base64 parçalar hâlinde saklanan bir dosyayı akış olarak sunar.
 * Böylece 100+ MB'lık kurulum dosyaları belleğe tamamen yüklenmez.
 */
export function streamParts(env, partsTable, idColumn, row) {
	let index = 0;
	return new Response(
		new ReadableStream({
			async pull(controller) {
				if (index >= row.parts) {
					controller.close();
					return;
				}
				try {
					const part = await env.DB.prepare(
						`SELECT data FROM ${partsTable} WHERE ${idColumn} = ? AND part_index = ?`,
					)
						.bind(row.id, index)
						.first();
					if (!part) {
						controller.error(new Error('Dosya parçası eksik.'));
						return;
					}
					const binary = atob(part.data);
					const bytes = new Uint8Array(binary.length);
					for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
					controller.enqueue(bytes);
					index += 1;
				} catch (error) {
					controller.error(error);
				}
			},
		}),
		{
			headers: {
				'content-type': 'application/octet-stream',
				'content-length': String(row.size_bytes),
				'content-disposition': `attachment; filename="${String(row.filename).replace(/[^A-Za-z0-9._-]/g, '_')}"`,
				'cache-control': 'no-store',
				'x-content-type-options': 'nosniff',
			},
		},
	);
}
