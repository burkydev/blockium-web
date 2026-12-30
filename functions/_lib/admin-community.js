/**
 * Yönetim paneli v3 topluluk uçları:
 *  GET  notifications, badges, maintenance, roles, trends
 *  POST notification-create, notification-delete, badge-grant, badge-revoke,
 *       maintenance-set
 *
 * Rol verme/kaldırma akışı admin-updates.js içindedir. Buradaki kritik
 * işlemler adım şifresi ister ve denetim kaydına yazılır.
 */

import {
	ALL_PERMISSIONS,
	ASSIGNABLE_ROLES,
	ROLE_DEFINITIONS,
	hasStepUp,
} from './auth.js';
import {
	BADGES,
	MANUAL_BADGE_IDS,
	badgeMeta,
	cleanText,
	grantManualBadge,
	nowSeconds,
	revokeBadge,
} from './community.js';
import { ADMIN_IDS, audit, json } from './index.js';

export const MAINTENANCE_KEY = 'site.maintenance';
const NOTIFICATION_KINDS = ['info', 'success', 'warning', 'event'];
const STEPUP_TTL_SECONDS = 600;

/* ------------------------------ bakım durumu ------------------------------ */

export async function readMaintenance(env) {
	let row = null;
	try {
		row = await env.DB.prepare('SELECT value, updated_at FROM system_state WHERE key = ?')
			.bind(MAINTENANCE_KEY)
			.first();
	} catch {
		row = null;
	}
	if (!row?.value) {
		return { enabled: false, message: '', updatedAt: null, updatedBy: null };
	}
	try {
		const parsed = JSON.parse(row.value);
		return {
			enabled: Boolean(parsed.enabled),
			message: typeof parsed.message === 'string' ? parsed.message.slice(0, 300) : '',
			updatedAt: Number(parsed.updatedAt) || row.updated_at || null,
			updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : null,
		};
	} catch {
		return { enabled: false, message: '', updatedAt: row.updated_at || null, updatedBy: null };
	}
}

/* ------------------------------ yardımcılar ------------------------------ */

function cleanLink(value) {
	const link = String(value ?? '').trim();
	if (!link) return null;
	if (!link.startsWith('/') || link.startsWith('//') || link.includes('\\')) return { error: 'Bağlantı site içi bir yol olmalı (/hesap/ gibi).' };
	if (link.length > 300) return { error: 'Bağlantı çok uzun.' };
	return { link };
}

async function resolveUser(env, value) {
	const raw = String(value ?? '').trim().slice(0, 80);
	if (!raw) return null;
	const direct = await env.DB.prepare(
		'SELECT discord_id, username, global_name FROM users WHERE discord_id = ?',
	)
		.bind(raw)
		.first();
	if (direct) return direct;
	return env.DB.prepare(
		'SELECT discord_id, username, global_name FROM users WHERE username = ? COLLATE NOCASE LIMIT 1',
	)
		.bind(raw.replace(/^@/, ''))
		.first();
}

async function stepUpGuard(request, env, actorId) {
	if (await hasStepUp(request, env, actorId)) return null;
	return json(
		{
			error: 'Bu kritik işlem için yönetici adım şifresini yeniden gir.',
			code: 'step_up_required',
		},
		403,
	);
}

/* --------------------------------- GET --------------------------------- */

async function getNotifications(env) {
	const { results } = await env.DB.prepare(
		`SELECT n.id, n.title, n.body, n.kind, n.link, n.target_user_id, n.created_by,
		        n.created_at, n.active, u.username AS target_username, u.global_name AS target_global_name,
		        (SELECT COUNT(*) FROM notification_reads r WHERE r.notification_id = n.id) AS read_count
		 FROM user_notifications n
		 LEFT JOIN users u ON u.discord_id = n.target_user_id
		 WHERE n.active = 1
		 ORDER BY n.created_at DESC, n.id DESC LIMIT 100`,
	).all();
	return {
		view: 'notifications',
		notifications: (results || []).map((row) => ({
			id: row.id,
			title: row.title,
			body: row.body,
			kind: row.kind || 'info',
			link: row.link || null,
			targetUserId: row.target_user_id || null,
			targetName: row.target_user_id
				? row.target_global_name || row.target_username || row.target_user_id
				: null,
			createdBy: row.created_by || null,
			createdAt: row.created_at,
			readCount: Number(row.read_count) || 0,
		})),
	};
}

