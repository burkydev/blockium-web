import {
	audit,
	badRequest,
	json,
	publicUser,
} from '../_lib/index.js';
import {
	normalizeUsername,
	outranksTarget,
	requireAdmin as requireAdminRole,
} from '../_lib/auth.js';
import { handleAdminExtGet, handleAdminExtPost } from '../_lib/admin-updates.js';
import { handleCommunityAdminGet, handleCommunityAdminPost } from '../_lib/admin-community.js';
import {
	addMemberRole,
	botConfigured,
	botIdentity,
	botRequest,
	DiscordError,
	guildRoles,
	guildSummary,
	readDiscordOk,
	readSetting,
	recordDiscordOk,
	removeMemberRole,
	resolveIds,
	sendChannelMessage,
	writeSetting,
} from '../_lib/discord-bot.js';
import { refreshGuildStatus } from '../_lib/discord.js';
import { parseJson, publicVip } from '../_lib/service.js';
import { buildAnalytics } from '../_lib/admin-analytics.js';

/**
 * Görünüm → izin ve eylem → izin haritaları. Her istek sunucuda oturum, rol ve
 * ilgili izin açısından yeniden denetlenir; istemcide gizlenen menü yalnızca
 * görsel kolaylıktır. `owner` tüm izinlere sahiptir.
 */
const VIEW_PERMISSIONS = Object.freeze({
	overview: 'dashboard',
	analytics: 'analytics',
	users: 'users',
	user: 'users',
	vip: 'vip',
	shop: 'shop',
	membership: 'membership',
	releases: 'releases',
	queue: 'content',
	announcements: 'content',
	news: 'content',
	servers: 'content',
	ingame: 'content',
	discord: 'content',
	settings: 'settings',
	capes: 'cosmetics',
	audit: 'audit',
	'site-updates': 'updates',
	'launcher-updates': 'updates',
	security: 'security',
	health: 'health',
	notifications: 'notifications',
	badges: 'badges',
	maintenance: 'maintenance',
	roles: 'roles',
	trends: 'dashboard',
});

const ACTION_PERMISSIONS = Object.freeze({
	ban: 'users',
	unban: 'users',
	'kill-sessions': 'users',
	bulk: 'users',
	'kill-user-tokens': 'users',
	announce: 'content',
	'delete-announcement': 'content',
	'save-news': 'content',
	'delete-news': 'content',
	'save-server': 'content',
	'delete-server': 'content',
	'queue-create': 'content',
	'queue-approve': 'content',
	'queue-cancel': 'content',
	'queue-send': 'content',
	'queue-delete': 'content',
	'save-settings': 'settings',
	'add-cape': 'cosmetics',
	'update-cape': 'cosmetics',
	'delete-cape': 'cosmetics',
	'save-release': 'releases',
	'publish-release': 'releases',
	'unpublish-release': 'releases',
	'delete-release': 'releases',
	'refresh-membership': 'membership',
	'vip-grant': 'vip',
	'vip-remove': 'vip',
	'vip-discord-role': 'vip',
	'shop-category-save': 'shop',
	'shop-category-delete': 'shop',
	'shop-product-save': 'shop',
	'shop-product-delete': 'shop',
	'site-release-init': 'updates',
	'site-release-part': 'updates',
	'site-release-finish': 'updates',
	'site-release-cancel': 'updates',
	'site-release-publish': 'updates',
	'site-release-delete': 'updates',
	'launcher-update-init': 'updates',
	'launcher-update-part': 'updates',
	'launcher-update-finish': 'updates',
	'launcher-update-publish': 'updates',
	'launcher-update-cancel': 'updates',
	'launcher-update-delete': 'updates',
	'mfa-setup': 'security',
	'mfa-enable': 'security',
	'mfa-disable': 'security',
	'mfa-stepup': 'security',
	'role-grant': 'roles',
	'role-revoke': 'roles',
	'notification-create': 'notifications',
	'notification-delete': 'notifications',
	'badge-grant': 'badges',
	'badge-revoke': 'badges',
	'maintenance-set': 'maintenance',
});

/** Admin guard: every route below re-checks the session, role and permission. */
async function requireAdmin(request, env, options = {}) {
	const guard = await requireAdminRole(request, env, options);
	if (guard.error) return guard;
	return { user: guard.user, roles: guard.roles, permissions: guard.permissions };
}

const CACHE_STALE_SECONDS = 300;
const MAX_BULK = 100;

function nowSeconds() {
	return Math.floor(Date.now() / 1000);
}

