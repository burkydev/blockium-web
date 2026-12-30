/**
 * Yönetim paneli analitiği: gerçek D1 verisinden zaman serisi, toplamlar,
 * dağılımlar ve önceki dönem karşılaştırması üretir.
 *
 * Tüm zaman sınırları UTC gün başlangıcına göredir. Sahte veri üretilmez;
 * ölçülemeyen metrikler `unmeasurable` listesinde gerekçesiyle raporlanır.
 * Tablolar (0016 migration) yoksa analitik bölümü sıfır serilerle ve
 * `meta.migrated = false` ile döner; diğer panel bölümleri çalışmaya devam eder.
 */

const DAY = 86400;
const MAX_CUSTOM_DAYS = 366;

const MONTHS_SHORT = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const MONTHS_LONG = [
	'Ocak',
	'Şubat',
	'Mart',
	'Nisan',
	'Mayıs',
	'Haziran',
	'Temmuz',
	'Ağustos',
	'Eylül',
	'Ekim',
	'Kasım',
	'Aralık',
];

function nowSeconds() {
	return Math.floor(Date.now() / 1000);
}

/** 'YYYY-MM-DD' → o günün UTC başlangıcı (saniye) ya da null. */
function parseDay(value) {
	if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return null;
	const [y, m, d] = value.trim().split('-').map(Number);
	if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
	const ms = Date.UTC(y, m - 1, d);
	const check = new Date(ms);
	if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
	return ms / 1000;
}

function isoDay(ts) {
	return new Date(ts * 1000).toISOString().slice(0, 10);
}

function dayParts(ts) {
	const date = new Date(ts * 1000);
	return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
}

function dayLabel(ts) {
	const { m, d } = dayParts(ts);
	return `${d} ${MONTHS_SHORT[m - 1]}`;
}

function fullDayLabel(ts) {
	const { y, m, d } = dayParts(ts);
	return `${d} ${MONTHS_LONG[m - 1]} ${y}`;
}

/* ----------------------------- aralık kurulumu ----------------------------- */

function dailyBuckets(start, end) {
	const buckets = [];
	for (let cursor = start; cursor < end; cursor += DAY) {
		buckets.push({ start: cursor, end: cursor + DAY, key: isoDay(cursor), label: dayLabel(cursor), fullLabel: fullDayLabel(cursor) });
	}
	return buckets;
}

function weeklyBuckets(start, end) {
	const buckets = [];
	for (let cursor = start; cursor < end; cursor += 7 * DAY) {
		const stop = Math.min(cursor + 7 * DAY, end);
		buckets.push({
			start: cursor,
			end: stop,
			key: isoDay(cursor),
			label: dayLabel(cursor),
			fullLabel: `${fullDayLabel(cursor)} – ${fullDayLabel(stop - DAY)}`,
		});
	}
	return buckets;
}

function monthlyBuckets(start, end) {
	const buckets = [];
	const first = dayParts(start);
	let cursor = start;
	while (cursor < end) {
		const { y, m } = dayParts(cursor);
		const nextMonth = Date.UTC(y, m, 1) / 1000; // m 1 tabanlı → sonraki ayın ilk günü
		const stop = Math.min(nextMonth, end);
		buckets.push({
			start: cursor,
			end: stop,
			key: `${y}-${String(m).padStart(2, '0')}`,
			label: `${MONTHS_SHORT[m - 1]} ${String(y).slice(2)}`,
			fullLabel: `${MONTHS_LONG[m - 1]} ${y}`,
		});
		cursor = stop;
	}
	void first;
	return buckets;
}