async function getBadges(env) {
	const { results } = await env.DB.prepare(
		`SELECT b.user_id, b.badge_id, b.source, b.granted_by, b.created_at,
		        u.username, u.global_name
		 FROM user_badges b LEFT JOIN users u ON u.discord_id = b.user_id
		 ORDER BY b.created_at DESC, b.id DESC LIMIT 250`,
	).all();
	const counts = await env.DB.prepare(
		'SELECT badge_id, COUNT(*) AS count FROM user_badges GROUP BY badge_id',
	)
		.all()
		.catch(() => ({ results: [] }));
	const countMap = new Map((counts.results || []).map((row) => [row.badge_id, Number(row.count) || 0]));
	return {
		view: 'badges',
		catalog: BADGES.map((badge) => ({ ...badge, count: countMap.get(badge.id) || 0 })),
		manualIds: [...MANUAL_BADGE_IDS],
		grants: (results || []).map((row) => {
			const meta = badgeMeta(row.badge_id);
			return {
				userId: row.user_id,
				username: row.username || null,
				globalName: row.global_name || null,
				badgeId: row.badge_id,
				badgeName: meta?.name || row.badge_id,
				source: row.source === 'manual' ? 'manual' : 'auto',
				grantedBy: row.granted_by || null,
				createdAt: row.created_at,
			};
		}),
	};
}

async function getMaintenance(env) {
	const state = await readMaintenance(env);
	const { results } = await env.DB.prepare(
		`SELECT actor_discord_id, action, target, detail, created_at FROM audit_log
		 WHERE action IN ('maintenance-toggle', 'maintenance-set')
		 ORDER BY created_at DESC LIMIT 10`,
	)
		.all()
		.catch(() => ({ results: [] }));
	return {
		view: 'maintenance',
		maintenance: state,
		history: (results || []).map((row) => ({
			actorDiscordId: row.actor_discord_id || null,
			action: row.action,
			target: row.target || null,
			detail: row.detail || null,
			createdAt: row.created_at,
		})),
	};
}

async function getRoles(env, roles) {
	const { results } = await env.DB.prepare(
		`SELECT r.user_id, r.role, r.active, r.created_at, r.granted_by, u.username, u.global_name
		 FROM admin_roles r LEFT JOIN users u ON u.discord_id = r.user_id
		 ORDER BY r.created_at DESC LIMIT 200`,
	).all();
	const placeholders = ADMIN_IDS.map(() => '?').join(', ');
	const owners = await env.DB.prepare(
		`SELECT discord_id, username, global_name FROM users WHERE discord_id IN (${placeholders})`,
	)
		.bind(...ADMIN_IDS)
		.all()
		.catch(() => ({ results: [] }));
	const roleList = Object.entries(ROLE_DEFINITIONS).map(([id, def]) => ({
		id,
		label: def.label,
		rank: def.rank,
		permissions: def.permissions.includes('*') ? ['*'] : def.permissions,
		assignable: ASSIGNABLE_ROLES.includes(id),
	}));
	return {
		view: 'roles',
		isOwner: roles.has('owner'),
		actorRoles: [...roles],
		assignableRoles: [...ASSIGNABLE_ROLES],
		permissions: [...ALL_PERMISSIONS],
		roleDefinitions: roleList,
		owners: (owners.results || []).map((row) => ({
			id: row.discord_id,
			username: row.username || null,
			globalName: row.global_name || null,
		})),
		admins: (results || []).map((row) => ({
			user_id: row.user_id,
			role: row.role,
			active: Boolean(row.active),
			created_at: row.created_at,
			granted_by: row.granted_by || null,
			username: row.username || null,
			global_name: row.global_name || null,
		})),
	};
}

async function tableExists(env, name) {
	const row = await env.DB.prepare(
		"SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?",
	)
		.bind(name)
		.first()
		.catch(() => ({ n: 0 }));
	return Number(row?.n) > 0;
}