/** Reads width/height straight from a PNG's IHDR chunk. */
function pngSize(bytes) {
	if (bytes.byteLength < 24) return null;
	const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
	for (let i = 0; i < signature.length; i++) {
		if (bytes[i] !== signature[i]) return null;
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const width = view.getUint32(16);
	const height = view.getUint32(20);
	if (!width || !height) return null;
	return { width, height };
}

/** Reads width/height from a JPEG's SOF marker. */
function jpegSize(bytes) {
	if (bytes.byteLength < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
	let i = 2;
	while (i + 9 < bytes.byteLength) {
		if (bytes[i] !== 0xff) {
			i++;
			continue;
		}
		const marker = bytes[i + 1];
		if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
			i += 2;
			continue;
		}
		if (marker === 0xd9 || marker === 0xda) break;
		const length = (bytes[i + 2] << 8) | bytes[i + 3];
		if (length < 2) break;
		const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
		if (isSof) {
			const height = (bytes[i + 5] << 8) | bytes[i + 6];
			const width = (bytes[i + 7] << 8) | bytes[i + 8];
			if (!width || !height) return null;
			return { width, height };
		}
		i += 2 + length;
	}
	return null;
}

/** Telefon tarayıcısından kaydedilen WebP görselleri için boyut okur. */
function webpSize(bytes) {
	if (bytes.byteLength < 30) return null;
	const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
	const webp = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
	if (riff !== 'RIFF' || webp !== 'WEBP') return null;
	const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (chunk === 'VP8X') {
		const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
		const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
		return width && height ? { width, height } : null;
	}
	if (chunk === 'VP8 ') {
		const width = view.getUint16(26, true) & 0x3fff;
		const height = view.getUint16(28, true) & 0x3fff;
		return width && height ? { width, height } : null;
	}
	if (chunk === 'VP8L') {
		const b0 = bytes[21];
		const b1 = bytes[22];
		const b2 = bytes[23];
		const b3 = bytes[24];
		const width = 1 + (((b1 & 0x3f) << 8) | b0);
		const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
		return width && height ? { width, height } : null;
	}
	return null;
}

/** Decodes a data URL image and returns bytes + size + mime, or an error string. */
function decodeImageDataUrl(dataUrl, maxBytes = 700 * 1024) {
	const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
	if (!match) return { error: 'Görsel PNG, JPG veya WebP olmalı.' };
	let binary;
	try {
		binary = Uint8Array.from(atob(match[2]), (char) => char.charCodeAt(0));
	} catch {
		return { error: 'Görsel okunamadı.' };
	}
	if (binary.byteLength === 0 || binary.byteLength > maxBytes) {
		return { error: 'Görsel boyutu 700 KB üstüne çıkamaz.' };
	}
	const kind = match[1] === 'jpg' ? 'jpeg' : match[1];
	let size = null;
	if (kind === 'png') size = pngSize(binary);
	else if (kind === 'jpeg') size = jpegSize(binary);
	else size = webpSize(binary);
	if (!size) return { error: 'Görsel geçerli bir resim dosyası değil.' };
	return { binary, mime: `image/${kind}`, width: size.width, height: size.height };
}

/** Parses a TL price ("49,90" veya 49.9) into a non-negative number, or NaN. */
function parsePrice(value) {
	if (value === null || value === undefined) return null;
	const raw = String(value).trim().replace(',', '.');
	if (!raw) return null;
	const number = Number(raw);
	if (!Number.isFinite(number) || number < 0 || number > 1000000) return NaN;
	return Math.round(number * 100) / 100;
}

/**
 * Clamps a crop rectangle to the texture. The crop keeps whatever aspect the
 * editor produced; the drawing side fits it into the 10:16 cape frame without
 * stretching, so nothing gets cut off.
 */
function normalizeCrop(body, texWidth, texHeight) {
	const pick = (keys) => {
		for (const key of keys) {
			const value = Number(body[key]);
			if (Number.isFinite(value)) return value;
		}
		return undefined;
	};

	const classic = texWidth === 64 && texHeight === 32;
	const fallbackWidth = classic ? 10 : texWidth;
	const fallbackHeight = classic ? 16 : texHeight;

	const rawWidth = pick(['w', 'cropW', 'crop_w']);
	const rawHeight = pick(['h', 'cropH', 'crop_h']);
	const width = Math.min(
		texWidth,
		Math.max(1, rawWidth !== undefined && rawWidth >= 1 ? rawWidth : fallbackWidth),
	);
	const height = Math.min(
		texHeight,
		Math.max(1, rawHeight !== undefined && rawHeight >= 1 ? rawHeight : fallbackHeight),
	);

	const rawX = pick(['x', 'cropX', 'crop_x']);
	const rawY = pick(['y', 'cropY', 'crop_y']);
	const x = rawX !== undefined ? rawX : classic ? 1 : (texWidth - width) / 2;
	const y = rawY !== undefined ? rawY : classic ? 1 : (texHeight - height) / 2;

	return {
		x: Math.min(Math.max(0, x), texWidth - width),
		y: Math.min(Math.max(0, y), texHeight - height),
		w: width,
		h: height,
	};
}

function text(value, max = 500) {
	return String(value ?? '').trim().slice(0, max);
}

function discordId(value) {
	const id = String(value ?? '').trim();
	return /^\d{15,25}$/.test(id) ? id : null;
}

/** Discord ID or a site username/password account ID (`local:<hex>`). */
function accountId(value) {
	const id = String(value ?? '').trim();
	if (/^\d{15,25}$/.test(id)) return id;
	if (/^local:[a-f0-9]{8,64}$/i.test(id)) return id.toLowerCase();
	return null;
}

function isDiscordAccount(id) {
	return /^\d{15,25}$/.test(String(id ?? ''));
}

/**
 * Kullanıcı adıyla kayıtlı (kullanıcı adı + şifre ya da Discord) site hesabını
 * bulur. Önce normalize edilmiş kullanıcı adı, ardından görünen ad eşleşmesi
 * denenir; böylece `local:...` hesaplarına VIP vermek için Discord ID gerekmez.
 */
async function findSiteAccountByQuery(env, raw) {
	const query = text(raw, 60).replace(/^@/, '');
	if (!query) return null;
	const byUsername = await env.DB.prepare(
		`SELECT u.discord_id, u.username, u.provider
		 FROM auth_credentials c JOIN users u ON u.discord_id = c.user_id
		 WHERE c.username_norm = ? LIMIT 1`,
	)
		.bind(normalizeUsername(query))
		.first();
	if (byUsername) return byUsername;
	return (
		(await env.DB.prepare(
			'SELECT discord_id, username, provider FROM users WHERE username = ? COLLATE NOCASE OR global_name = ? COLLATE NOCASE ORDER BY last_login_at DESC LIMIT 1',
		)
			.bind(query, query)
			.first()) || null
	);
}

function lines(value, max = 40, itemMax = 300) {
	if (Array.isArray(value)) {
		return value.map((row) => text(row, itemMax)).filter(Boolean).slice(0, max);
	}
	return String(value ?? '')
		.split(/\r?\n/)
		.map((row) => text(row, itemMax))
		.filter(Boolean)
		.slice(0, max);
}

function intOrNull(value, min = 0, max = Number.MAX_SAFE_INTEGER) {
	if (value === null || value === undefined || value === '') return null;
	const number = Number(value);
	if (!Number.isFinite(number)) return null;
	return Math.min(Math.max(Math.floor(number), min), max);
}

function isoOrNull(value) {
	if (!value) return null;
	const parsed = Date.parse(String(value));
	if (Number.isNaN(parsed)) return null;
	return Math.floor(parsed / 1000);
}

function humanError(error) {
	if (error instanceof DiscordError) {
		if (error.status === 401) return 'Bot tokeni geçersiz (401). Cloudflare secret’ını yenile.';
		if (error.status === 403) return 'Botun bu işlem için yetkisi yok (403).';
		if (error.status === 404) return 'Discord kaydı bulunamadı (404).';
		if (error.code === 'not_configured') return 'Discord bot tokeni tanımlı değil.';
		return `${error.message} (${error.status || 'ağ'})`;
	}
	return String(error).slice(0, 300);
}

/* ------------------------------------------------------------------ */
/*  GET                                                               */
/* ------------------------------------------------------------------ */

export async function onRequestGet({ request, env }) {
	const url = new URL(request.url);
	const view = url.searchParams.get('view') || 'overview';
	const permission = VIEW_PERMISSIONS[view];
	const guard = await requireAdmin(request, env, permission ? { permission } : {});
	if (guard.error) return guard.error;

	const ext = await handleAdminExtGet(env, url, guard.user.discord_id, request);
	if (ext) return ext;

	const community = await handleCommunityAdminGet(env, url, guard.user, guard.roles || new Set());
	if (community) return community;

	if (view === 'analytics') {
		return json(await buildAnalytics(env, url));
	}

	if (view === 'announcements') {
		const { results } = await env.DB.prepare(
			'SELECT id, title, body, created_by, created_at FROM announcements ORDER BY created_at DESC LIMIT 50',
		).all();
		return json({ view, announcements: results || [] });
	}

	if (view === 'news') {
		const { results } = await env.DB.prepare(
			`SELECT id, title, body, badge, published, created_by, created_at
			 FROM launcher_news ORDER BY created_at DESC LIMIT 100`,
		).all();
		return json({
			view,
			news: (results || []).map((row) => ({
				id: row.id,
				title: row.title,
				body: row.body,
				badge: row.badge || null,
				published: Boolean(row.published),
				createdBy: row.created_by || null,
				createdAt: row.created_at,
			})),
		});
	}

	if (view === 'servers' || view === 'ingame') {
		const onlyIngame = view === 'ingame';
		const { results } = await env.DB.prepare(
			`SELECT id, name, address, description, icon_url, tag, sort_order, ingame, published, expires_at, created_at
			 FROM launcher_servers
			 ${onlyIngame ? 'WHERE ingame = 1' : ''}
			 ORDER BY ingame DESC, sort_order ASC, created_at DESC LIMIT 100`,
		).all();
		// Sponsor sayaçları: tıklama toplamı ve benzersiz kişi (visitor_hash).
		// Tablo henüz yoksa (eski migration) sunucular yine de listelenir.
		const totalsByKey = new Map();
		const uniquesByKey = new Map();
		let hasEvents = true;
		try {
			const [totals, uniques] = await Promise.all([
				env.DB.prepare(
					`SELECT server_id, kind, source, COUNT(*) AS n FROM server_events
					 GROUP BY server_id, kind, source`,
				).all(),
				env.DB.prepare(
					`SELECT server_id, kind, COUNT(DISTINCT visitor_hash) AS uniq FROM server_events
					 GROUP BY server_id, kind`,
				).all(),
			]);
			for (const row of totals.results || []) {
				totalsByKey.set(`${row.server_id}:${row.kind}:${row.source}`, Number(row.n) || 0);
			}
			for (const row of uniques.results || []) {
				uniquesByKey.set(`${row.server_id}:${row.kind}`, Number(row.uniq) || 0);
			}
		} catch {
			hasEvents = false;
		}
		const serverStats = (id) => {
			if (!hasEvents) {
				return {
					copiesSite: 0,
					copiesLauncher: 0,
					copiesTotal: 0,
					uniqueCopiers: 0,
					joinClicks: 0,
					joinLauncher: 0,
					uniqueJoiners: 0,
				};
			}
			const copiesSite = totalsByKey.get(`${id}:copy:site`) || 0;
			const copiesLauncher = totalsByKey.get(`${id}:copy:launcher`) || 0;
			const joinClicks = totalsByKey.get(`${id}:join:site`) || 0;
			const joinLauncher = totalsByKey.get(`${id}:join:launcher`) || 0;
			return {
				copiesSite,
				copiesLauncher,
				copiesTotal: copiesSite + copiesLauncher,
				uniqueCopiers: uniquesByKey.get(`${id}:copy`) || 0,
				joinClicks: joinClicks + joinLauncher,
				joinLauncher,
				uniqueJoiners: uniquesByKey.get(`${id}:join`) || 0,
			};
		};
		return json({
			view,
			servers: (results || []).map((row) => ({
				id: row.id,
				name: row.name,
				address: row.address,
				description: row.description || null,
				iconUrl: row.icon_url || null,
				tag: row.tag || null,
				sortOrder: row.sort_order ?? 0,
				ingame: Boolean(row.ingame),
				published: Boolean(row.published),
				expiresAt: row.expires_at ?? null,
				createdAt: row.created_at,
				stats: serverStats(row.id),
			})),
		});
	}

	if (view === 'capes') {
		const { results } = await env.DB.prepare(
			`SELECT c.id, c.name, c.created_at, c.tex_width, c.tex_height,
			        c.crop_x, c.crop_y, c.crop_w, c.crop_h,
			        (SELECT COUNT(*) FROM user_capes u WHERE u.cape_id = c.id) AS equipped_count
			 FROM capes c WHERE c.active = 1 ORDER BY c.created_at DESC LIMIT 100`,
		).all();
		return json({ view, capes: results || [] });
	}

	if (view === 'users') {
		const search = (url.searchParams.get('q') || '').trim();
		const now = nowSeconds();
		const base = `SELECT u.discord_id, u.username, u.global_name, u.avatar, u.created_at, u.last_login_at,
		                u.banned, u.ban_reason,
		                (SELECT COUNT(*) FROM sessions s WHERE s.discord_id = u.discord_id AND s.expires_at > ?) AS session_count,
		                (SELECT COUNT(*) FROM launcher_tokens t WHERE t.discord_id = u.discord_id AND t.expires_at > ?) AS token_count,
		                (SELECT COUNT(*) FROM vip_memberships v WHERE v.discord_id = u.discord_id AND v.active = 1
		                   AND (v.lifetime = 1 OR v.expires_at > ?)) AS vip_active,
		                (SELECT m.member FROM discord_membership m WHERE m.discord_id = u.discord_id) AS member
		         FROM users u`;
		const filter = search
			? ' WHERE u.username LIKE ? OR u.global_name LIKE ? OR u.discord_id = ?'
			: '';
		const order = ' ORDER BY u.last_login_at DESC LIMIT 100';

		const statement = search
			? env.DB.prepare(base + filter + order).bind(now, now, now, `%${search}%`, `%${search}%`, search)
			: env.DB.prepare(base + order).bind(now, now, now);

		const { results } = await statement.all();
		return json({
			view,
			users: (results || []).map((row) => ({
				...publicUser(row),
				lastLoginAt: row.last_login_at,
				sessions: row.session_count ?? 0,
				tokens: row.token_count ?? 0,
				vip: Boolean(row.vip_active),
				member: row.member === null || row.member === undefined ? null : Boolean(row.member),
			})),
		});
	}

	if (view === 'user') {
		const id = accountId(url.searchParams.get('id'));
		if (!id) return badRequest('Geçersiz kullanıcı.');

		const now = nowSeconds();
		const [account, sessions, tokens, cape, vip, membership, link, history, counts] = await env.DB.batch([
			env.DB.prepare('SELECT * FROM users WHERE discord_id = ?').bind(id),
			env.DB.prepare(
				`SELECT created_at, expires_at, user_agent, ip_country FROM sessions
				 WHERE discord_id = ? ORDER BY created_at DESC LIMIT 20`,
			).bind(id),
			env.DB.prepare(
				`SELECT created_at, expires_at, last_used_at FROM launcher_tokens
				 WHERE discord_id = ? ORDER BY created_at DESC LIMIT 20`,
			).bind(id),
			env.DB.prepare(
				`SELECT c.id, c.name FROM user_capes uc JOIN capes c ON c.id = uc.cape_id WHERE uc.discord_id = ?`,
			).bind(id),
			env.DB.prepare('SELECT * FROM vip_memberships WHERE discord_id = ?').bind(id),
			env.DB.prepare('SELECT * FROM discord_membership WHERE discord_id = ?').bind(id),
			env.DB.prepare('SELECT blockium_id, linked_at FROM discord_links WHERE discord_id = ?').bind(id),
			env.DB.prepare(
				`SELECT id, actor_discord_id, action, target, detail, created_at FROM audit_log
				 WHERE target = ? OR actor_discord_id = ? ORDER BY created_at DESC LIMIT 40`,
			).bind(id, id),
			env.DB.prepare(
				`SELECT
				   (SELECT COUNT(*) FROM sessions WHERE discord_id = ? AND expires_at > ?) AS sessions,
				   (SELECT COUNT(*) FROM launcher_tokens WHERE discord_id = ? AND expires_at > ?) AS tokens,
				   (SELECT COUNT(*) FROM audit_log WHERE target = ? OR actor_discord_id = ?) AS audit_count`,
			).bind(id, now, id, now, id, id),
		]);

		const row = account.results?.[0];
		if (!row) return json({ error: 'Kullanıcı bulunamadı.' }, 404);

		const membershipRow = membership.results?.[0] ?? null;
		return json({
			view,
			user: {
				...publicUser(row),
				lastLoginAt: row.last_login_at,
				banReason: row.ban_reason || null,
			},
			counts: counts.results?.[0] ?? { sessions: 0, tokens: 0, audit_count: 0 },
			sessions: (sessions.results || []).map((s) => ({
				createdAt: s.created_at,
				expiresAt: s.expires_at,
				userAgent: s.user_agent || null,
				country: s.ip_country || null,
				active: s.expires_at > now,
			})),
			tokens: (tokens.results || []).map((t) => ({
				createdAt: t.created_at,
				expiresAt: t.expires_at,
				lastUsedAt: t.last_used_at || null,
				active: t.expires_at > now,
			})),
			cape: cape.results?.[0] ? { id: cape.results[0].id, name: cape.results[0].name } : null,
			vip: vip.results?.[0] ? publicVip(vip.results[0]) : null,
			membership: membershipRow
				? {
						member: Boolean(membershipRow.member),
						role: Boolean(membershipRow.role),
						pending: Boolean(membershipRow.pending),
						reason: membershipRow.reason,
						checkedAt: membershipRow.checked_at,
						stale: now - membershipRow.checked_at > CACHE_STALE_SECONDS,
					}
				: null,
			link: link.results?.[0] ? { blockiumId: link.results[0].blockium_id, linkedAt: link.results[0].linked_at } : null,
			history: history.results || [],
		});
	}

	if (view === 'releases') {
		const { results } = await env.DB.prepare(
			`SELECT version, released_at, download_url, sha256, size_bytes, notes, added, fixed, published, signature
			 FROM launcher_releases ORDER BY released_at DESC LIMIT 100`,
		).all();
		return json({
			view,
			releases: (results || []).map((row) => ({
				version: row.version,
				releasedAt: row.released_at,
				downloadUrl: row.download_url,
				sha256: row.sha256 || null,
				sizeBytes: row.size_bytes ?? null,
				signature: row.signature || null,
				notes: parseJson(row.notes, []) || [],
				added: parseJson(row.added, []) || [],
				fixed: parseJson(row.fixed, []) || [],
				published: Boolean(row.published),
			})),
		});
	}

	if (view === 'membership') {
		const now = nowSeconds();
		const { results } = await env.DB.prepare(
			`SELECT m.discord_id, m.member, m.role, m.pending, m.reason, m.checked_at,
			        u.username, u.global_name, u.avatar
			 FROM discord_membership m LEFT JOIN users u ON u.discord_id = m.discord_id
			 ORDER BY m.member ASC, m.checked_at ASC LIMIT 300`,
		).all();

		// Son 30 günde giriş yapıp hiç üyelik kontrolünden geçmemiş hesaplar,
		// "kapıda takılan" adayların ikinci kaynağıdır.
		const unchecked = await env.DB.prepare(
			`SELECT u.discord_id, u.username, u.global_name, u.avatar, u.last_login_at
			 FROM users u LEFT JOIN discord_membership m ON m.discord_id = u.discord_id
			 WHERE m.discord_id IS NULL AND u.last_login_at > ?
			 ORDER BY u.last_login_at DESC LIMIT 50`,
		)
			.bind(now - 30 * 86400)
			.all();

		return json({
			view,
			staleSeconds: CACHE_STALE_SECONDS,
			rows: (results || []).map((row) => ({
				id: row.discord_id,
				username: row.username,
				globalName: row.global_name,
				avatarUrl: avatarFor(row.discord_id, row.avatar),
				member: Boolean(row.member),
				role: Boolean(row.role),
				pending: Boolean(row.pending),
				reason: row.reason,
				checkedAt: row.checked_at,
				stale: now - row.checked_at > CACHE_STALE_SECONDS,
			})),
			unchecked: (unchecked.results || []).map((row) => ({
				id: row.discord_id,
				username: row.username,
				globalName: row.global_name,
				avatarUrl: avatarFor(row.discord_id, row.avatar),
				lastLoginAt: row.last_login_at,
			})),
		});
	}

	if (view === 'vip') {
		const now = nowSeconds();
		const { results } = await env.DB.prepare(
			`SELECT v.*, u.username, u.global_name, u.avatar
			 FROM vip_memberships v LEFT JOIN users u ON u.discord_id = v.discord_id
			 ORDER BY v.active DESC, v.updated_at DESC LIMIT 200`,
		).all();

		const ids = await resolveIds(env);
		return json({
			view,
			roles: { vipRoleId: ids.vipRoleId, memberRoleId: ids.memberRoleId, guildId: ids.guildId },
			entries: (results || []).map((row) => {
				const expired = !row.lifetime && row.expires_at !== null && row.expires_at <= now;
				const remaining = row.lifetime
					? null
					: Math.max(Math.ceil(((row.expires_at ?? now) - now) / 86400), 0);
				return {
					...publicVip(row),
					username: row.username,
					globalName: row.global_name,
					avatarUrl: avatarFor(row.discord_id, row.avatar),
					accountMissing: !row.username,
					expired,
					remainingDays: remaining,
					updatedAt: row.updated_at,
				};
			}),
		});
	}

	if (view === 'shop') {
		const [categories, products] = await env.DB.batch([
			env.DB.prepare(
				`SELECT c.id, c.name, c.sort_order, c.created_at,
				        (SELECT COUNT(*) FROM shop_products p WHERE p.category_id = c.id) AS product_count
				 FROM shop_categories c ORDER BY c.sort_order ASC, c.id ASC LIMIT 100`,
			),
			env.DB.prepare(
				`SELECT id, category_id, name, description, badge, price, sale_price,
				        sort_order, active, image_width, image_height, created_at, updated_at
				 FROM shop_products ORDER BY sort_order ASC, created_at DESC LIMIT 200`,
			),
		]);
		return json({
			view,
			categories: (categories.results || []).map((row) => ({
				id: row.id,
				name: row.name,
				sortOrder: row.sort_order ?? 0,
				productCount: row.product_count ?? 0,
				createdAt: row.created_at,
			})),
			products: (products.results || []).map((row) => ({
				id: row.id,
				categoryId: row.category_id,
				name: row.name,
				description: row.description || null,
				badge: row.badge || null,
				price: Number(row.price) || 0,
				salePrice: row.sale_price === null || row.sale_price === undefined ? null : Number(row.sale_price),
				sortOrder: row.sort_order ?? 0,
				active: Boolean(row.active),
				width: row.image_width ?? null,
				height: row.image_height ?? null,
				createdAt: row.created_at,
				updatedAt: row.updated_at,
			})),
		});
	}

	if (view === 'audit') {
		const actor = accountId(url.searchParams.get('actor')) || null;
		const action = text(url.searchParams.get('action'), 64) || null;
		const target = text(url.searchParams.get('target'), 64) || null;
		const from = intOrNull(url.searchParams.get('from'));
		const to = intOrNull(url.searchParams.get('to'));
		const limit = Math.min(intOrNull(url.searchParams.get('limit')) || 100, 300);

		const where = [];
		const binds = [];
		if (actor) {
			where.push('a.actor_discord_id = ?');
			binds.push(actor);
		}
		if (action) {
			where.push('a.action = ?');
			binds.push(action);
		}
		if (target) {
			where.push('(a.target = ? OR a.target LIKE ?)');
			binds.push(target, `%${target}%`);
		}
		if (from !== null) {
			where.push('a.created_at >= ?');
			binds.push(from);
		}
		if (to !== null) {
			where.push('a.created_at <= ?');
			binds.push(to);
		}

		const sql = `SELECT a.id, a.actor_discord_id, a.action, a.target, a.detail, a.created_at,
		                    u.global_name AS actor_global_name, u.username AS actor_username
		             FROM audit_log a LEFT JOIN users u ON u.discord_id = a.actor_discord_id
		             ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
		             ORDER BY a.created_at DESC LIMIT ?`;

		const [{ results }, actions] = await Promise.all([
			env.DB.prepare(sql).bind(...binds, limit).all(),
			env.DB.prepare('SELECT DISTINCT action FROM audit_log ORDER BY action').all(),
		]);

		return json({
			view,
			entries: results || [],
			actions: (actions.results || []).map((row) => row.action).filter(Boolean),
			filters: { actor, action, target, from, to, limit },
		});
	}

	if (view === 'queue') {
		const ids = await resolveIds(env);
		const { results } = await env.DB.prepare(
			`SELECT id, kind, title, body, fields, url, version, published_at, ends_at,
			        sent, cancelled, approved, created_by, sent_at, sent_by, error
			 FROM discord_announcements ORDER BY published_at DESC LIMIT 100`,
		).all();
		return json({
			view,
			channelId: ids.announceChannelId || null,
			items: (results || []).map((row) => {
				// Durum: gönderildi > iptal > onaylandı > onay bekliyor
				const status = row.sent
					? 'sent'
					: row.cancelled
						? 'cancelled'
						: row.approved
							? 'approved'
							: 'pending';
				return {
					id: row.id,
					kind: row.kind,
					title: row.title,
					body: row.body,
					fields: parseJson(row.fields, []) || [],
					url: row.url || null,
					version: row.version || null,
					publishedAt: row.published_at,
					endsAt: row.ends_at ?? null,
					sent: Boolean(row.sent),
					cancelled: Boolean(row.cancelled),
					approved: Boolean(row.approved),
					status,
					createdBy: row.created_by || null,
					sentAt: row.sent_at ?? null,
					sentBy: row.sent_by || null,
					error: row.error || null,
				};
			}),
		});
	}

	if (view === 'health') {
		const now = nowSeconds();
		const bot = await botIdentity(env).catch((error) => ({ error: humanError(error) }));
		const ids = await resolveIds(env);
		const db = await env.DB.prepare(
			`SELECT
			   (SELECT COUNT(*) FROM users) AS users,
			   (SELECT COUNT(*) FROM sessions WHERE expires_at > ?) AS sessions,
			   (SELECT COUNT(*) FROM sessions WHERE expires_at > ?) AS active_sessions,
			   (SELECT COUNT(*) FROM launcher_tokens WHERE expires_at > ?) AS active_tokens,
			   (SELECT COUNT(*) FROM vip_memberships WHERE active = 1 AND (lifetime = 1 OR expires_at > ?)) AS vip,
			   (SELECT COUNT(*) FROM vip_memberships WHERE active = 1 AND (lifetime = 1 OR expires_at > ?)) AS vip_active,
			   (SELECT COUNT(*) FROM capes WHERE active = 1) AS capes,
			   (SELECT COUNT(*) FROM discord_membership) AS membership_rows,
			   (SELECT COUNT(*) FROM discord_membership WHERE checked_at < ?) AS membership_stale,
			   (SELECT COUNT(*) FROM discord_announcements WHERE approved = 0 AND cancelled = 0 AND sent = 0) AS queue_pending`,
		)
			.bind(now, now, now, now, now, now - CACHE_STALE_SECONDS)
			.first();

		// Tahmini veritabanı boyutu (sayfa sayısı × sayfa boyutu); alınamazsa 0.
		let estimatedBytes = 0;
		try {
			const [pages, size] = await env.DB.batch([
				env.DB.prepare('PRAGMA page_count'),
				env.DB.prepare('PRAGMA page_size'),
			]);
			estimatedBytes =
				Number(pages.results?.[0]?.page_count ?? 0) * Number(size.results?.[0]?.page_size ?? 0);
		} catch {
			estimatedBytes = 0;
		}

		const tokenOk = botConfigured(env);
		const lastOk = await readDiscordOk(env);
		const config = {
			guildId: ids.guildId || null,
			memberRoleId: ids.memberRoleId || null,
			vipRoleId: ids.vipRoleId || null,
			announceChannelId: ids.announceChannelId || null,
		};
		const stats = {
			estimatedBytes,
			active_sessions: db?.active_sessions ?? 0,
			active_tokens: db?.active_tokens ?? 0,
			users: db?.users ?? 0,
			vip_active: db?.vip_active ?? 0,
			membership_rows: db?.membership_rows ?? 0,
			membership_stale: db?.membership_stale ?? 0,
			queue_pending: db?.queue_pending ?? 0,
			capes: db?.capes ?? 0,
		};
		const checks = {
			token: {
				ok: tokenOk,
				message: tokenOk ? (bot?.username ? `Bot: ${bot.username}` : 'Bot tokeni tanımlı') : 'Bot tokeni eksik',
			},
			guild: { ok: Boolean(config.guildId), message: config.guildId || 'Sunucu ID tanımlı değil' },
			memberRole: { ok: Boolean(config.memberRoleId), message: config.memberRoleId || 'Üye rolü tanımlı değil' },
			vipRole: { ok: Boolean(config.vipRoleId), message: config.vipRoleId || 'VIP rolü ayarlanmadı' },
			channel: {
				ok: Boolean(config.announceChannelId),
				message: config.announceChannelId || 'Duyuru kanalı ayarlanmadı',
			},
		};

		return json({
			view,
			botConfigured: tokenOk,
			bot,
			ids,
			guild: bot?.id ? await guildSummary(env, ids.guildId).catch((error) => ({ error: humanError(error) })) : null,
			discordOk: lastOk,
			settings: { channelId: ids.announceChannelId || null },
			db: db || {},
			checks,
			stats,
			lastOk,
			config,
			meta: {
				time: now,
				environment: env.ENVIRONMENT || 'production',
			},
		});
	}

	if (view === 'overview') {
		const now = nowSeconds();
		const [batch, ids, lastOk] = await Promise.all([
			env.DB.batch([
				env.DB.prepare(
					`SELECT
					   (SELECT COUNT(*) FROM users) AS users,
					   (SELECT COUNT(*) FROM sessions WHERE expires_at > ?) AS sessions,
					   (SELECT COUNT(*) FROM sessions WHERE expires_at > ?) AS activeSessions,
					   (SELECT COUNT(*) FROM launcher_tokens WHERE expires_at > ?) AS tokens,
					   (SELECT COUNT(*) FROM launcher_tokens WHERE expires_at > ?) AS activeTokens,
					   (SELECT COUNT(*) FROM users WHERE banned = 1) AS banned,
					   (SELECT COUNT(*) FROM announcements WHERE published = 1) AS announcements,
					   (SELECT COUNT(*) FROM capes WHERE active = 1) AS capes,
					   (SELECT COUNT(*) FROM discord_announcements WHERE approved = 0 AND cancelled = 0 AND sent = 0) AS queue,
					   (SELECT COUNT(*) FROM vip_memberships WHERE active = 1 AND (lifetime = 1 OR expires_at > ?)) AS vip,
					   (SELECT COUNT(*) FROM users WHERE created_at > ?) AS new_users,
					   (SELECT COUNT(*) FROM users WHERE created_at > ?) AS newThisWeek`,
				).bind(now, now, now, now, now, now - 30 * 86400, now - 7 * 86400),
				env.DB.prepare(
					`SELECT strftime('%Y-%m', created_at, 'unixepoch') AS month, COUNT(*) AS count
					 FROM users WHERE created_at > ? GROUP BY month ORDER BY month ASC`,
				).bind(now - 365 * 86400),
				env.DB.prepare(
					`SELECT a.id, a.actor_discord_id, a.action, a.target, a.detail, a.created_at,
					        u.username, u.global_name
					 FROM audit_log a LEFT JOIN users u ON u.discord_id = a.actor_discord_id
					 ORDER BY a.created_at DESC LIMIT 12`,
				),
				env.DB.prepare(
					'SELECT discord_id, username, global_name, avatar, last_login_at FROM users ORDER BY last_login_at DESC LIMIT 8',
				),
			]),
			resolveIds(env).catch(() => ({})),
			readDiscordOk(env).catch(() => null),
		]);
		const [stats, activity, feed, recent] = batch || [];

		return json({
			view,
			viewer: publicUser(guard.user),
			stats: stats.results?.[0] ?? {},
			health: {
				bot: botConfigured(env),
				guild: Boolean(ids?.guildId),
				lastOk: lastOk || null,
			},
			activity: activity.results || [],
			feed: feed.results || [],
			recent: (recent.results || []).map((row) => ({
				id: row.discord_id,
				username: row.username,
				globalName: row.global_name,
				avatarUrl: avatarFor(row.discord_id, row.avatar),
				lastLoginAt: row.last_login_at,
			})),
		});
	}

	if (view === 'settings') {
		const ids = await resolveIds(env);
		return json({ view, settings: ids });
	}

	if (view === 'discord') {
		const ids = await resolveIds(env);
		if (!botConfigured(env)) return json({ view, members: [], error: 'Discord bot tokeni tanımlı değil.' });
		const list = await botRequest(env, `/guilds/${ids.guildId}/members?limit=100`).catch((error) => ({
			error: humanError(error),
		}));
		const members = Array.isArray(list)
			? list.map((member) => ({
					id: member.user?.id || null,
					username: member.user?.username || null,
					globalName: member.user?.global_name || null,
					avatar: member.user?.avatar || null,
					joinedAt: member.joined_at ? Math.floor(Date.parse(member.joined_at) / 1000) : null,
				}))
			: [];
		return json({ view, members, error: list?.error || null });
	}

	return badRequest('Bilinmeyen görünüm.');
}

function avatarFor(id, avatar) {
	if (!avatar) return null;
	const animated = avatar.startsWith('a_');
	return `https://cdn.discordapp.com/avatars/${id}/${avatar}.${animated ? 'gif' : 'png'}?size=64`;
}

/* ------------------------------------------------------------------ */
/*  POST                                                              */
/* ------------------------------------------------------------------ */

export async function onRequestPost({ request, env }) {
	const body = await request.json().catch(() => null);
	if (!body?.action) {
		const base = await requireAdmin(request, env);
		if (base.error) return base.error;
		return badRequest('Eylem belirtilmedi.');
	}
	const permission = ACTION_PERMISSIONS[String(body.action)];
	const guard = await requireAdmin(request, env, permission ? { permission } : {});
	if (guard.error) return guard.error;

	const actorId = guard.user.discord_id;

	const ext = await handleAdminExtPost(request, env, body, guard.user, guard.roles || new Set());
	if (ext) return ext;

	const community = await handleCommunityAdminPost(
		request,
		env,
		body,
		guard.user,
		guard.roles || new Set(),
	);
	if (community) return community;

	/* --- kullanıcı: tekli --- */

	if (body.action === 'ban' || body.action === 'unban') {
		const target = accountId(body.discordId);
		if (!target) return badRequest('Hedef kullanıcı yok.');
		if (!(await outranksTarget(env, guard.roles || new Set(), target))) {
			return json({ error: 'Eşit veya daha üst yetkideki bir hesaba işlem yapamazsın.' }, 403);
		}

		const banned = body.action === 'ban' ? 1 : 0;
		const reason = body.action === 'ban' ? text(body.reason, 300) : null;

		await env.DB.prepare('UPDATE users SET banned = ?, ban_reason = ? WHERE discord_id = ?')
			.bind(banned, reason, target)
			.run();

		if (banned) {
			await env.DB.batch([
				env.DB.prepare('DELETE FROM sessions WHERE discord_id = ?').bind(target),
				env.DB.prepare('DELETE FROM launcher_tokens WHERE discord_id = ?').bind(target),
			]);
		}

		await audit(env, actorId, body.action, target, reason);
		return json({ ok: true });
	}

	if (body.action === 'kill-sessions') {
		const target = accountId(body.discordId);
		if (!target) return badRequest('Hedef kullanıcı yok.');
		if (!(await outranksTarget(env, guard.roles || new Set(), target))) {
			return json({ error: 'Eşit veya daha üst yetkideki bir hesaba işlem yapamazsın.' }, 403);
		}

		const result = await env.DB.prepare('DELETE FROM sessions WHERE discord_id = ?').bind(target).run();
		await audit(env, actorId, 'kill-sessions', target);
		return json({ ok: true, removed: result.meta?.changes ?? 0 });
	}

	if (body.action === 'bulk') {
		const op = body.op;
		if (!['ban', 'unban', 'kill-sessions'].includes(op)) return badRequest('Bilinmeyen toplu işlem.');
		const ids = Array.isArray(body.ids) ? body.ids.map(accountId).filter(Boolean) : [];
		if (!ids.length) return badRequest('Seçim boş.');
		if (ids.length > MAX_BULK) return badRequest(`En fazla ${MAX_BULK} kullanıcı seçilebilir.`);

		const statements = [];
		const affected = [];
		const actorRoles = guard.roles || new Set();
		for (const id of ids) {
			// Eşit/üst rütbeli hedefler (kurucu, diğer yönetici/personel) atlanır.
			if (!(await outranksTarget(env, actorRoles, id))) continue;
			affected.push(id);
			if (op === 'kill-sessions') {
				statements.push(env.DB.prepare('DELETE FROM sessions WHERE discord_id = ?').bind(id));
			} else {
				const banned = op === 'ban' ? 1 : 0;
				statements.push(env.DB.prepare('UPDATE users SET banned = ? WHERE discord_id = ?').bind(banned, id));
				if (banned) {
					statements.push(env.DB.prepare('DELETE FROM sessions WHERE discord_id = ?').bind(id));
					statements.push(env.DB.prepare('DELETE FROM launcher_tokens WHERE discord_id = ?').bind(id));
				}
			}
		}
		if (!statements.length) return badRequest('İşlem yapılacak kullanıcı yok.');

		await env.DB.batch(statements);
		await audit(env, actorId, `bulk-${op}`, affected.join(',').slice(0, 200), `${affected.length} kullanıcı`);
		return json({ ok: true, affected: affected.length });
	}

	if (body.action === 'kill-user-tokens') {
		const target = accountId(body.discordId);
		if (!target) return badRequest('Hedef kullanıcı yok.');
		if (!(await outranksTarget(env, guard.roles || new Set(), target))) {
			return json({ error: 'Eşit veya daha üst yetkideki bir hesaba işlem yapamazsın.' }, 403);
		}

		const result = await env.DB.prepare('DELETE FROM launcher_tokens WHERE discord_id = ?').bind(target).run();
		await audit(env, actorId, 'kill-tokens', target);
		return json({ ok: true, removed: result.meta?.changes ?? 0 });
	}

	/* --- site duyuruları --- */

	if (body.action === 'announce') {
		const title = text(body.title, 120);
		const bodyText = text(body.body, 4000);
		if (!title || !bodyText) return badRequest('Başlık ve metin gerekli.');

		await env.DB.prepare(
			'INSERT INTO announcements (title, body, created_by, created_at, published) VALUES (?, ?, ?, ?, 1)',
		)
			.bind(title, bodyText, actorId, nowSeconds())
			.run();
		await audit(env, actorId, 'announce', title);
		return json({ ok: true });
	}

	if (body.action === 'delete-announcement') {
		const id = intOrNull(body.id, 1);
		if (!id) return badRequest('Geçersiz duyuru.');
		await env.DB.prepare('DELETE FROM announcements WHERE id = ?').bind(id).run();
		await audit(env, actorId, 'delete-announcement', String(id));
		return json({ ok: true });
	}

	/* --- launcher haberleri --- */

	if (body.action === 'save-news') {
		const id = intOrNull(body.id, 1);
		const title = text(body.title, 120);
		const bodyText = text(body.body, 2000);
		const badge = text(body.badge, 40) || null;
		const published = body.published === false || body.published === 0 ? 0 : 1;
		if (!title || !bodyText) return badRequest('Başlık ve metin gerekli.');

		if (id) {
			const existing = await env.DB.prepare('SELECT id FROM launcher_news WHERE id = ?').bind(id).first();
			if (!existing) return json({ error: 'Haber bulunamadı.' }, 404);
			await env.DB.prepare(
				'UPDATE launcher_news SET title = ?, body = ?, badge = ?, published = ? WHERE id = ?',
			)
				.bind(title, bodyText, badge, published, id)
				.run();
			await audit(env, actorId, 'news-update', String(id), title);
			return json({ ok: true, id });
		}

		const result = await env.DB.prepare(
			'INSERT INTO launcher_news (title, body, badge, published, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
		)
			.bind(title, bodyText, badge, published, actorId, nowSeconds())
			.run();
		const newId = result.meta?.last_row_id ?? null;
		await audit(env, actorId, 'news-create', String(newId ?? title), title);
		return json({ ok: true, id: newId });
	}

	if (body.action === 'delete-news') {
		const id = intOrNull(body.id, 1);
		if (!id) return badRequest('Geçersiz haber.');
		await env.DB.prepare('DELETE FROM launcher_news WHERE id = ?').bind(id).run();
		await audit(env, actorId, 'news-delete', String(id));
		return json({ ok: true });
	}

	/* --- launcher sunucuları --- */

	if (body.action === 'save-server') {
		const id = intOrNull(body.id, 1);
		const name = text(body.name, 60);
		const address = text(body.address, 200);
		const description = text(body.description, 400) || null;
		let iconUrl = text(body.iconUrl, 500) || null;
		if (iconUrl) {
			// Yalnızca https:// adresleri veya site içi "/..." yolları kabul edilir;
			// javascript:, data:, //host gibi şemalar reddedilir.
			const validHttps = /^https:\/\/[^\s"'<>]+$/i.test(iconUrl);
			const validLocal = /^\/(?!\/)[^\s"'<>]*$/.test(iconUrl);
			if (!validHttps && !validLocal) {
				return badRequest('Sunucu ikonu https:// adresi veya site içi /yol olmalı.');
			}
		}
		const tag = text(body.tag, 40) || null;
		const sortOrder = intOrNull(body.sortOrder, 0, 9999) ?? 0;
		const ingame = body.ingame ? 1 : 0;
		// Sponsor sunucu launcher'da ve oyun içi multiplayer listesinde görünür;
		// bu yüzden sponsor işaretli bir kayıt her zaman yayında tutulur.
		const published = ingame ? 1 : body.published === false || body.published === 0 ? 0 : 1;
		if (!name || !address) return badRequest('Ad ve adres gerekli.');

		let expiresAt = null;
		const duration = String(body.duration ?? '');
		if (duration === 'permanent') expiresAt = null;
		else if (duration === 'custom') {
			const days = intOrNull(body.customDays, 1, 3650) ?? 10;
			expiresAt = nowSeconds() + days * 86400;
		} else if (duration === 'keep' && id) {
			const existing = await env.DB.prepare('SELECT expires_at FROM launcher_servers WHERE id = ?')
				.bind(id)
				.first();
			expiresAt = existing?.expires_at ?? null;
		} else {
			const days = intOrNull(duration, 1, 3650) ?? 7;
			expiresAt = nowSeconds() + days * 86400;
		}

		if (id) {
			const existing = await env.DB.prepare('SELECT id FROM launcher_servers WHERE id = ?').bind(id).first();
			if (!existing) return json({ error: 'Sunucu bulunamadı.' }, 404);
			await env.DB.prepare(
				`UPDATE launcher_servers
				 SET name = ?, address = ?, description = ?, icon_url = ?, tag = ?, sort_order = ?,
				     ingame = ?, published = ?, expires_at = ?
				 WHERE id = ?`,
			)
				.bind(name, address, description, iconUrl, tag, sortOrder, ingame, published, expiresAt, id)
				.run();
			await audit(
				env,
				actorId,
				ingame ? 'server-sponsor' : 'server-update',
				String(id),
				ingame ? `${name} · sponsor` : name,
			);
			return json({ ok: true, id, ingame: Boolean(ingame) });
		}

		const result = await env.DB.prepare(
			`INSERT INTO launcher_servers
			   (name, address, description, icon_url, tag, sort_order, ingame, published, expires_at, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		)
			.bind(name, address, description, iconUrl, tag, sortOrder, ingame, published, expiresAt, nowSeconds())
			.run();
		const newId = result.meta?.last_row_id ?? null;
		await audit(
			env,
			actorId,
			ingame ? 'server-sponsor' : 'server-create',
			String(newId ?? name),
			ingame ? `${name} · sponsor` : name,
		);
		return json({ ok: true, id: newId, ingame: Boolean(ingame) });
	}

	if (body.action === 'delete-server') {
		const id = intOrNull(body.id, 1);
		if (!id) return badRequest('Geçersiz sunucu.');
		await env.DB.prepare('DELETE FROM launcher_servers WHERE id = ?').bind(id).run();
		await audit(env, actorId, 'server-delete', String(id));
		return json({ ok: true });
	}

	/* --- pelerinler --- */

	if (body.action === 'add-cape') {
		const name = text(body.name, 60);
		if (!name) return badRequest('Pelerin adı gerekli.');

		const dataUrl = String(body.texture || '');
		const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
		if (!match) return badRequest('Görsel PNG olmalı.');

		const binary = Uint8Array.from(atob(match[1]), (char) => char.charCodeAt(0));
		if (binary.byteLength === 0 || binary.byteLength > 256 * 1024) {
			return badRequest('Görsel boyutu 256 KB üstüne çıkamaz.');
		}

		const size = pngSize(binary);
		if (!size) return badRequest('Görsel geçerli bir PNG değil.');

		const crop = normalizeCrop(body, size.width, size.height);

		await env.DB.prepare(
			`INSERT INTO capes
			   (name, texture, mime, created_by, created_at, active,
			    tex_width, tex_height, crop_x, crop_y, crop_w, crop_h)
			 VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
		)
			.bind(
				name,
				binary,
				'image/png',
				actorId,
				nowSeconds(),
				size.width,
				size.height,
				crop.x,
				crop.y,
				crop.w,
				crop.h,
			)
			.run();

		await audit(env, actorId, 'add-cape', name);
		return json({ ok: true });
	}

	if (body.action === 'update-cape') {
		const id = intOrNull(body.id, 1);
		if (!id) return badRequest('Geçersiz pelerin.');

		const existing = await env.DB.prepare(
			'SELECT name, texture FROM capes WHERE id = ? AND active = 1',
		)
			.bind(id)
			.first();
		if (!existing) return json({ error: 'Pelerin bulunamadı.' }, 404);

		// Kayıttaki boyut eski olabilir; gerçek PNG boyutunu burada yeniden ölç.
		const bytes =
			existing.texture instanceof Uint8Array
				? existing.texture
				: Uint8Array.from(existing.texture ?? []);
		const size = pngSize(bytes) ?? { width: 64, height: 32 };

		const name = text(body.name, 60) || existing.name;
		const crop = normalizeCrop(body, size.width, size.height);

		await env.DB.prepare(
			`UPDATE capes
			 SET name = ?, tex_width = ?, tex_height = ?, crop_x = ?, crop_y = ?, crop_w = ?, crop_h = ?
			 WHERE id = ?`,
		)
			.bind(name, size.width, size.height, crop.x, crop.y, crop.w, crop.h, id)
			.run();

		await audit(env, actorId, 'update-cape', String(id));
		return json({ ok: true });
	}

	if (body.action === 'delete-cape') {
		const id = intOrNull(body.id, 1);
		if (!id) return badRequest('Geçersiz pelerin.');

		await env.DB.batch([
			env.DB.prepare('DELETE FROM user_capes WHERE cape_id = ?').bind(id),
			env.DB.prepare('DELETE FROM capes WHERE id = ?').bind(id),
		]);

		await audit(env, actorId, 'delete-cape', String(id));
		return json({ ok: true });
	}

	/* --- launcher sürümleri --- */

	if (body.action === 'save-release') {
		const version = text(body.version, 32);
		if (!/^\d+\.\d+(\.\d+)?([-.][A-Za-z0-9.]+)?$/.test(version)) {
			return badRequest('Sürüm numarası 1.2.3 biçiminde olmalı.');
		}
		const downloadUrl = text(body.downloadUrl, 500);
		if (!/^https:\/\//.test(downloadUrl)) return badRequest('İndirme bağlantısı https:// ile başlamalı.');
		const sha256 = text(body.sha256, 64) || null;
		if (sha256 && !/^[a-f0-9]{64}$/i.test(sha256)) return badRequest('SHA-256 64 haneli olmalı.');
		const signature = text(body.signature, 8000) || null;
		const sizeBytes = intOrNull(body.sizeBytes) ?? null;
		const notes = text(body.notes, 4000) || null;
		const added = lines(body.added).length ? JSON.stringify(lines(body.added)) : null;
		const fixed = lines(body.fixed).length ? JSON.stringify(lines(body.fixed)) : null;
		const published = body.published === false || body.published === 0 ? 0 : 1;

		// Yayınlanan sürümler imzasız otomatik güncelleme alamaz; yine de elle
		// indirmeye açık kalır. released_at yalnızca ilk yayında yazılır.
		const existing = await env.DB.prepare('SELECT released_at FROM launcher_releases WHERE version = ?')
			.bind(version)
			.first();
		const releasedAt = existing?.released_at ?? nowSeconds();

		await env.DB.prepare(
			`INSERT INTO launcher_releases
			   (version, released_at, download_url, sha256, size_bytes, notes, added, fixed, published, signature)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			 ON CONFLICT(version) DO UPDATE SET
			   download_url = excluded.download_url,
			   sha256 = excluded.sha256,
			   size_bytes = excluded.size_bytes,
			   notes = excluded.notes,
			   added = excluded.added,
			   fixed = excluded.fixed,
			   published = excluded.published,
			   signature = COALESCE(excluded.signature, launcher_releases.signature)`,
		)
			.bind(version, releasedAt, downloadUrl, sha256, sizeBytes, notes, added, fixed, published, signature)
			.run();

		await audit(env, actorId, existing ? 'release-update' : 'release-create', version, published ? 'yayında' : 'taslak');
		return json({ ok: true, version, published: Boolean(published), releasedAt });
	}

	if (body.action === 'publish-release') {
		const version = text(body.version, 32);
		if (!version) return badRequest('Sürüm belirtilmedi.');
		await env.DB.prepare('UPDATE launcher_releases SET published = 1 WHERE version = ?').bind(version).run();
		await audit(env, actorId, 'release-publish', version);
		return json({ ok: true });
	}

	if (body.action === 'unpublish-release') {
		const version = text(body.version, 32);
		if (!version) return badRequest('Sürüm belirtilmedi.');
		await env.DB.prepare('UPDATE launcher_releases SET published = 0 WHERE version = ?').bind(version).run();
		await audit(env, actorId, 'release-unpublish', version);
		return json({ ok: true });
	}

	if (body.action === 'delete-release') {
		const version = text(body.version, 32);
		if (!version) return badRequest('Sürüm belirtilmedi.');
		await env.DB.prepare('DELETE FROM launcher_releases WHERE version = ?').bind(version).run();
		await audit(env, actorId, 'release-delete', version);
		return json({ ok: true });
	}

	if (body.action === 'refresh-membership') {
		const limit = intOrNull(body.limit, 1, 25) ?? 10;
		const now = nowSeconds();
		const { results } = await env.DB.prepare(
			`SELECT discord_id FROM discord_membership
			 WHERE checked_at < ? ORDER BY checked_at ASC LIMIT ?`,
		)
			.bind(now - CACHE_STALE_SECONDS, limit)
			.all();

		let updated = 0;
		for (const row of results || []) {
			try {
				await refreshGuildStatus(env, row.discord_id);
				updated++;
			} catch {
				// tek kayıt hata verse bile kalanlar denenir
			}
		}
		await audit(env, actorId, 'membership-refresh', String(updated));
		return json({ ok: true, updated });
	}

	/* --- VIP --- */

	if (body.action === 'vip-grant') {
		let target = accountId(body.discordId);
		let account = null;
		if (target) {
			account = await env.DB.prepare(
				'SELECT discord_id, username, provider FROM users WHERE discord_id = ?',
			)
				.bind(target)
				.first();
			// Discord ID'si verilmiş ama doğrudan site hesabı yoksa bağlı site
			// hesabına (discord_links) yönlendir; yoksa yetim VIP yazma.
			if (!account && isDiscordAccount(target)) {
				account =
					(await env.DB.prepare(
						`SELECT u.discord_id, u.username, u.provider
						 FROM discord_links l JOIN users u
						   ON u.discord_id = l.blockium_id OR u.username = l.blockium_id COLLATE NOCASE
						 WHERE l.discord_id = ? LIMIT 1`,
					)
						.bind(target)
						.first()) || null;
				if (account) target = account.discord_id;
			}
		} else {
			account = await findSiteAccountByQuery(env, body.discordId);
		}
		if (!account) {
			return badRequest(
				isDiscordAccount(String(body.discordId ?? '').trim())
					? 'Bu Discord ID ile kayıtlı bir site hesabı yok. Kullanıcı adı/şifre hesabı için kullanıcı adını veya local:... kimliğini gir.'
					: 'Site hesabı bulunamadı; kullanıcı adını veya local:... kimliğini kontrol et.',
			);
		}
		target = account.discord_id;

		const lifetime = Boolean(body.lifetime);
		const days = Math.min(Math.max(Number(body.days) || 30, 1), 3650);
		const tier = text(body.tier, 32) || 'vip';
		const reason = text(body.reason, 300) || null;
		const now = nowSeconds();
		const expiresAt = lifetime ? null : now + days * 86400;

		await env.DB.prepare(
			`INSERT INTO vip_memberships
			   (discord_id, tier, lifetime, granted_by, reason, started_at, expires_at, active, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
			 ON CONFLICT(discord_id) DO UPDATE SET
			   tier = excluded.tier,
			   lifetime = excluded.lifetime,
			   granted_by = excluded.granted_by,
			   reason = excluded.reason,
			   started_at = excluded.started_at,
			   expires_at = excluded.expires_at,
			   active = 1,
			   updated_at = excluded.updated_at`,
		)
			.bind(target, tier, lifetime ? 1 : 0, actorId, reason, now, expiresAt, now)
			.run();

		await audit(env, actorId, 'vip-grant', target, lifetime ? 'ömür boyu' : `${days} gün`);

		let discord = 'skipped';
		const ids = await resolveIds(env);
		if (!isDiscordAccount(target)) {
			discord = 'site_account';
		} else if (!botConfigured(env)) {
			discord = 'not_configured';
		} else if (!ids.guildId || !ids.vipRoleId) {
			discord = 'role_missing';
		} else {
			try {
				await addMemberRole(env, ids.guildId, target, ids.vipRoleId, `VIP: ${actorId}`);
				discord = 'ok';
				await recordDiscordOk(env, 'vip-role');
			} catch (error) {
				discord = humanError(error);
			}
		}

		return json({ ok: true, discord, target, username: account.username, provider: account.provider });
	}

	if (body.action === 'vip-remove') {
		const target = accountId(body.discordId);
		if (!target) return badRequest('Geçerli bir Discord ID gir.');

		await env.DB.prepare('UPDATE vip_memberships SET active = 0, updated_at = ? WHERE discord_id = ?')
			.bind(nowSeconds(), target)
			.run();
		await audit(env, actorId, 'vip-remove', target, text(body.reason, 300) || null);

		let discord = 'skipped';
		const ids = await resolveIds(env);
		if (!isDiscordAccount(target)) {
			discord = 'site_account';
		} else if (!botConfigured(env)) {
			discord = 'not_configured';
		} else if (!ids.guildId || !ids.vipRoleId) {
			discord = 'role_missing';
		} else {
			try {
				await removeMemberRole(env, ids.guildId, target, ids.vipRoleId, `VIP kaldırıldı: ${actorId}`);
				discord = 'ok';
			} catch (error) {
				discord = humanError(error);
			}
		}

		return json({ ok: true, discord });
	}

	if (body.action === 'vip-discord-role') {
		const target = discordId(body.discordId);
		if (!target) return json({ ok: false, error: 'Bu hesap bir Discord hesabı değil.' }, 400);
		const mode = body.mode === 'remove' ? 'remove' : 'add';

		const ids = await resolveIds(env);
		if (!botConfigured(env)) return json({ ok: false, error: 'Discord bot tokeni tanımlı değil.' });
		if (!ids.guildId || !ids.vipRoleId) return json({ ok: false, error: 'VIP rolü ayarlanmadı.' });

		try {
			if (mode === 'add') await addMemberRole(env, ids.guildId, target, ids.vipRoleId, `VIP: ${actorId}`);
			else await removeMemberRole(env, ids.guildId, target, ids.vipRoleId, `VIP kaldırıldı: ${actorId}`);
			await recordDiscordOk(env, 'vip-role');
			await audit(env, actorId, mode === 'add' ? 'vip-role-add' : 'vip-role-remove', target);
			return json({ ok: true });
		} catch (error) {
			return json({ ok: false, error: humanError(error) });
		}
	}

	/* --- duyuru kuyruğu --- */

	if (body.action === 'queue-create') {
		const title = text(body.title, 200);
		const bodyText = text(body.body, 3000);
		const kind = text(body.kind, 32) || 'news';
		const url = text(body.url, 500) || null;
		const version = text(body.version, 32) || null;
		if (!title || !bodyText) return badRequest('Başlık ve metin gerekli.');

		const id = `admin-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
		await env.DB.prepare(
			`INSERT INTO discord_announcements
			   (id, kind, title, body, fields, url, version, published_at, sent, cancelled, approved, created_by)
			 VALUES (?, ?, ?, ?, '[]', ?, ?, ?, 0, 0, 0, ?)`,
		)
			.bind(id, kind, title, bodyText, url, version, nowSeconds(), actorId)
			.run();
		await audit(env, actorId, 'queue-create', id, title);
		return json({ ok: true, id });
	}

	if (body.action === 'queue-approve' || body.action === 'queue-cancel') {
		const id = text(body.id, 64);
		if (!id) return badRequest('Duyuru belirtilmedi.');
		const column = body.action === 'queue-approve' ? 'approved' : 'cancelled';
		const value = body.action === 'queue-approve' ? 1 : 0;
		if (body.action === 'queue-approve') {
			await env.DB.prepare(
				'UPDATE discord_announcements SET approved = 1, cancelled = 0 WHERE id = ? AND sent = 0',
			)
				.bind(id)
				.run();
			await audit(env, actorId, 'queue-approve', id);
		} else {
			await env.DB.prepare(
				'UPDATE discord_announcements SET cancelled = 1 WHERE id = ? AND sent = 0',
			)
				.bind(id)
				.run();
			await audit(env, actorId, 'queue-cancel', id);
		}
		void column;
		void value;
		return json({ ok: true });
	}

	if (body.action === 'queue-send') {
		const id = text(body.id, 64);
		if (!id) return badRequest('Duyuru belirtilmedi.');
		const row = await env.DB.prepare(
			`SELECT id, kind, title, body, fields, url, version, approved, cancelled, sent
			 FROM discord_announcements WHERE id = ?`,
		)
			.bind(id)
			.first();
		if (!row) return json({ error: 'Duyuru bulunamadı.' }, 404);
		if (row.sent) return badRequest('Bu duyuru zaten gönderildi.');
		if (row.cancelled) return badRequest('İptal edilmiş duyuru gönderilemez.');
		if (!row.approved) {
			return badRequest('Duyuru önce onaylanmalı.');
		}

		const ids = await resolveIds(env);
		if (!botConfigured(env)) return json({ ok: false, error: 'Discord bot tokeni tanımlı değil.' });
		if (!ids.announceChannelId) return json({ ok: false, error: 'Duyuru kanalı ayarlanmadı.' });

		try {
			await sendChannelMessage(env, ids.announceChannelId, {
				content: `**${row.title}**\n${row.body}${row.url ? `\n${row.url}` : ''}`,
			});
			await env.DB.prepare(
				'UPDATE discord_announcements SET sent = 1, sent_at = ?, sent_by = ?, error = NULL WHERE id = ?',
			)
				.bind(nowSeconds(), actorId, id)
				.run();
			await recordDiscordOk(env, 'announce');
			await audit(env, actorId, 'queue-send', id, row.title);
			return json({ ok: true });
		} catch (error) {
			const message = humanError(error);
			await env.DB.prepare('UPDATE discord_announcements SET error = ? WHERE id = ?')
				.bind(message, id)
				.run();
			return json({ ok: false, error: message });
		}
	}

	if (body.action === 'queue-delete') {
		const id = text(body.id, 64);
		if (!id) return badRequest('Duyuru belirtilmedi.');

		const row = await env.DB.prepare('SELECT sent FROM discord_announcements WHERE id = ?').bind(id).first();
		if (!row) return json({ error: 'Duyuru bulunamadı.' }, 404);
		if (row.sent) return badRequest('Gönderilmiş duyuru kaydı silinemez.');

		await env.DB.prepare('DELETE FROM discord_announcements WHERE id = ?').bind(id).run();
		await audit(env, actorId, 'queue-delete', id);
		return json({ ok: true });
	}

	/* --- mağaza --- */

	if (body.action === 'shop-category-save') {
		const id = intOrNull(body.id, 1);
		const name = text(body.name, 40);
		if (!name) return badRequest('Kategori adı gerekli.');
		const sortOrder = intOrNull(body.sortOrder, 0, 9999) ?? 0;

		const duplicate = await env.DB.prepare(
			'SELECT id FROM shop_categories WHERE name = ? COLLATE NOCASE AND id != ?',
		)
			.bind(name, id ?? 0)
			.first();
		if (duplicate) return badRequest('Bu adla bir kategori zaten var.');

		if (id) {
			const existing = await env.DB.prepare('SELECT id FROM shop_categories WHERE id = ?').bind(id).first();
			if (!existing) return json({ error: 'Kategori bulunamadı.' }, 404);
			await env.DB.prepare('UPDATE shop_categories SET name = ?, sort_order = ? WHERE id = ?')
				.bind(name, sortOrder, id)
				.run();
			await audit(env, actorId, 'shop-category-save', String(id), name);
			return json({ ok: true, id });
		}

		const result = await env.DB.prepare(
			'INSERT INTO shop_categories (name, sort_order, created_at) VALUES (?, ?, ?)',
		)
			.bind(name, sortOrder, nowSeconds())
			.run();
		await audit(env, actorId, 'shop-category-save', String(result.meta?.last_row_id ?? name), name);
		return json({ ok: true, id: result.meta?.last_row_id ?? null });
	}

	if (body.action === 'shop-category-delete') {
		const id = intOrNull(body.id, 1);
		if (!id) return badRequest('Geçersiz kategori.');
		const row = await env.DB.prepare('SELECT name FROM shop_categories WHERE id = ?').bind(id).first();
		if (!row) return json({ error: 'Kategori bulunamadı.' }, 404);

		await env.DB.batch([
			env.DB.prepare('DELETE FROM shop_products WHERE category_id = ?').bind(id),
			env.DB.prepare('DELETE FROM shop_categories WHERE id = ?').bind(id),
		]);
		await audit(env, actorId, 'shop-category-delete', String(id), row.name);
		return json({ ok: true });
	}

	if (body.action === 'shop-product-save') {
		const id = intOrNull(body.id, 1);
		const categoryId = intOrNull(body.categoryId, 1);
		if (!categoryId) return badRequest('Kategori seç.');
		const category = await env.DB.prepare('SELECT id FROM shop_categories WHERE id = ?')
			.bind(categoryId)
			.first();
		if (!category) return badRequest('Seçilen kategori bulunamadı.');

		const name = text(body.name, 80);
		if (!name) return badRequest('Ürün adı gerekli.');
		const description = text(body.description, 1000) || null;
		const badge = text(body.badge, 30) || null;
		const price = parsePrice(body.price);
		if (price === null || Number.isNaN(price)) return badRequest('Geçerli bir normal fiyat gir.');
		const salePrice = parsePrice(body.salePrice);
		if (Number.isNaN(salePrice)) return badRequest('Geçerli bir indirimli fiyat gir.');
		if (salePrice !== null && salePrice >= price) {
			return badRequest('İndirimli fiyat normal fiyattan küçük olmalı.');
		}

		const sortOrder = intOrNull(body.sortOrder, 0, 9999) ?? 0;
		const active = body.active === false || body.active === 0 ? 0 : 1;
		const now = nowSeconds();

		let image = null;
		if (body.image) {
			image = decodeImageDataUrl(body.image);
			if (image.error) return badRequest(image.error);
		}

		if (id) {
			const existing = await env.DB.prepare('SELECT id FROM shop_products WHERE id = ?').bind(id).first();
			if (!existing) return json({ error: 'Ürün bulunamadı.' }, 404);

			if (image) {
				await env.DB.prepare(
					`UPDATE shop_products
					 SET category_id = ?, name = ?, description = ?, badge = ?, price = ?, sale_price = ?,
					     image = ?, image_mime = ?, image_width = ?, image_height = ?,
					     sort_order = ?, active = ?, updated_at = ?
					 WHERE id = ?`,
				)
					.bind(
						categoryId,
						name,
						description,
						badge,
						price,
						salePrice,
						image.binary,
						image.mime,
						image.width,
						image.height,
						sortOrder,
						active,
						now,
						id,
					)
					.run();
			} else {
				await env.DB.prepare(
					`UPDATE shop_products
					 SET category_id = ?, name = ?, description = ?, badge = ?, price = ?, sale_price = ?,
					     sort_order = ?, active = ?, updated_at = ?
					 WHERE id = ?`,
				)
					.bind(categoryId, name, description, badge, price, salePrice, sortOrder, active, now, id)
					.run();
			}

			await audit(env, actorId, 'shop-product-save', String(id), name);
			return json({ ok: true, id });
		}

		if (!image) return badRequest('Ürün görseli gerekli.');
		const result = await env.DB.prepare(
			`INSERT INTO shop_products
			   (category_id, name, description, badge, price, sale_price, image, image_mime,
			    image_width, image_height, sort_order, active, created_by, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		)
			.bind(
				categoryId,
				name,
				description,
				badge,
				price,
				salePrice,
				image.binary,
				image.mime,
				image.width,
				image.height,
				sortOrder,
				active,
				actorId,
				now,
				now,
			)
			.run();

		const newId = result.meta?.last_row_id ?? null;
		await audit(env, actorId, 'shop-product-save', String(newId ?? name), name);
		return json({ ok: true, id: newId });
	}

	if (body.action === 'shop-product-delete') {
		const id = intOrNull(body.id, 1);
		if (!id) return badRequest('Geçersiz ürün.');
		const row = await env.DB.prepare('SELECT name FROM shop_products WHERE id = ?').bind(id).first();
		if (!row) return json({ error: 'Ürün bulunamadı.' }, 404);

		await env.DB.prepare('DELETE FROM shop_products WHERE id = ?').bind(id).run();
		await audit(env, actorId, 'shop-product-delete', String(id), row.name);
		return json({ ok: true });
	}

	/* --- ayarlar --- */

	if (body.action === 'save-settings') {
		const vipRoleId = discordId(body.vipRoleId);
		const channelId = discordId(body.announceChannelId);
		if (body.vipRoleId && !vipRoleId) return badRequest('VIP rol ID geçersiz.');
		if (body.announceChannelId && !channelId) return badRequest('Kanal ID geçersiz.');

		if (vipRoleId) await writeSetting(env, 'discord.vip_role_id', vipRoleId);
		if (channelId) await writeSetting(env, 'discord.announce_channel_id', channelId);

		await audit(env, actorId, 'settings-save', 'discord', `${vipRoleId || '-'} / ${channelId || '-'}`);
		return json({ ok: true });
	}

	return badRequest('Bilinmeyen eylem.');
}
