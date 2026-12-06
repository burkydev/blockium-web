/**
 * Discord bot API'si için ince yardımcı katman.
 *
 * Bot tokeni yalnızca ortam değişkeninden okunur (Cloudflare secret). Hatalar
 * durum kodu ve Discord hata metniyle birlikte fırlatılır; panel bunu insan
 * diline çevirir. Token hiçbir yerde loglanmaz.
 */

const API = 'https://discord.com/api/v10';

export class DiscordError extends Error {
	constructor(message, status = 0, code = 'discord_error') {
		super(message);
		this.name = 'DiscordError';
		this.status = status;
		this.code = code;
	}
}

export function botConfigured(env) {
	return Boolean(env?.DISCORD_BOT_TOKEN);
}

/**
 * Bot yetkisiyle istek atar. `Bearer` değil `Bot` öneki kullanılır; yanlış önek
 * Discord tarafından 401 ile reddedilir.
 */
export async function botRequest(env, path, { method = 'GET', body, reason } = {}) {
	const token = env?.DISCORD_BOT_TOKEN;
	if (!token) {
		throw new DiscordError('Discord bot tokeni tanımlı değil.', 0, 'not_configured');
	}

	const headers = {
		authorization: `Bot ${token}`,
		'content-type': 'application/json',
	};
	if (reason) headers['x-audit-log-reason'] = String(reason).slice(0, 200);

	let response;
	try {
		response = await fetch(`${API}${path}`, {
			method,
			headers,
			body: body === undefined ? undefined : JSON.stringify(body),
		});
	} catch (error) {
		throw new DiscordError(`Discord'a ulaşılamadı: ${String(error).slice(0, 120)}`, 0, 'network');
	}

	if (response.status === 204) return null;

	const text = await response.text().catch(() => '');
	let data = null;
	if (text) {
		try {
			data = JSON.parse(text);
		} catch {
			data = null;
		}
	}

	if (!response.ok) {
		const message = data?.message || text.slice(0, 160) || `HTTP ${response.status}`;
		throw new DiscordError(message, response.status, String(data?.code ?? 'discord_error'));
	}

	return data;
}

/** Sunucu ve rol kimlikleri; ortam değişkeni yoksa null. */
export function guildConfig(env) {
	return {
		guildId: env?.DISCORD_GUILD_ID || null,
		memberRoleId: env?.DISCORD_MEMBER_ROLE_ID || null,
	};
}

/** Botun kendisi: token geçerliliğinin en doğrudan kanıtı. */
export async function botIdentity(env) {
	const me = await botRequest(env, '/users/@me');
	return {
		id: me.id,
		username: me.username,
		globalName: me.global_name || null,
		bot: Boolean(me.bot),
		avatar: me.avatar || null,
	};
}

/** Sunucu özeti; bot sunucuda değilse 403/404 döner. */
export async function guildSummary(env, guildId) {
	const guild = await botRequest(env, `/guilds/${guildId}?with_counts=true`);
	return {
		id: guild.id,
		name: guild.name,
		icon: guild.icon || null,
		memberCount: guild.approximate_member_count ?? null,
		presenceCount: guild.approximate_presence_count ?? null,
		ownerId: guild.owner_id || null,
	};
}

export async function guildRoles(env, guildId) {
	const roles = await botRequest(env, `/guilds/${guildId}/roles`);
	return (Array.isArray(roles) ? roles : []).map((role) => ({
		id: role.id,
		name: role.name,
		color: role.color,
		position: role.position,
		managed: Boolean(role.managed),
	}));
}

/**
 * Panelden seçilen rolü verir. Botun "Rolleri Yönet" izni ve rolün botun
 * rolünden aşağıda olması gerekir; aksi halde Discord 403 döner.
 */
export async function addMemberRole(env, guildId, userId, roleId, reason) {
	await botRequest(env, `/guilds/${guildId}/members/${userId}/roles/${roleId}`, {
		method: 'PUT',
		reason,
	});
}

export async function removeMemberRole(env, guildId, userId, roleId, reason) {
	await botRequest(env, `/guilds/${guildId}/members/${userId}/roles/${roleId}`, {
		method: 'DELETE',
		reason,
	});
}

/** Duyuruyu kanala gönderir. Mesaj kimliği döner. */
export async function sendChannelMessage(env, channelId, payload) {
	const message = await botRequest(env, `/channels/${channelId}/messages`, {
		method: 'POST',
		body: payload,
	});
	return message?.id ?? null;
}

/**
 * Panelde "son başarılı Discord sorgusu" olarak gösterilecek zaman damgası.
 * system_state tablosuna yazılır; tablo yoksa sessizce yutulur.
 */
export async function recordDiscordOk(env, label) {
	if (!env?.DB) return;
	const now = Math.floor(Date.now() / 1000);
	await env.DB.prepare(
		`INSERT INTO system_state (key, value, updated_at) VALUES ('discord.last_ok', ?, ?)
		 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
	)
		.bind(JSON.stringify({ label, at: now }), now)
		.run()
		.catch(() => {});
}

export async function readDiscordOk(env) {
	if (!env?.DB) return null;
	const row = await env.DB.prepare("SELECT value, updated_at FROM system_state WHERE key = 'discord.last_ok'")
		.first()
		.catch(() => null);
	if (!row) return null;
	let parsed = null;
	try {
		parsed = JSON.parse(row.value || 'null');
	} catch {
		parsed = null;
	}
	return { label: parsed?.label ?? null, at: row.updated_at };
}

/** system_state üzerinden basit anahtar/değer ayarı (kanal, rol kimliği). */
export async function readSetting(env, key) {
	if (!env?.DB) return null;
	const row = await env.DB.prepare('SELECT value FROM system_state WHERE key = ?')
		.bind(key)
		.first()
		.catch(() => null);
	return row?.value ?? null;
}

export async function writeSetting(env, key, value) {
	const now = Math.floor(Date.now() / 1000);
	await env.DB.prepare(
		`INSERT INTO system_state (key, value, updated_at) VALUES (?, ?, ?)
		 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
	)
		.bind(key, value, now)
		.run();
}

/** Rol/kanal ayarlarını ortam değişkeni + panel ayarı sırasıyla çözer. */
export async function resolveIds(env) {
	const [vipRole, channel] = await Promise.all([
		readSetting(env, 'discord.vip_role_id'),
		readSetting(env, 'discord.announce_channel_id'),
	]);
	return {
		guildId: env.DISCORD_GUILD_ID || null,
		memberRoleId: env.DISCORD_MEMBER_ROLE_ID || null,
		vipRoleId: vipRole || env.DISCORD_VIP_ROLE_ID || null,
		announceChannelId: channel || env.DISCORD_ANNOUNCE_CHANNEL_ID || null,
	};
}