async function getTrends(env) {
	const now = nowSeconds();
	const today = Math.floor(now / 86400) * 86400;
	const days = [];
	for (let offset = 13; offset >= 0; offset -= 1) {
		const start = today - offset * 86400;
		days.push({
			day: new Date(start * 1000).toISOString().slice(0, 10),
			start,
			label: new Date(start * 1000).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
			logins: 0,
			activeUsers: 0,
			registrations: 0,
			newUsers: 0,
			downloads: 0,
			downloadsSite: 0,
			downloadsLauncher: 0,
		});
	}
	const from = days[0].start;
	const byDay = new Map(days.map((item) => [item.day, item]));

	const hasAuth = await tableExists(env, 'auth_events');
	const hasDownloads = await tableExists(env, 'download_events');
	const [newUserRows, authRows, downloadRows] = await Promise.all([
		env.DB.prepare(
			"SELECT strftime('%Y-%m-%d', created_at, 'unixepoch') AS d, COUNT(*) AS n FROM users WHERE created_at >= ? GROUP BY d",
		)
			.bind(from)
			.all()
			.catch(() => ({ results: [] })),
		hasAuth
			? env.DB.prepare(
					`SELECT strftime('%Y-%m-%d', created_at, 'unixepoch') AS d, kind,
					        COUNT(*) AS n, COUNT(DISTINCT user_id) AS unique_users
					 FROM auth_events WHERE created_at >= ? GROUP BY d, kind`,
				)
					.bind(from)
					.all()
					.catch(() => ({ results: [] }))
			: Promise.resolve({ results: [] }),
		hasDownloads
			? env.DB.prepare(
					`SELECT strftime('%Y-%m-%d', created_at, 'unixepoch') AS d, kind, COUNT(*) AS n
					 FROM download_events WHERE created_at >= ? GROUP BY d, kind`,
				)
					.bind(from)
					.all()
					.catch(() => ({ results: [] }))
			: Promise.resolve({ results: [] }),
	]);
	// Not: hasAuth/hasDownloads yukarıda ayrı await ile alınır; aynı
	// destructuring içinde kullanılırsa TDZ hatası oluşur.

	for (const row of newUserRows.results || []) {
		const point = byDay.get(row.d);
		if (point) point.newUsers = Number(row.n) || 0;
	}
	for (const row of authRows.results || []) {
		const point = byDay.get(row.d);
		if (!point) continue;
		if (row.kind === 'login') {
			point.logins += Number(row.n) || 0;
			point.activeUsers = Math.max(point.activeUsers, Number(row.unique_users) || 0);
		}
		if (row.kind === 'register') point.registrations += Number(row.n) || 0;
	}
	for (const row of downloadRows.results || []) {
		const point = byDay.get(row.d);
		if (!point) continue;
		const count = Number(row.n) || 0;
		point.downloads += count;
		if (row.kind === 'site') point.downloadsSite += count;
		if (row.kind === 'launcher') point.downloadsLauncher += count;
	}

	const totals = days.reduce(
		(acc, point) => {
			acc.logins += point.logins;
			acc.registrations += point.registrations;
			acc.newUsers += point.newUsers;
			acc.downloads += point.downloads;
			acc.peakActiveUsers = Math.max(acc.peakActiveUsers, point.activeUsers);
			return acc;
		},
		{ logins: 0, registrations: 0, newUsers: 0, downloads: 0, peakActiveUsers: 0 },
	);

	return {
		view: 'trends',
		days: days.map(({ start, ...rest }) => rest),
		totals,
		meta: {
			days: 14,
			timezone: 'UTC',
			generatedAt: now,
			hasAuthEvents: hasAuth,
			hasDownloadEvents: hasDownloads,
		},
	};
}

export async function handleCommunityAdminGet(env, url, actor, roles) {
	const view = url.searchParams.get('view');
	if (view === 'notifications') return json(await getNotifications(env));
	if (view === 'badges') return json(await getBadges(env));
	if (view === 'maintenance') return json(await getMaintenance(env));
	if (view === 'roles') return json(await getRoles(env, roles));
	if (view === 'trends') return json(await getTrends(env));
	return null;
}

/* --------------------------------- POST --------------------------------- */