function resolveRange(url) {
	const today = Math.floor(Date.now() / 1000 / DAY) * DAY;
	const requested = (url.searchParams.get('range') || 'daily').toLowerCase();
	const kind = ['daily', 'weekly', 'monthly', 'custom'].includes(requested) ? requested : 'daily';

	let bucketType = 'day';
	let start;
	let end;
	let buckets;

	if (kind === 'weekly') {
		const dow = (new Date(today * 1000).getUTCDay() + 6) % 7; // Pazartesi = 0
		const weekStart = today - dow * DAY;
		end = weekStart + 7 * DAY;
		start = weekStart - 11 * 7 * DAY;
		bucketType = 'week';
		buckets = weeklyBuckets(start, end);
	} else if (kind === 'monthly') {
		const { y, m } = dayParts(today);
		start = Date.UTC(y, m - 12, 1) / 1000;
		end = Date.UTC(y, m, 1) / 1000;
		bucketType = 'month';
		buckets = monthlyBuckets(start, end);
	} else if (kind === 'custom') {
		let to = parseDay(url.searchParams.get('to') || '') ?? today;
		let from = parseDay(url.searchParams.get('from') || '') ?? to - 29 * DAY;
		if (from > to) [from, to] = [to, from];
		if (to - from > (MAX_CUSTOM_DAYS - 1) * DAY) from = to - (MAX_CUSTOM_DAYS - 1) * DAY;
		start = from;
		end = to + DAY;
		const days = Math.round((end - start) / DAY);
		if (days <= 62) {
			bucketType = 'day';
			buckets = dailyBuckets(start, end);
		} else if (days <= 180) {
			bucketType = 'week';
			buckets = weeklyBuckets(start, end);
		} else {
			bucketType = 'month';
			buckets = monthlyBuckets(start, end);
		}
	} else {
		end = today + DAY;
		start = end - 30 * DAY;
		bucketType = 'day';
		buckets = dailyBuckets(start, end);
	}

	const length = end - start;
	return {
		kind,
		bucketType,
		start,
		end,
		prevStart: start - length,
		prevEnd: start,
		buckets,
		days: Math.round(length / DAY),
	};
}

/* ------------------------------- veri toplama ------------------------------- */

function emptyPoint() {
	return {
		pageViews: 0,
		visitors: 0,
		downloadsSite: 0,
		downloadsLauncher: 0,
		updateChecks: 0,
		updateOffered: 0,
		logins: 0,
		registrations: 0,
		newUsers: 0,
	};
}

function addPoint(target, source) {
	for (const key of Object.keys(target)) target[key] += source[key];
}

function parseCount(value) {
	const n = Number(value);
	return Number.isFinite(n) && n > 0 ? n : 0;
}

async function analyticsTablesReady(env) {
	try {
		const row = await env.DB.prepare(
			`SELECT COUNT(*) AS n FROM sqlite_master
			 WHERE type = 'table' AND name IN ('page_views', 'download_events', 'update_checks', 'auth_events')`,
		).first();
		return Number(row?.n) === 4;
	} catch {
		return false;
	}
}

function distributionRows(results) {
	return (results || []).map((row) => ({ key: String(row.k ?? ''), count: parseCount(row.n) }));
}

