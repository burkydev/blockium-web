import {
	audit,
	badRequest,
	currentUser,
	discordRequest,
	isAdmin,
	json,
	publicUser,
} from '../_lib/index.js';

/** Admin guard: every route below re-checks the Discord ID on the server. */
async function requireAdmin(request, env) {
	const user = await currentUser(request, env);
	if (!user) return { error: json({ error: 'Giriş yapmalısın.' }, 401) };
	if (!isAdmin(user.discord_id)) return { error: json({ error: 'Yetkin yok.' }, 403) };
	return { user };
}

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

	if (view === 'users') {
		const search = (url.searchParams.get('q') || '').trim();
		const statement = search
			? env.DB.prepare(
					`SELECT discord_id, username, global_name, avatar, created_at, last_login_at, banned, ban_reason
					 FROM users
					 WHERE username LIKE ? OR global_name LIKE ? OR discord_id = ?
					 ORDER BY last_login_at DESC LIMIT 100`,
				).bind(`%${search}%`, `%${search}%`, search)
			: env.DB.prepare(
					`SELECT discord_id, username, global_name, avatar, created_at, last_login_at, banned, ban_reason
					 FROM users ORDER BY last_login_at DESC LIMIT 100`,
				);

		const { results } = await statement.all();
		return json({
			view,
			users: (results || []).map((row) => ({
				...publicUser(row),
				lastLoginAt: row.last_login_at,
			})),
		});
	}

	if (view === 'audit') {
		const { results } = await env.DB.prepare(
			'SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 100',
		).all();
		return json({ view, entries: results || [] });
	}

	if (view === 'discord') {
		// Live Discord data: proves the bot token works and the member is in the guild.
		if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID) {
			return json({ view, configured: false, members: [] });
		}
		try {
			const members = await discordRequest(
				env,
				`/guilds/${env.DISCORD_GUILD_ID}/members?limit=100`,
			);
			const guild = await discordRequest(env, `/guilds/${env.DISCORD_GUILD_ID}?with_counts=true`);
			return json({
				view,
				configured: true,
				guild: { name: guild.name, memberCount: guild.approximate_member_count },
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
			return json({ view, configured: true, error: String(error).slice(0, 300), members: [] }, 502);
		}
	}

	const totals = await env.DB.batch([
		env.DB.prepare('SELECT COUNT(*) AS count FROM users'),
		env.DB.prepare('SELECT COUNT(*) AS count FROM sessions WHERE expires_at > ?').bind(
			Math.floor(Date.now() / 1000),
		),
		env.DB.prepare('SELECT COUNT(*) AS count FROM users WHERE banned = 1'),
		env.DB.prepare('SELECT COUNT(*) AS count FROM announcements'),
	]);

	const recent = await env.DB.prepare(
		'SELECT discord_id, username, global_name, avatar, last_login_at FROM users ORDER BY last_login_at DESC LIMIT 8',
	).all();

	return json({
		view: 'overview',
		viewer: publicUser(guard.user),
		stats: {
			users: totals[0].results?.[0]?.count ?? 0,
			activeSessions: totals[1].results?.[0]?.count ?? 0,
			banned: totals[2].results?.[0]?.count ?? 0,
			announcements: totals[3].results?.[0]?.count ?? 0,
		},
		recent: (recent.results || []).map((row) => ({
			...publicUser(row),
			lastLoginAt: row.last_login_at,
		})),
	});
}

export async function onRequestPost({ request, env }) {
	const guard = await requireAdmin(request, env);
	if (guard.error) return guard.error;

	const body = await request.json().catch(() => null);
	if (!body?.action) return badRequest('Eylem belirtilmedi.');

	if (body.action === 'ban' || body.action === 'unban') {
		const target = String(body.discordId || '');
		if (!target) return badRequest('Hedef kullanıcı yok.');
		if (isAdmin(target)) return badRequest('Başka bir yöneticiyi yasaklayamazsın.');

		const banned = body.action === 'ban' ? 1 : 0;
		const reason = body.action === 'ban' ? String(body.reason || '').slice(0, 300) : null;

		await env.DB.prepare('UPDATE users SET banned = ?, ban_reason = ? WHERE discord_id = ?')
			.bind(banned, reason, target)
			.run();

		if (banned) {
			await env.DB.prepare('DELETE FROM sessions WHERE discord_id = ?').bind(target).run();
		}

		await audit(env, guard.user.discord_id, body.action, target, reason);
		return json({ ok: true });
	}

	if (body.action === 'kill-sessions') {
		const target = String(body.discordId || '');
		if (!target) return badRequest('Hedef kullanıcı yok.');
		await env.DB.prepare('DELETE FROM sessions WHERE discord_id = ?').bind(target).run();
		await audit(env, guard.user.discord_id, 'kill-sessions', target);
		return json({ ok: true });
	}

	if (body.action === 'announce') {
		const title = String(body.title || '').trim().slice(0, 120);
		const text = String(body.body || '').trim().slice(0, 4000);
		if (!title || !text) return badRequest('Başlık ve metin gerekli.');

		await env.DB.prepare(
			'INSERT INTO announcements (title, body, created_by, created_at, published) VALUES (?, ?, ?, ?, 1)',
		)
			.bind(title, text, guard.user.discord_id, Math.floor(Date.now() / 1000))
			.run();

		await audit(env, guard.user.discord_id, 'announce', title);
		return json({ ok: true });
	}

	if (body.action === 'delete-announcement') {
		const id = Number(body.id);
		if (!Number.isInteger(id)) return badRequest('Geçersiz duyuru.');
		await env.DB.prepare('DELETE FROM announcements WHERE id = ?').bind(id).run();
		await audit(env, guard.user.discord_id, 'delete-announcement', String(id));
		return json({ ok: true });
	}

	return badRequest('Bilinmeyen eylem.');
}