export async function handleCommunityAdminPost(request, env, body, actor, roles) {
	const action = String(body?.action || '');
	const now = nowSeconds();

	if (action === 'notification-create') {
		const guard = await stepUpGuard(request, env, actor.discord_id);
		if (guard) return guard;
		const title = cleanText(body.title, 121);
		const text = cleanText(body.body, 1001);
		if (title.length < 3) return json({ error: 'Başlık en az 3 karakter olmalı.' }, 400);
		if (title.length > 120) return json({ error: 'Başlık en fazla 120 karakter olabilir.' }, 400);
		if (!text) return json({ error: 'Bildirim metni gerekli.' }, 400);
		if (text.length > 1000) return json({ error: 'Bildirim metni en fazla 1000 karakter olabilir.' }, 400);
		const kind = NOTIFICATION_KINDS.includes(String(body.kind)) ? String(body.kind) : 'info';
		const linkCheck = cleanLink(body.link);
		if (linkCheck.error) return json({ error: linkCheck.error }, 400);
		let targetId = null;
		if (String(body.targetUserId ?? '').trim()) {
			const target = await resolveUser(env, body.targetUserId);
			if (!target) return json({ error: 'Hedef kullanıcı bulunamadı.' }, 404);
			targetId = target.discord_id;
		}
		const result = await env.DB.prepare(
			`INSERT INTO user_notifications (title, body, kind, link, target_user_id, created_by, created_at, active)
			 VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
		)
			.bind(title, text, kind, linkCheck.link, targetId, actor.discord_id, now)
			.run();
		const id = result.meta?.last_row_id || null;
		await audit(env, actor.discord_id, 'notification-create', targetId || 'all', title.slice(0, 120));
		return json({ ok: true, id });
	}

	if (action === 'notification-delete') {
		const guard = await stepUpGuard(request, env, actor.discord_id);
		if (guard) return guard;
		const id = Number(body.id);
		if (!Number.isInteger(id) || id <= 0) return json({ error: 'Bildirim belirtilmedi.' }, 400);
		const row = await env.DB.prepare(
			'SELECT id, title, active FROM user_notifications WHERE id = ?',
		)
			.bind(id)
			.first();
		if (!row || !row.active) return json({ error: 'Bildirim bulunamadı.' }, 404);
		await env.DB.prepare('UPDATE user_notifications SET active = 0 WHERE id = ?').bind(id).run();
		await audit(env, actor.discord_id, 'notification-delete', String(id), row.title);
		return json({ ok: true });
	}

	if (action === 'badge-grant' || action === 'badge-revoke') {
		const guard = await stepUpGuard(request, env, actor.discord_id);
		if (guard) return guard;
		const target = await resolveUser(env, body.userId);
		if (!target) return json({ error: 'Kullanıcı bulunamadı.' }, 404);
		const badgeId = String(body.badgeId ?? '').trim();
		if (!badgeMeta(badgeId)) return json({ error: 'Bilinmeyen rozet.' }, 400);
		if (action === 'badge-grant') {
			const result = await grantManualBadge(env, target.discord_id, badgeId, actor.discord_id, now);
			if (result.error) return json({ error: result.error }, 400);
			await audit(env, actor.discord_id, 'badge-grant', target.discord_id, badgeId);
			return json({ ok: true, already: Boolean(result.already) });
		}
		const result = await revokeBadge(env, target.discord_id, badgeId);
		if (result.error) return json({ error: result.error }, 400);
		await audit(env, actor.discord_id, 'badge-revoke', target.discord_id, badgeId);
		return json({ ok: true, removed: result.removed });
	}

	if (action === 'maintenance-set') {
		const guard = await stepUpGuard(request, env, actor.discord_id);
		if (guard) return guard;
		const enabled = Boolean(body.enabled);
		const rawMessage = cleanText(body.message, 301);
		if (rawMessage.length > 300) return json({ error: 'Bakım mesajı en fazla 300 karakter olabilir.' }, 400);
		const state = {
			enabled,
			message: rawMessage || (enabled ? 'Blockium kısa bir bakımda. Lütfen birazdan tekrar dene.' : ''),
			updatedAt: now,
			updatedBy: actor.discord_id,
		};
		await env.DB.prepare(
			`INSERT INTO system_state (key, value, updated_at) VALUES (?, ?, ?)
			 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
		)
			.bind(MAINTENANCE_KEY, JSON.stringify(state), now)
			.run();
		await audit(
			env,
			actor.discord_id,
			'maintenance-toggle',
			enabled ? 'on' : 'off',
			state.message.slice(0, 200) || null,
		);
		return json({ ok: true, maintenance: state });
	}

	return null;
}