export async function buildAnalytics(env, url) {
	const range = resolveRange(url);
	const { start, end, prevStart, prevEnd, buckets, bucketType } = range;
	const now = nowSeconds();
	const migrated = await analyticsTablesReady(env);

	// Gün → kova eşlemesi (geçerli dönem)
	const bucketByDay = new Map();
	for (let i = 0; i < buckets.length; i += 1) {
		for (let cursor = buckets[i].start; cursor < buckets[i].end; cursor += DAY) bucketByDay.set(cursor, i);
	}

	const series = buckets.map((bucket) => ({
		key: bucket.key,
		label: bucket.label,
		fullLabel: bucket.fullLabel,
		start: bucket.start,
		end: bucket.end,
		...emptyPoint(),
	}));
	const previous = emptyPoint();

	const statements = [];
	const indexes = {};
	const push = (name, sql, binds) => {
		indexes[name] = statements.length;
		statements.push(env.DB.prepare(sql).bind(...binds));
	};

	// Statik toplamlar (analitik tablolarından bağımsız)
	push(
		'static',
		`SELECT
		   (SELECT COUNT(*) FROM users) AS usersTotal,
		   (SELECT COUNT(*) FROM sessions WHERE expires_at > ?) AS activeSessions,
		   (SELECT COUNT(*) FROM launcher_tokens WHERE expires_at > ?) AS activeTokens,
		   (SELECT COUNT(*) FROM vip_memberships WHERE active = 1 AND (lifetime = 1 OR expires_at > ?)) AS vipActive`,
		[now, now, now],
	);

	if (migrated) {
		// Sayfa görüntüleme + günlük tekil ziyaretçi (önceki + geçerli dönem birlikte)
		push(
			'pv',
			`SELECT strftime('%Y-%m-%d', created_at, 'unixepoch') AS d,
			        COUNT(*) AS n, COUNT(DISTINCT visitor_hash) AS uv
			 FROM page_views WHERE created_at >= ? AND created_at < ? GROUP BY d`,
			[prevStart, end],
		);
		// Geçerli dönem toplam tekil ziyaretçi
		push('visCur', 'SELECT COUNT(DISTINCT visitor_hash) AS n FROM page_views WHERE created_at >= ? AND created_at < ?', [start, end]);
		// Önceki dönem toplam tekil ziyaretçi
		push('visPrev', 'SELECT COUNT(DISTINCT visitor_hash) AS n FROM page_views WHERE created_at >= ? AND created_at < ?', [prevStart, prevEnd]);
		// Gün dışı kovalarda (hafta/ay) kova başına tekil ziyaretçi
		if (bucketType !== 'day') {
			buckets.forEach((bucket, i) => {
				push(
					`vis_${i}`,
					'SELECT COUNT(DISTINCT visitor_hash) AS n FROM page_views WHERE created_at >= ? AND created_at < ?',
					[bucket.start, bucket.end],
				);
			});
		}
		push(
			'downloads',
			`SELECT kind, strftime('%Y-%m-%d', created_at, 'unixepoch') AS d, COUNT(*) AS n
			 FROM download_events WHERE created_at >= ? AND created_at < ? GROUP BY kind, d`,
			[prevStart, end],
		);
		push(
			'updates',
			`SELECT result, strftime('%Y-%m-%d', created_at, 'unixepoch') AS d, COUNT(*) AS n
			 FROM update_checks WHERE created_at >= ? AND created_at < ? GROUP BY result, d`,
			[prevStart, end],
		);
		push(
			'auth',
			`SELECT kind, strftime('%Y-%m-%d', created_at, 'unixepoch') AS d, COUNT(*) AS n
			 FROM auth_events WHERE created_at >= ? AND created_at < ? GROUP BY kind, d`,
			[prevStart, end],
		);
		push(
			'newUsers',
			`SELECT strftime('%Y-%m-%d', created_at, 'unixepoch') AS d, COUNT(*) AS n
			 FROM users WHERE created_at >= ? AND created_at < ? GROUP BY d`,
			[prevStart, end],
		);
		// Dağılımlar (yalnızca geçerli dönem)
		push(
			'devices',
			`SELECT COALESCE(device, 'unknown') AS k, COUNT(*) AS n FROM page_views
			 WHERE created_at >= ? AND created_at < ? GROUP BY k ORDER BY n DESC`,
			[start, end],
		);
		push(
			'browsers',
			`SELECT COALESCE(browser, 'unknown') AS k, COUNT(*) AS n FROM page_views
			 WHERE created_at >= ? AND created_at < ? GROUP BY k ORDER BY n DESC`,
			[start, end],
		);
		push(
			'topPaths',
			`SELECT path AS k, COUNT(*) AS n FROM page_views
			 WHERE created_at >= ? AND created_at < ? GROUP BY path ORDER BY n DESC LIMIT 8`,
			[start, end],
		);
		push(
			'updateResults',
			`SELECT result AS k, COUNT(*) AS n FROM update_checks
			 WHERE created_at >= ? AND created_at < ? GROUP BY result ORDER BY n DESC`,
			[start, end],
		);
		push(
			'topDownloads',
			`SELECT kind, COALESCE(version, '') AS version, COUNT(*) AS n FROM download_events
			 WHERE created_at >= ? AND created_at < ? GROUP BY kind, version ORDER BY n DESC LIMIT 10`,
			[start, end],
		);
	}

	const batch = await env.DB.batch(statements);
	const resultAt = (name) => batch[indexes[name]];
	const rowsAt = (name) => resultAt(name)?.results || [];
	const firstAt = (name) => rowsAt(name)[0] || {};

	const staticRow = firstAt('static');

	/** Bir gün satırını geçerli kovaya ya da önceki döneme yazar. */
	function routeDay(dayKey, applyCurrent, applyPrevious) {
		const ts = parseDay(dayKey);
		if (ts === null) return;
		const idx = bucketByDay.get(ts);
		if (idx !== undefined) applyCurrent(idx, ts);
		else if (ts >= prevStart && ts < prevEnd) applyPrevious();
	}

	if (migrated) {
		for (const row of rowsAt('pv')) {
			const views = parseCount(row.n);
			const unique = parseCount(row.uv);
			routeDay(
				row.d,
				(idx) => {
					series[idx].pageViews += views;
					if (bucketType === 'day') series[idx].visitors += unique;
				},
				() => {
					previous.pageViews += views;
				},
			);
		}
		if (bucketType !== 'day') {
			buckets.forEach((_, i) => {
				series[i].visitors = parseCount(firstAt(`vis_${i}`).n);
			});
		}

		const metricForKind = (kind) => (kind === 'site' ? 'downloadsSite' : kind === 'launcher' ? 'downloadsLauncher' : null);
		for (const row of rowsAt('downloads')) {
			const metric = metricForKind(row.kind);
			if (!metric) continue;
			const count = parseCount(row.n);
			routeDay(
				row.d,
				(idx) => {
					series[idx][metric] += count;
				},
				() => {
					previous[metric] += count;
				},
			);
		}

		for (const row of rowsAt('updates')) {
			const count = parseCount(row.n);
			const offered = row.result === 'update' ? count : 0;
			routeDay(
				row.d,
				(idx) => {
					series[idx].updateChecks += count;
					series[idx].updateOffered += offered;
				},
				() => {
					previous.updateChecks += count;
					previous.updateOffered += offered;
				},
			);
		}

		for (const row of rowsAt('auth')) {
			const count = parseCount(row.n);
			const metric = row.kind === 'login' ? 'logins' : row.kind === 'register' ? 'registrations' : null;
			if (!metric) continue;
			routeDay(
				row.d,
				(idx) => {
					series[idx][metric] += count;
				},
				() => {
					previous[metric] += count;
				},
			);
		}

		for (const row of rowsAt('newUsers')) {
			const count = parseCount(row.n);
			routeDay(
				row.d,
				(idx) => {
					series[idx].newUsers += count;
				},
				() => {
					previous.newUsers += count;
				},
			);
		}
	}

	const current = emptyPoint();
	for (const point of series) addPoint(current, point);
	current.visitors = migrated ? parseCount(firstAt('visCur').n) : 0;
	previous.visitors = migrated ? parseCount(firstAt('visPrev').n) : 0;

	const totalsCurrent = {
		usersTotal: parseCount(staticRow.usersTotal),
		activeSessions: parseCount(staticRow.activeSessions),
		activeTokens: parseCount(staticRow.activeTokens),
		vipActive: parseCount(staticRow.vipActive),
		...current,
	};

	const distributions = {
		devices: migrated ? distributionRows(rowsAt('devices')) : [],
		browsers: migrated ? distributionRows(rowsAt('browsers')) : [],
		topPaths: migrated ? distributionRows(rowsAt('topPaths')) : [],
		updateResults: migrated ? distributionRows(rowsAt('updateResults')) : [],
		topDownloads: migrated
			? rowsAt('topDownloads').map((row) => ({
					kind: String(row.kind || ''),
					version: String(row.version || ''),
					count: parseCount(row.n),
				}))
			: [],
	};

	return {
		view: 'analytics',
		range: {
			kind: range.kind,
			bucket: bucketType,
			from: isoDay(start),
			to: isoDay(end - DAY),
			start,
			end,
			days: range.days,
			previous: {
				from: isoDay(prevStart),
				to: isoDay(prevEnd - DAY),
				start: prevStart,
				end: prevEnd,
			},
		},
		series,
		totals: { current: totalsCurrent, previous },
		distributions,
		unmeasurable: [
			{
				key: 'installs',
				label: 'Launcher kurulumları',
				reason: 'Launcher kurulum olayı bildirmiyor; site yalnızca kurucu indirme sayısını ölçebilir.',
			},
			{
				key: 'launcherOnline',
				label: 'Çevrimiçi launcher kullanıcıları',
				reason: 'Launcher düzenli çevrimiçi (heartbeat) telemetrisi göndermiyor.',
			},
			{
				key: 'launcherActivity',
				label: 'Launcher aktivite metriği',
				reason: 'Launcher oturum/aktivite telemetrisi toplanmıyor.',
			},
		],
		meta: {
			generatedAt: now,
			timezone: 'UTC',
			migrated,
			note: migrated
				? 'Ziyaretçi sayısı günlük dönen geri döndürülemez özetle hesaplanır; ham IP saklanmaz.'
				: 'Analitik tabloları (0016 migration) henüz uygulanmadı; olay metrikleri sıfır görünür.',
		},
	};
}
