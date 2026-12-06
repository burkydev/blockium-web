import {
	LAUNCHER_TOKEN_TTL_SECONDS,
	json,
	publicUser,
	randomToken,
	sha256Hex,
} from '../../_lib/index.js';
import {
	DISCORD_INVITE,
	guildStatus,
	isPlayAllowed,
	membershipMessage,
} from '../../_lib/discord.js';

/**
 * Second half of the launcher handoff: the launcher swaps the one-time code it
 * received over loopback for a bearer token it can keep. Codes are single use
 * and short lived; tokens are stored hashed only.
 */
export async function onRequestPost({ request, env }) {
	const body = await request.json().catch(() => null);
	const code = typeof body?.code === 'string' ? body.code : '';
	if (!code || code.length > 200) {
		return json({ error: 'missing_code' }, 400);
	}

	const now = Math.floor(Date.now() / 1000);
	const codeHash = await sha256Hex(code);

	const row = await env.DB.prepare(
		'SELECT discord_id, expires_at, used_at FROM launcher_codes WHERE code_hash = ?',
	)
		.bind(codeHash)
		.first();

	if (!row || row.used_at !== null || row.expires_at <= now) {
		return json({ error: 'invalid_code' }, 400);
	}

	const claimed = await env.DB.prepare(
		'UPDATE launcher_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL',
	)
		.bind(now, codeHash)
		.run();

	if (!claimed.meta?.changes) {
		return json({ error: 'invalid_code' }, 400);
	}

	const account = await env.DB.prepare(
		'SELECT discord_id, username, global_name, avatar, created_at, banned, ban_reason FROM users WHERE discord_id = ?',
	)
		.bind(row.discord_id)
		.first();

	if (!account) return json({ error: 'invalid_code' }, 400);
	if (account.banned) return json({ error: 'banned', reason: account.ban_reason }, 403);

	// Oyun kapısı: Discord sunucusunda olmayan launcher tokeni alamaz. Bu
	// yüzden üyelik şartı token üretilmeden önce uygulanır.
	const membership = await guildStatus(env, account.discord_id);
	if (!isPlayAllowed(membership)) {
		const message = membershipMessage(membership);
		return json(
			{
				error: 'discord_required',
				code: message.code,
				message: message.message,
				invite: DISCORD_INVITE,
			},
			403,
		);
	}

	const token = randomToken(32);
	const expiresAt = now + LAUNCHER_TOKEN_TTL_SECONDS;

	await env.DB.prepare(
		'INSERT INTO launcher_tokens (token_hash, discord_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
	)
		.bind(await sha256Hex(token), account.discord_id, now, expiresAt)
		.run();

	return json({
		token,
		expiresAt,
		user: publicUser(account),
	});
}
