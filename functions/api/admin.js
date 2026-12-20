import {
	audit,
	badRequest,
	currentUser,
	isAdmin,
	json,
	publicUser,
} from '../_lib/index.js';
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

/** Admin guard: every route below re-checks the Discord ID on the server. */
async function requireAdmin(request, env) {
	const user = await currentUser(request, env);
	if (!user) return { error: json({ error: 'Giriş yapmalısın.' }, 401) };
	if (!isAdmin(user.discord_id)) return { error: json({ error: 'Yetkin yok.' }, 403) };
	return { user };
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
	const guard = await requireAdmin(request, env);
	if (guard.error) return guard.error;

	const url = new URL(request.url);
	const view = url.searchParams.get('view') || 'overview';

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
		const id = discordId(url.searchParams.get('id'));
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
					expired,
					remainingDays: remaining,
					updatedAt: row.updated_at,
				};
			}),
		});
	}

	if (view === 'audit') {
		const actor = discordId(url.searchParams.get('actor')) || null;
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
		const { results } = await env.DB.prepare(
			`SELECT id, kind, title, body, fields, url, version, published_at, ends_at,
			        sent, approved, cancelled, created_by, sent_at, sent_by, error
			 FROM discord_announcements ORDER BY published_at DESC LIMIT 100`,
		).all();
		const ids = await resolveIds(env);

		return json({
			view,
			channelId: ids.announceChannelId,
			items: (results || []).map((row) => ({
				id: row.id,
				kind: row.kind,
				title: row.title,
				body: row.body,
				fields: parseJson(row.fields, []) || [],
				url: row.url || null,
				version: row.version || null,
				publishedAt: row.published_at,
				endsAt: row.ends_at,
				sent: Boolean(row.sent),
				approved: Boolean(row.approved),
				cancelled: Boolean(row.cancelled),
				createdBy: row.created_by || null,
				sentAt: row.sent_at,
				sentBy: row.sent_by || null,
				error: row.error || null,
				status: row.cancelled
					? 'cancelled'
					: row.sent
						? 'sent'
						: row.approved
							? 'approved'
							: 'pending',
			})),
		});
	}

	if (view === 'health') {
		const now = nowSeconds();
		const ids = await resolveIds(env);
		const lastOk = await readDiscordOk(env);

		const checks = {
			token: { ok: false, message: null, detail: null },
			guild: { ok: false, message: null, detail: null },
			memberRole: { ok: false, message: null, detail: null },
			vipRole: { ok: false, message: null, detail: null },
			channel: { ok: false, message: null, detail: null },
		};
		let guild = null;

		if (!env.DISCORD_BOT_TOKEN) {
			checks.token.message = 'DISCORD_BOT_TOKEN tanımlı değil.'
			const blocked = 'Bot tokeni olmadığı için kontrol edilemedi.';
			checks.guild.message = blocked;
			checks.memberRole.message = blocked;
			checks.vipRole.message = blocked;
			checks.channel.message = blocked;
		} else {
			try {
				const me = await botIdentity(env);
				checks.token = {
					ok: true,
					message: `${me.username} olarak bağlı`,
					detail: { id: me.id, bot: me.bot },
				};
			} catch (error) {
				checks.token.message = humanError(error);
			}
		}

		if (checks.token.ok && ids.guildId) {
			try {
				guild = await guildSummary(env, ids.guildId);
				checks.guild = {
					ok: true,
					message: guild.name,
					detail: { memberCount: guild.memberCount, id: guild.id },
				};
				await recordDiscordOk(env, 'guild');

				const roles = await guildRoles(env, ids.guildId);
				const memberRole = ids.memberRoleId ? roles.find((r) => r.id === ids.memberRoleId) : null;
				checks.memberRole = ids.memberRoleId
					? memberRole
						? { ok: true, message: memberRole.name, detail: { id: memberRole.id } }
						: { ok: false, message: 'Rol bu sunucuda bulunamadı.', detail: { id: ids.memberRoleId } }
					: { ok: false, message: 'DISCORD_MEMBER_ROLE_ID tanımlı değil.' };

				if (ids.vipRoleId) {
					const vipRole = roles.find((r) => r.id === ids.vipRoleId);
					checks.vipRole = vipRole
						? { ok: true, message: vipRole.name, detail: { id: vipRole.id } }
						: { ok: false, message: 'VIP rolü bu sunucuda bulunamadı.', detail: { id: ids.vipRoleId } };
				} else {
					checks.vipRole.message = 'VIP rolü ayarlanmadı.';
				}
			} catch (error) {
				checks.guild = { ok: false, message: humanError(error), detail: null };
			}
		} else if (!ids.guildId) {
			checks.guild.message = 'DISCORD_GUILD_ID tanımlı değil.';
		}

		if (checks.token.ok && ids.announceChannelId) {
			try {
				const channel = await botRequest(env, `/channels/${ids.announceChannelId}`);
				checks.channel = {
					ok: true,
					message: `#${channel.name ?? channel.id}`,
					detail: { id: channel.id, type: channel.type },
				};
			} catch (error) {
				checks.channel = { ok: false, message: humanError(error), detail: null };
			}
		} else {
			checks.channel.message = 'Duyuru kanalı ayarlanmadı.';
		}

		const stats = await env.DB.prepare(
			`SELECT
			   (SELECT COUNT(*) FROM users) AS users,
			   (SELECT COUNT(*) FROM sessions WHERE expires_at > ?) AS active_sessions,
			   (SELECT COUNT(*) FROM launcher_tokens WHERE expires_at > ?) AS active_tokens,
			   (SELECT COUNT(*) FROM launcher_releases) AS releases,
			   (SELECT COUNT(*) FROM vip_memberships WHERE active = 1) AS vip_active,
			   (SELECT COUNT(*) FROM discord_membership) AS membership_rows,
			   (SELECT COUNT(*) FROM discord_membership WHERE checked_at < ?) AS membership_stale,
			   (SELECT COUNT(*) FROM audit_log) AS audit_rows,
			   (SELECT COUNT(*) FROM discord_announcements WHERE cancelled = 0 AND sent = 0) AS queue_pending,
			   (SELECT COALESCE(SUM(length(texture)), 0) FROM capes) AS cape_bytes,
			   (SELECT COALESCE(SUM(length(title) + length(body)), 0) FROM announcements) AS announcement_bytes,
			   (SELECT COALESCE(SUM(length(title) + length(body) + length(COALESCE(fields, ''))), 0) FROM discord_announcements) AS queue_bytes,
			   (SELECT COALESCE(SUM(length(action) + length(COALESCE(target, '')) + length(COALESCE(detail, ''))), 0) FROM audit_log) AS audit_bytes,
			   (SELECT COALESCE(SUM(length(username) + length(COALESCE(global_name, '')) + length(COALESCE(avatar, '')) + length(COALESCE(ban_reason, ''))), 0) FROM users) AS user_bytes`,
		)
			.bind(now, now, now - CACHE_STALE_SECONDS)
			.first();

		const estimatedBytes =
			(stats?.cape_bytes ?? 0) +
			(stats?.announcement_bytes ?? 0) +
			(stats?.queue_bytes ?? 0) +
			(stats?.audit_bytes ?? 0) +
			(stats?.user_bytes ?? 0);

		return json({
			view,
			config: {
				guildId: ids.guildId,
				memberRoleId: ids.memberRoleId,
				vipRoleId: ids.vipRoleId,
				announceChannelId: ids.announceChannelId,
				tokenConfigured: Boolean(env.DISCORD_BOT_TOKEN),
			},
			checks,
			guild,
			lastOk,
			stats: { ...stats, estimatedBytes },
		});
	}

	if (view === 'settings') {
		const [vipRole, channel] = await Promise.all([
			readSetting(env, 'discord.vip_role_id'),
			readSetting(env, 'discord.announce_channel_id'),
		]);
		return json({
			view,
			settings: {
				guildId: env.DISCORD_GUILD_ID || null,
				memberRoleId: env.DISCORD_MEMBER_ROLE_ID || null,
				vipRoleId: vipRole || env.DISCORD_VIP_ROLE_ID || null,
				announceChannelId: channel || env.DISCORD_ANNOUNCE_CHANNEL_ID || null,
			},
		});
	}

	if (view === 'discord') {
		// Live Discord data: proves the bot token works and the member is in the guild.
		if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID) {
			return json({ view, configured: false, members: [] });
		}
		try {
			const [members, guild] = await Promise.all([
				botRequest(env, `/guilds/${env.DISCORD_GUILD_ID}/members?limit=100`),
				guildSummary(env, env.DISCORD_GUILD_ID),
			]);
			await recordDiscordOk(env, 'members');
			return json({
				view,
				configured: true,
				guild: { name: guild.name, memberCount: guild.memberCount },
				members: (members || []).map((m) => ({
					id: m.user.id,
					username: m.user.username,
					globalName: m.user.global_name,
					avatar: m.user.avatar,
					joinedAt: m.joined_at,
					roles: m.roles,
				})),
			});
		} catch (error) {
			return json({ view, configured: true, error: humanError(error), members: [] }, 502);
		}
	}

	const totals = await env.DB.batch([
		env.DB.prepare('SELECT COUNT(*) AS count FROM users'),
		env.DB.prepare('SELECT COUNT(*) AS count FROM sessions WHERE expires_at > ?').bind(nowSeconds()),
		env.DB.prepare('SELECT COUNT(*) AS count FROM users WHERE banned = 1'),
		env.DB.prepare('SELECT COUNT(*) AS count FROM announcements'),
		env.DB.prepare('SELECT COUNT(*) AS count FROM capes WHERE active = 1'),
		env.DB.prepare('SELECT COUNT(*) AS count FROM users WHERE created_at > ?').bind(nowSeconds() - 7 * 86400),
		env.DB.prepare('SELECT COUNT(*) AS count FROM launcher_tokens WHERE expires_at > ?').bind(nowSeconds()),
		env.DB.prepare('SELECT COUNT(*) AS count FROM discord_announcements WHERE cancelled = 0 AND sent = 0'),
	]);

	const recent = await env.DB.prepare(
		'SELECT discord_id, username, global_name, avatar, last_login_at FROM users ORDER BY last_login_at DESC LIMIT 8',
	).all();

	// Son 12 ayın kayıt sayısı: grafik için ay bazında toplanır.
	const since = new Date();
	since.setUTCDate(1);
	since.setUTCMonth(since.getUTCMonth() - 11);
	since.setUTCHours(0, 0, 0, 0);

	const monthly = await env.DB.prepare(
		`SELECT strftime('%Y-%m', created_at, 'unixepoch') AS month, COUNT(*) AS count
		 FROM users WHERE created_at >= ? GROUP BY month ORDER BY month`,
	)
		.bind(Math.floor(since.getTime() / 1000))
		.all();

	const feed = await env.DB.prepare(
		`SELECT a.actor_discord_id, a.action, a.target, a.created_at,
		        u.global_name AS actor_global_name, u.username AS actor_username
		 FROM audit_log a LEFT JOIN users u ON u.discord_id = a.actor_discord_id
		 ORDER BY a.created_at DESC LIMIT 6`,
	).all();

	const lastOk = await readDiscordOk(env);

	return json({
		view: 'overview',
		viewer: publicUser(guard.user),
		stats: {
			users: totals[0].results?.[0]?.count ?? 0,
			activeSessions: totals[1].results?.[0]?.count ?? 0,
			banned: totals[2].results?.[0]?.count ?? 0,
			announcements: totals[3].results?.[0]?.count ?? 0,
			capes: totals[4].results?.[0]?.count ?? 0,
			newThisWeek: totals[5].results?.[0]?.count ?? 0,
			activeTokens: totals[6].results?.[0]?.count ?? 0,
			queue: totals[7].results?.[0]?.count ?? 0,
		},
		health: {
			bot: Boolean(env.DISCORD_BOT_TOKEN),
			guild: Boolean(env.DISCORD_GUILD_ID),
			lastOk,
		},
		activity: (monthly.results || []).map((row) => ({ month: row.month, count: row.count })),
		feed: feed.results || [],
		recent: (recent.results || []).map((row) => ({
			...publicUser(row),
			lastLoginAt: row.last_login_at,
		})),
	});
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
	const guard = await requireAdmin(request, env);
	if (guard.error) return guard.error;

	const body = await request.json().catch(() => null);
	if (!body?.action) return badRequest('Eylem belirtilmedi.');

	const actorId = guard.user.discord_id;

	/* --- kullanıcı: tekli --- */

	if (body.action === 'ban' || body.action === 'unban') {
		const target = discordId(body.discordId);
		if (!target) return badRequest('Hedef kullanıcı yok.');
		if (isAdmin(target)) return badRequest('Başka bir yöneticiyi yasaklayamazsın.');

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
		const target = discordId(body.discordId);
		if (!target) return badRequest('Hedef kullanıcı yok.');
		await env.DB.prepare('DELETE FROM sessions WHERE discord_id = ?').bind(target).run();
		await audit(env, actorId, 'kill-sessions', target);
		return json({ ok: true });
	}

	/* --- kullanıcı: toplu --- */

	if (body.action === 'bulk') {
		const op = body.op;
		if (!['ban', 'unban', 'kill-sessions'].includes(op)) return badRequest('Bilinmeyen toplu işlem.');

		const ids = (Array.isArray(body.ids) ? body.ids : [])
			.map((id) => discordId(id))
			.filter(Boolean)
			.slice(0, MAX_BULK);
		if (!ids.length) return badRequest('Seçili kullanıcı yok.');

		const skipped = ids.filter((id) => op === 'ban' && isAdmin(id));
		const targets = ids.filter((id) => !(op === 'ban' && isAdmin(id)));
		if (!targets.length) return badRequest('Yöneticiler toplu yasaklamaya alınamaz.');

		const statements = [];
		if (op === 'kill-sessions') {
			for (const id of targets) statements.push(env.DB.prepare('DELETE FROM sessions WHERE discord_id = ?').bind(id));
		} else {
			const banned = op === 'ban' ? 1 : 0;
			for (const id of targets) {
				statements.push(
					env.DB.prepare('UPDATE users SET banned = ?, ban_reason = ? WHERE discord_id = ?').bind(
						banned,
						banned ? text(body.reason, 300) || null : null,
						id,
					),
				);
				if (banned) {
					statements.push(env.DB.prepare('DELETE FROM sessions WHERE discord_id = ?').bind(id));
					statements.push(env.DB.prepare('DELETE FROM launcher_tokens WHERE discord_id = ?').bind(id));
				}
			}
		}

		await env.DB.batch(statements);

		const label = op === 'kill-sessions' ? 'oturumlar sonlandırıldı' : op === 'ban' ? 'yasaklandı' : 'yasağı kaldırıldı';
		await audit(
			env,
			actorId,
			`bulk-${op}`,
			`${targets.length} kullanıcı`,
			`${label}: ${targets.slice(0, 20).join(', ')}${targets.length > 20 ? '…' : ''}`,
		);

		return json({ ok: true, affected: targets.length, skipped });
	}

	if (body.action === 'kill-user-tokens') {
		const target = discordId(body.discordId);
		if (!target) return badRequest('Hedef kullanıcı yok.');
		await env.DB.prepare('DELETE FROM launcher_tokens WHERE discord_id = ?').bind(target).run();
		await audit(env, actorId, 'kill-tokens', target);
		return json({ ok: true });
	}

	/* --- site duyuruları --- */

	if (body.action === 'announce') {
		const title = text(body.title, 120);
		const message = text(body.body, 4000);
		if (!title || !message) return badRequest('Başlık ve metin gerekli.');

		await env.DB.prepare(
			'INSERT INTO announcements (title, body, created_by, created_at, published) VALUES (?, ?, ?, ?, 1)',
		)
			.bind(title, message, actorId, nowSeconds())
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
		const message = text(body.body, 2000);
		const badge = text(body.badge, 40) || null;
		const published = body.published === false || body.published === 0 ? 0 : 1;
		if (!title || !message) return badRequest('Başlık ve metin gerekli.');

		if (id) {
			await env.DB.prepare(
				'UPDATE launcher_news SET title = ?, body = ?, badge = ?, published = ? WHERE id = ?',
			)
				.bind(title, message, badge, published, id)
				.run();
			await audit(env, actorId, 'news-update', title);
		} else {
			await env.DB.prepare(
				`INSERT INTO launcher_news (title, body, badge, published, created_by, created_at)
				 VALUES (?, ?, ?, ?, ?, ?)`,
			)
				.bind(title, message, badge, published, actorId, nowSeconds())
				.run();
			await audit(env, actorId, 'news-create', title);
		}

		return json({ ok: true });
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
		const iconUrl = text(body.iconUrl, 500) || null;
		const tag = text(body.tag, 40) || null;
		const sortOrder = intOrNull(body.sortOrder, 0, 9999) ?? 0;
		const ingame = body.ingame === true || body.ingame === 1 ? 1 : 0;
		const published = body.published === false || body.published === 0 ? 0 : 1;
		if (!name || !address) return badRequest('Sunucu adı ve adresi gerekli.');

		if (iconUrl && !/^https?:\/\//i.test(iconUrl)) {
			return badRequest('Simge bağlantısı http veya https ile başlamalı.');
		}

		// expiresAt: undefined = dokunma (düzenlemede mevcut süre korunur),
		// null = kalıcı yap, sayı = o ana kadar yayında kalsın.
		let expiresAt;
		if (body.clearExpiry === true) {
			expiresAt = null;
		} else if (body.durationDays !== undefined && body.durationDays !== null && body.durationDays !== '') {
			const days = Number(body.durationDays);
			if (!Number.isFinite(days) || days <= 0) return badRequest('Süre en az 1 gün olmalı.');
			if (days > 3650) return badRequest('Süre en fazla 3650 gün olabilir.');
			expiresAt = nowSeconds() + Math.round(days * 86400);
		}

		if (id) {
			if (expiresAt === undefined) {
				await env.DB.prepare(
					`UPDATE launcher_servers
					 SET name = ?, address = ?, description = ?, icon_url = ?, tag = ?, sort_order = ?, ingame = ?, published = ?
					 WHERE id = ?`,
				)
					.bind(name, address, description, iconUrl, tag, sortOrder, ingame, published, id)
					.run();
			} else {
				await env.DB.prepare(
					`UPDATE launcher_servers
					 SET name = ?, address = ?, description = ?, icon_url = ?, tag = ?, sort_order = ?, ingame = ?, published = ?, expires_at = ?
					 WHERE id = ?`,
				)
					.bind(name, address, description, iconUrl, tag, sortOrder, ingame, published, expiresAt, id)
					.run();
			}
			await audit(env, actorId, 'server-update', name);
		} else {
			await env.DB.prepare(
				`INSERT INTO launcher_servers
				 (name, address, description, icon_url, tag, sort_order, ingame, published, expires_at, created_by, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
				.bind(
					name,
					address,
					description,
					iconUrl,
					tag,
					sortOrder,
					ingame,
					published,
					expiresAt ?? null,
					actorId,
					nowSeconds(),
				)
				.run();
			await audit(env, actorId, 'server-create', name);
		}

		return json({ ok: true });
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
		if (!/^https:\/\//i.test(downloadUrl)) return badRequest('İndirme linki https olmalı.');

		const sha256 = text(body.sha256, 64).toLowerCase() || null;
		if (sha256 && !/^[a-f0-9]{64}$/.test(sha256)) {
			return badRequest('SHA-256 64 karakterlik onaltılık olmalı.');
		}

		// Tauri updater imzası: `Blockium Launcher_<sürüm>_x64-setup.exe.sig`
		// dosyasının içeriği. Boşsa launcher bu sürümü güncelleme olarak sunmaz.
		const signature = text(body.signature, 4000) || null;
		if (signature && !/^[A-Za-z0-9+/=\s]+$/.test(signature)) {
			return badRequest('İmza base64 olmalı.');
		}

		const sizeBytes = intOrNull(body.sizeBytes, 0);
		if (body.sizeBytes !== '' && body.sizeBytes !== null && body.sizeBytes !== undefined && sizeBytes === null) {
			return badRequest('Dosya boyutu sayı olmalı.');
		}

		const notes = lines(body.notes, 40, 300);
		const added = lines(body.added, 30, 300);
		const fixed = lines(body.fixed, 30, 300);
		const published = body.published ? 1 : 0;
		const edit = Boolean(body.edit);
		const requestedRelease = intOrNull(body.releasedAt, 1);

		if (!notes.length && !added.length && !fixed.length) {
			return badRequest('En az bir değişiklik notu gir.');
		}

		// Düzenlemede yayın tarihi korunur: aksi halde launcher "en yeni sürüm"
		// olarak yanlış kaydı seçer. Yalnızca açıkça gönderilirse güncellenir.
		let releasedAt = requestedRelease;
		if (edit) {
			const existing = await env.DB.prepare(
				'SELECT version, released_at, published FROM launcher_releases WHERE version = ?',
			)
				.bind(version)
				.first();
			if (!existing) return json({ error: 'Sürüm bulunamadı.' }, 404);
			releasedAt = requestedRelease ?? existing.released_at ?? nowSeconds();
			// Taslak olarak kaydedilen eski bir sürüm yayına alınıyorsa tarihi
			// bugüne çek; zaten yayındaysa dokunma.
			if (published && !existing.published) releasedAt = requestedRelease ?? nowSeconds();
		} else {
			releasedAt = requestedRelease || nowSeconds();
		}

		const payload = [downloadUrl, sha256, sizeBytes, JSON.stringify(notes), JSON.stringify(added), JSON.stringify(fixed), published, releasedAt, version];

		if (edit) {
			await env.DB.prepare(
				`UPDATE launcher_releases
				 SET download_url = ?, sha256 = ?, size_bytes = ?, notes = ?, added = ?, fixed = ?,
				     published = ?, released_at = ?, signature = ?
				 WHERE version = ?`,
			)
				.bind(...payload.slice(0, 8), signature, version)
				.run();
		} else {
			const exists = await env.DB.prepare('SELECT version FROM launcher_releases WHERE version = ?')
				.bind(version)
				.first();
			if (exists) return badRequest('Bu sürüm zaten var. Düzenlemek için "düzenle" kullan.');

			await env.DB.prepare(
				`INSERT INTO launcher_releases
				   (download_url, sha256, size_bytes, notes, added, fixed, published, released_at, signature, version)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
				.bind(...payload.slice(0, 8), signature, version)
				.run();
		}

		await audit(env, actorId, edit ? 'release-update' : 'release-create', version, published ? 'yayında' : 'taslak');
		return json({ ok: true, version, published: Boolean(published) });
	}

	if (body.action === 'publish-release') {
		const version = text(body.version, 32);
		if (!version) return badRequest('Sürüm belirtilmedi.');
		const result = await env.DB.prepare(
			'UPDATE launcher_releases SET published = 1, released_at = ? WHERE version = ?',
		)
			.bind(nowSeconds(), version)
			.run();
		if (!result.meta?.changes) return json({ error: 'Sürüm bulunamadı.' }, 404);
		await audit(env, actorId, 'release-publish', version);
		return json({ ok: true });
	}

	if (body.action === 'unpublish-release') {
		const version = text(body.version, 32);
		if (!version) return badRequest('Sürüm belirtilmedi.');
		const result = await env.DB.prepare('UPDATE launcher_releases SET published = 0 WHERE version = ?')
			.bind(version)
			.run();
		if (!result.meta?.changes) return json({ error: 'Sürüm bulunamadı.' }, 404);
		await audit(env, actorId, 'release-unpublish', version);
		return json({ ok: true });
	}

	if (body.action === 'delete-release') {
		const version = text(body.version, 32);
		if (!version) return badRequest('Sürüm belirtilmedi.');
		const latest = await env.DB.prepare(
			'SELECT version FROM launcher_releases WHERE published = 1 ORDER BY released_at DESC LIMIT 1',
		).first();
		if (latest?.version === version) {
			return badRequest('Yayındaki son sürüm silinemez. Önce başka bir sürümü yayınla.');
		}
		await env.DB.prepare('DELETE FROM launcher_releases WHERE version = ?').bind(version).run();
		await audit(env, actorId, 'release-delete', version);
		return json({ ok: true });
	}

	/* --- üyelik önbelleği --- */

	if (body.action === 'refresh-membership') {
		const target = discordId(body.discordId);
		if (target) {
			const status = await refreshGuildStatus(env, target);
			await recordDiscordOk(env, 'membership');
			await audit(env, actorId, 'membership-refresh', target, status.member ? 'üye' : status.reason);
			return json({ ok: true, status: { member: Boolean(status.member), role: Boolean(status.role), reason: status.reason } });
		}

		// Kapıda takılan adaylar: üye olmayanlar ve hiç kontrol edilmeyenler.
		const now = nowSeconds();
		const rows = await env.DB.prepare(
			`SELECT m.discord_id FROM discord_membership m
			 WHERE m.member = 0 OR m.checked_at < ? LIMIT 25`,
		)
			.bind(now - CACHE_STALE_SECONDS)
			.all();

		let updated = 0;
		for (const row of rows.results || []) {
			try {
				await refreshGuildStatus(env, row.discord_id);
				updated += 1;
			} catch {
				// Tek bir kullanıcı hatası diğerlerini durdurmaz.
			}
		}
		await recordDiscordOk(env, 'membership-batch');
		await audit(env, actorId, 'membership-refresh', `${updated} kayıt`);

		return json({ ok: true, updated });
	}

	/* --- VIP --- */

	if (body.action === 'vip-grant') {
		const target = discordId(body.discordId);
		if (!target) return badRequest('Geçerli bir Discord ID gir.');

		const lifetime = Boolean(body.lifetime);
		const days = intOrNull(body.days, 1, 3650) || 30;
		const seconds = days * 86400;
		if (!lifetime && seconds < 3600) return badRequest('Süre en az 1 gün olmalı.');

		const now = nowSeconds();
		const row = await env.DB.prepare('SELECT * FROM vip_memberships WHERE discord_id = ?').bind(target).first();
		const currentEnd = row && row.active && !row.lifetime && row.expires_at > now ? row.expires_at : now;
		const expiresAt = lifetime ? null : currentEnd + seconds;

		await env.DB.prepare(
			`INSERT INTO vip_memberships (discord_id, tier, lifetime, granted_by, reason, started_at, expires_at, active, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
			 ON CONFLICT (discord_id) DO UPDATE SET
			   tier = excluded.tier,
			   lifetime = excluded.lifetime,
			   granted_by = excluded.granted_by,
			   reason = excluded.reason,
			   expires_at = excluded.expires_at,
			   active = 1,
			   updated_at = excluded.updated_at`,
		)
			.bind(
				target,
				text(body.tier, 32) || row?.tier || 'vip',
				lifetime ? 1 : 0,
				actorId,
				text(body.reason, 300) || null,
				now,
				expiresAt,
				now,
			)
			.run();

		await audit(env, actorId, 'vip-grant', target, lifetime ? 'ömür boyu' : `${days} gün`);

		let discord = 'skipped';
		const ids = await resolveIds(env);
		if (!botConfigured(env)) {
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

		return json({ ok: true, discord });
	}

	if (body.action === 'vip-remove') {
		const target = discordId(body.discordId);
		if (!target) return badRequest('Geçerli bir Discord ID gir.');

		await env.DB.prepare('UPDATE vip_memberships SET active = 0, updated_at = ? WHERE discord_id = ?')
			.bind(nowSeconds(), target)
			.run();
		await audit(env, actorId, 'vip-remove', target, text(body.reason, 300) || null);

		let discord = 'skipped';
		const ids = await resolveIds(env);
		if (!botConfigured(env)) {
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
		const mode = body.mode === 'remove' ? 'remove' : 'add';
		if (!target) return badRequest('Geçerli bir Discord ID gir.');

		const ids = await resolveIds(env);
		if (!ids.guildId || !ids.vipRoleId) return badRequest('Sunucu veya VIP rolü ayarlanmamış.');

		try {
			if (mode === 'add') await addMemberRole(env, ids.guildId, target, ids.vipRoleId, `Panel: ${actorId}`);
			else await removeMemberRole(env, ids.guildId, target, ids.vipRoleId, `Panel: ${actorId}`);
			await recordDiscordOk(env, 'vip-role');
		} catch (error) {
			return json({ error: humanError(error) }, 502);
		}

		await audit(env, actorId, mode === 'add' ? 'vip-role-add' : 'vip-role-remove', target);
		return json({ ok: true });
	}

	/* --- duyuru kuyruğu --- */

	if (body.action === 'queue-create') {
		const title = text(body.title, 200);
		const message = text(body.body, 3000);
		if (!title || !message) return badRequest('Başlık ve metin gerekli.');

		const kind = text(body.kind, 32) || 'news';
		const id = crypto.randomUUID();
		const publishedAt = intOrNull(body.publishedAt, 1) || nowSeconds();
		const url = text(body.url, 500) || null;
		if (url && !/^https:\/\//i.test(url)) return badRequest('Bağlantı https olmalı.');

		const fields = lines(body.fields, 8, 300).map((row) => {
			const [name, ...rest] = row.split('|');
			return { name: text(name, 256), value: text(rest.join('|'), 1024) || text(name, 1024), inline: false };
		});

		await env.DB.prepare(
			`INSERT INTO discord_announcements
			   (id, kind, title, body, fields, url, version, published_at, ends_at, sent, approved, cancelled, created_by)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?)`,
		)
			.bind(
				id,
				kind,
				title,
				message,
				JSON.stringify(fields.map((row) => ({ name: row, value: text(row, 1024) }))),
				url,
				text(body.version, 32) || null,
				publishedAt,
				null,
				actorId,
			)
			.run();

		await audit(env, actorId, 'queue-create', id, title);
		return json({ ok: true, id });
	}

	if (body.action === 'queue-approve' || body.action === 'queue-cancel') {
		const id = text(body.id, 64);
		if (!id) return badRequest('Duyuru belirtilmedi.');

		if (body.action === 'queue-approve') {
			const result = await env.DB.prepare(
				'UPDATE discord_announcements SET approved = 1, cancelled = 0 WHERE id = ? AND sent = 0',
			)
				.bind(id)
				.run();
			if (!result.meta?.changes) return json({ error: 'Duyuru bulunamadı veya gönderilmiş.' }, 404);
			await audit(env, actorId, 'queue-approve', id);
			return json({ ok: true });
		}

		const result = await env.DB.prepare(
			'UPDATE discord_announcements SET cancelled = 1, approved = 0 WHERE id = ? AND sent = 0',
		)
			.bind(id)
			.run();
		if (!result.meta?.changes) return json({ error: 'Duyuru bulunamadı veya gönderilmiş.' }, 404);
		await audit(env, actorId, 'queue-cancel', id);
		return json({ ok: true });
	}

	if (body.action === 'queue-send') {
		const id = text(body.id, 64);
		if (!id) return badRequest('Duyuru belirtilmedi.');

		const row = await env.DB.prepare('SELECT * FROM discord_announcements WHERE id = ?').bind(id).first();
		if (!row) return json({ error: 'Duyuru bulunamadı.' }, 404);
		if (row.sent) return badRequest('Bu duyuru zaten gönderildi.');
		if (row.cancelled) return badRequest('İptal edilen duyuru gönderilemez.');
		if (!row.approved) return badRequest('Önce duyuruyu onayla.');

		const ids = await resolveIds(env);
		if (!ids.announceChannelId) return badRequest('Duyuru kanalı ayarlanmamış.');

		const fields = parseJson(row.fields, []) || [];
		const embed = {
			title: row.title,
			description: row.body,
			color: row.kind === 'maintenance' ? 0xf59e0b : row.kind === 'update' ? 0x3b82f6 : 0x22c55e,
			footer: { text: row.version ? `Blockium ${row.version}` : 'Blockium' },
			timestamp: new Date((row.published_at || nowSeconds()) * 1000).toISOString(),
		};
		if (row.url) embed.url = row.url;
		if (fields.length) {
			embed.fields = fields.slice(0, 10).map((field) => ({
				name: text(field.name, 256) || '—',
				value: text(field.value, 1024) || '—',
				inline: Boolean(field.inline),
			}));
		}

		let messageId = null;
		try {
			messageId = await sendChannelMessage(env, ids.announceChannelId, {
				embeds: [embed],
				allowed_mentions: { parse: [] },
			});
			await recordDiscordOk(env, 'announcement');
		} catch (error) {
			const message = humanError(error);
			await env.DB.prepare('UPDATE discord_announcements SET error = ? WHERE id = ?')
				.bind(message, id)
				.run();
			return json({ error: message }, 502);
		}

		await env.DB.prepare(
			'UPDATE discord_announcements SET sent = 1, sent_at = ?, sent_by = ?, error = NULL WHERE id = ?',
		)
			.bind(nowSeconds(), actorId, id)
			.run();

		await audit(env, actorId, 'queue-send', id, messageId || null);
		return json({ ok: true, messageId });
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
