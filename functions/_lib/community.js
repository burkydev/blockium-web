/**
 * Blockium v3 topluluk yardımcıları: rozetler, herkese açık profil, günlük
 * giriş serisi, davet sistemi, jeton cüzdanı ve hesap içi bildirimler.
 *
 * Tüm veriler D1'deki gerçek kayıtlardan okunur/yazılır. Rozet kataloğu,
 * tema anahtarları ve ödül miktarları burada sabittir; istemciden gelen
 * serbest metin veya anahtarlar doğrudan kabul edilmez.
 */

import { detectImageMime, isAdmin, loadVipMembership, publicUser } from './index.js';
import { loadRoles, roleLabels } from './auth.js';

export const REFERRAL_REWARD_REFERRER = 100;
export const REFERRAL_REWARD_REFERRED = 50;
export const MAX_SHOWCASE = 3;
export const MAX_BIO = 280;
export const MAX_BANNER_BYTES = 2 * 1024 * 1024;

export const BADGES = Object.freeze([
	{
		id: 'founder',
		name: 'Blockium Geliştiricisi',
		description: 'Blockium’u geliştiren ekipten biri.',
		icon: 'blockium',
		color: 'gold',
		auto: true,
	},
	{
		id: 'first100',
		name: 'İlk 100',
		description: 'Blockium’a ilk katılan 100 üyeden biri.',
		icon: 'star',
		color: 'navy',
		auto: true,
	},
	{
		id: 'event',
		name: 'Etkinlik Katılımcısı',
		description: 'Bir Blockium etkinliğine katıldı.',
		icon: 'ticket',
		color: 'rose',
		auto: false,
	},
	{
		id: 'streak7',
		name: '7 Gün Seri',
		description: '7 gün üst üste günlük giriş ödülünü aldı.',
		icon: 'fire',
		color: 'amber',
		auto: true,
	},
	{
		id: 'streak30',
		name: '30 Gün Seri',
		description: '30 gün üst üste günlük giriş ödülünü aldı.',
		icon: 'flame',
		color: 'red',
		auto: true,
	},
	{
		id: 'recruiter',
		name: 'Davetçi',
		description: 'En az bir arkadaşını Blockium’a davet etti.',
		icon: 'users',
		color: 'green',
		auto: true,
	},
	{
		id: 'recruiter5',
		name: 'Topluluk Elçisi',
		description: 'En az beş arkadaşını Blockium’a davet etti.',
		icon: 'megaphone',
		color: 'violet',
		auto: true,
	},
]);

export const BADGE_MAP = Object.freeze(Object.fromEntries(BADGES.map((badge) => [badge.id, badge])));

/** Panelden elle verilebilecek rozetler (diğerleri kurallarla otomatik verilir). */
export const MANUAL_BADGE_IDS = Object.freeze(['event']);

export const BANNER_THEMES = Object.freeze([
	{ id: 'navy', label: 'Lacivert', css: 'linear-gradient(135deg, #0f172a 0%, #1e293b 55%, #334155 100%)' },
	{ id: 'gold', label: 'Altın', css: 'linear-gradient(135deg, #8a6a3a 0%, #c5a46d 55%, #efe0c2 100%)' },
	{ id: 'crimson', label: 'Kızıl', css: 'linear-gradient(135deg, #4c0519 0%, #9f1239 55%, #e11d48 100%)' },
	{ id: 'forest', label: 'Orman', css: 'linear-gradient(135deg, #052e16 0%, #166534 55%, #22c55e 100%)' },
	{ id: 'ocean', label: 'Okyanus', css: 'linear-gradient(135deg, #082f49 0%, #0369a1 55%, #38bdf8 100%)' },
	{ id: 'sunset', label: 'Gün Batımı', css: 'linear-gradient(135deg, #431407 0%, #c2410c 55%, #fbbf24 100%)' },
	{ id: 'violet', label: 'Mor', css: 'linear-gradient(135deg, #2e1065 0%, #6d28d9 55%, #c4b5fd 100%)' },
]);

export const ACCENT_THEMES = Object.freeze([
	{ id: 'gold', label: 'Altın', color: '#c5a46d' },
	{ id: 'sky', label: 'Gökyüzü', color: '#38bdf8' },
	{ id: 'rose', label: 'Gül', color: '#fb7185' },
	{ id: 'emerald', label: 'Zümrüt', color: '#34d399' },
	{ id: 'violet', label: 'Lavanta', color: '#a78bfa' },
	{ id: 'amber', label: 'Kehribar', color: '#fbbf24' },
]);

const BANNER_KEYS = BANNER_THEMES.map((item) => item.id);
const ACCENT_KEYS = ACCENT_THEMES.map((item) => item.id);
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function nowSeconds() {
	return Math.floor(Date.now() / 1000);
}

export function utcDay(seconds = nowSeconds()) {
	return new Date(seconds * 1000).toISOString().slice(0, 10);
}

export function previousUtcDay(day) {
	return new Date(Date.parse(`${day}T00:00:00Z`) - 86400 * 1000).toISOString().slice(0, 10);
}

export function cleanText(value, max) {
	return String(value ?? '')
		.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
		.trim()
		.slice(0, max);
}

function safeParseJson(value, fallback) {
	if (!value) return fallback;
	try {
		return JSON.parse(value);
	} catch {
		return fallback;
	}
}

/* ------------------------------- rozetler ------------------------------- */

export function badgeMeta(badgeId) {
	return BADGE_MAP[badgeId] || null;
}

/**
 * Kurala bağlı rozetleri (kurucu, ilk 100, seri, davetçi) kullanıcıya ekler.
 * Var olan rozetlere dokunmaz; elle verilmiş rozetler korunur.
 */
export async function evaluateBadges(env, userId, now = nowSeconds()) {
	if (!env?.DB || !userId) return;

	const statements = [];
	try {
		if (isAdmin(userId)) {
			statements.push(
				env.DB.prepare(
					`INSERT OR IGNORE INTO user_badges (user_id, badge_id, source, granted_by, created_at)
					 VALUES (?, 'founder', 'auto', NULL, ?)`,
				).bind(userId, now),
			);
		}

		const user = await env.DB.prepare('SELECT created_at FROM users WHERE discord_id = ?')
			.bind(userId)
			.first();
		if (user) {
			const rank = await env.DB.prepare(
				`SELECT COUNT(*) AS position FROM users
				 WHERE created_at < ? OR (created_at = ? AND discord_id <= ?)`,
			)
				.bind(user.created_at, user.created_at, userId)
				.first();
			if (rank && Number(rank.position) > 0 && Number(rank.position) <= 100) {
				statements.push(
					env.DB.prepare(
						`INSERT OR IGNORE INTO user_badges (user_id, badge_id, source, granted_by, created_at)
						 VALUES (?, 'first100', 'auto', NULL, ?)`,
					).bind(userId, now),
				);
			}
		}

		const [streak, referrals] = await Promise.all([
			env.DB.prepare('SELECT longest_streak FROM user_streaks WHERE user_id = ?').bind(userId).first(),
			env.DB.prepare('SELECT COUNT(*) AS count FROM referrals WHERE referrer_id = ?').bind(userId).first(),
		]);
		const longest = Number(streak?.longest_streak) || 0;
		const invited = Number(referrals?.count) || 0;
		if (longest >= 7) {
			statements.push(
				env.DB.prepare(
					`INSERT OR IGNORE INTO user_badges (user_id, badge_id, source, granted_by, created_at)
					 VALUES (?, 'streak7', 'auto', NULL, ?)`,
				).bind(userId, now),
			);
		}
		if (longest >= 30) {
			statements.push(
				env.DB.prepare(
					`INSERT OR IGNORE INTO user_badges (user_id, badge_id, source, granted_by, created_at)
					 VALUES (?, 'streak30', 'auto', NULL, ?)`,
				).bind(userId, now),
			);
		}
		if (invited >= 1) {
			statements.push(
				env.DB.prepare(
					`INSERT OR IGNORE INTO user_badges (user_id, badge_id, source, granted_by, created_at)
					 VALUES (?, 'recruiter', 'auto', NULL, ?)`,
				).bind(userId, now),
			);
		}
		if (invited >= 5) {
			statements.push(
				env.DB.prepare(
					`INSERT OR IGNORE INTO user_badges (user_id, badge_id, source, granted_by, created_at)
					 VALUES (?, 'recruiter5', 'auto', NULL, ?)`,
				).bind(userId, now),
			);
		}
	} catch {
		// Tablolar henüz yoksa rozet değerlendirmesi sessizce atlanır.
		return;
	}

	if (statements.length) {
		try {
			await env.DB.batch(statements);
		} catch {
			// Tek tek ekleme hatası diğer rozetleri engellemez.
		}
	}
}

export async function loadUserBadges(env, userId) {
	let rows = [];
	try {
		const result = await env.DB.prepare(
			`SELECT badge_id, source, granted_by, created_at FROM user_badges
			 WHERE user_id = ? ORDER BY created_at ASC, id ASC`,
		)
			.bind(userId)
			.all();
		rows = result.results || [];
	} catch {
		return [];
	}
	return rows
		.map((row) => {
			const meta = badgeMeta(row.badge_id);
			if (!meta) return null;
			return {
				id: meta.id,
				name: meta.name,
				description: meta.description,
				icon: meta.icon,
				color: meta.color,
				source: row.source === 'manual' ? 'manual' : 'auto',
				grantedBy: row.granted_by || null,
				createdAt: row.created_at,
			};
		})
		.filter(Boolean);
}

/** Elle rozet verir (yalnızca MANUAL_BADGE_IDS). `{ ok, already }` döner. */
export async function grantManualBadge(env, userId, badgeId, grantedBy, now = nowSeconds()) {
	if (!MANUAL_BADGE_IDS.includes(badgeId)) return { error: 'Bu rozet elle verilemez.' };
	const user = await env.DB.prepare('SELECT discord_id FROM users WHERE discord_id = ?').bind(userId).first();
	if (!user) return { error: 'Kullanıcı bulunamadı.' };
	const result = await env.DB.prepare(
		`INSERT OR IGNORE INTO user_badges (user_id, badge_id, source, granted_by, created_at)
		 VALUES (?, ?, 'manual', ?, ?)`,
	)
		.bind(userId, badgeId, grantedBy, now)
		.run();
	return { ok: true, already: !(result.meta?.changes > 0) };
}

export async function revokeBadge(env, userId, badgeId) {
	if (!badgeMeta(badgeId)) return { error: 'Bilinmeyen rozet.' };
	const result = await env.DB.prepare('DELETE FROM user_badges WHERE user_id = ? AND badge_id = ?')
		.bind(userId, badgeId)
		.run();
	return { ok: true, removed: result.meta?.changes ?? 0 };
}

/* ------------------------------ jeton cüzdanı ------------------------------ */

export async function creditTokens(env, userId, amount, kind, ref, detail = null, now = nowSeconds()) {
	const value = Number(amount);
	if (!Number.isInteger(value) || value === 0) return { credited: false, balance: null };
	const insert = await env.DB.prepare(
		`INSERT OR IGNORE INTO token_transactions (user_id, amount, kind, ref, detail, created_at)
		 VALUES (?, ?, ?, ?, ?, ?)`,
	)
		.bind(userId, value, String(kind), String(ref), detail, now)
		.run();
	if (!(insert.meta?.changes > 0)) {
		const row = await env.DB.prepare('SELECT balance FROM user_wallets WHERE user_id = ?').bind(userId).first();
		return { credited: false, balance: row ? Number(row.balance) : 0 };
	}
	await env.DB.prepare(
		`INSERT INTO user_wallets (user_id, balance, updated_at) VALUES (?, ?, ?)
		 ON CONFLICT(user_id) DO UPDATE SET
		   balance = user_wallets.balance + excluded.balance,
		   updated_at = excluded.updated_at`,
	)
		.bind(userId, value, now)
		.run();
	const row = await env.DB.prepare('SELECT balance FROM user_wallets WHERE user_id = ?').bind(userId).first();
	return { credited: true, balance: row ? Number(row.balance) : value };
}

export async function loadWallet(env, userId) {
	const [wallet, history] = await Promise.all([
		env.DB.prepare('SELECT balance FROM user_wallets WHERE user_id = ?').bind(userId).first(),
		env.DB.prepare(
			`SELECT id, amount, kind, ref, detail, created_at FROM token_transactions
			 WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 12`,
		)
			.bind(userId)
			.all(),
	]);
	return {
		balance: Number(wallet?.balance) || 0,
		history: (history.results || []).map((row) => ({
			id: row.id,
			amount: row.amount,
			kind: row.kind,
			detail: row.detail || null,
			createdAt: row.created_at,
		})),
	};
}

/* ---------------------------- günlük giriş serisi ---------------------------- */

export function streakReward(streak) {
	return 10 + Math.min(Math.max(Number(streak) || 1, 1), 10) * 5;
}

export async function loadStreak(env, userId, now = nowSeconds()) {
	const row = await env.DB.prepare(
		'SELECT current_streak, longest_streak, last_claim_day, total_claims, updated_at FROM user_streaks WHERE user_id = ?',
	)
		.bind(userId)
		.first();
	const today = utcDay(now);
	const yesterday = previousUtcDay(today);
	const lastDay = row?.last_claim_day || null;
	const current = Number(row?.current_streak) || 0;
	const canClaim = lastDay !== today;
	const nextStreak = lastDay === yesterday ? current + 1 : 1;
	return {
		current,
		longest: Number(row?.longest_streak) || 0,
		lastClaimDay: lastDay,
		totalClaims: Number(row?.total_claims) || 0,
		canClaim,
		nextStreak: canClaim ? nextStreak : current,
		reward: canClaim ? streakReward(nextStreak) : 0,
		today,
		updatedAt: row?.updated_at || null,
	};
}

export async function claimStreak(env, userId, now = nowSeconds()) {
	const state = await loadStreak(env, userId, now);
	if (!state.canClaim) {
		return { error: 'Bugünkü günlük ödülünü zaten aldın. Yarın tekrar gel!', code: 'already_claimed', streak: state };
	}
	const today = state.today;
	const nextStreak = state.nextStreak;
	const longest = Math.max(state.longest, nextStreak);
	const upsert = await env.DB.prepare(
		`INSERT INTO user_streaks (user_id, current_streak, longest_streak, last_claim_day, total_claims, updated_at)
		 VALUES (?, ?, ?, ?, 1, ?)
		 ON CONFLICT(user_id) DO UPDATE SET
		   current_streak = excluded.current_streak,
		   longest_streak = excluded.longest_streak,
		   last_claim_day = excluded.last_claim_day,
		   total_claims = user_streaks.total_claims + 1,
		   updated_at = excluded.updated_at
		 WHERE user_streaks.last_claim_day IS NULL OR user_streaks.last_claim_day != ?`,
	)
		.bind(userId, nextStreak, longest, today, now, today)
		.run();
	if (!(upsert.meta?.changes > 0)) {
		return {
			error: 'Bugünkü günlük ödülünü zaten aldın. Yarın tekrar gel!',
			code: 'already_claimed',
			streak: await loadStreak(env, userId, now),
		};
	}

	const reward = streakReward(nextStreak);
	const wallet = await creditTokens(env, userId, reward, 'streak', `streak:${today}`, `${nextStreak} günlük seri ödülü`, now);
	await evaluateBadges(env, userId, now);
	return {
		ok: true,
		reward,
		balance: wallet.balance,
		streak: await loadStreak(env, userId, now),
		badges: await loadUserBadges(env, userId),
	};
}

/* ------------------------------- davetler ------------------------------- */

export function normalizeReferralCode(value) {
	const code = String(value ?? '')
		.trim()
		.toUpperCase()
		.replace(/[^A-Z0-9]/g, '');
	return code.length >= 4 && code.length <= 16 ? code : null;
}

function generateCode() {
	const bytes = crypto.getRandomValues(new Uint8Array(8));
	let out = '';
	for (const byte of bytes) out += CODE_ALPHABET[byte % CODE_ALPHABET.length];
	return out;
}

export async function ensureReferralCode(env, userId, now = nowSeconds()) {
	const existing = await env.DB.prepare('SELECT code FROM referral_codes WHERE user_id = ?')
		.bind(userId)
		.first();
	if (existing?.code) return existing.code;
	for (let attempt = 0; attempt < 6; attempt += 1) {
		const code = generateCode();
		try {
			await env.DB.prepare(
				'INSERT OR IGNORE INTO referral_codes (user_id, code, uses, created_at) VALUES (?, ?, 0, ?)',
			)
				.bind(userId, code, now)
				.run();
		} catch {
			continue;
		}
		const row = await env.DB.prepare('SELECT code FROM referral_codes WHERE user_id = ?')
			.bind(userId)
			.first();
		if (row?.code) return row.code;
	}
	return null;
}

/**
 * Yeni hesap için davet kodunu işler. Yalnızca yeni hesap oluşturulurken
 * çağrılmalıdır; aynı hesap için ikinci kez ödül yazılmaz.
 */
export async function applyReferral(env, { code, newUserId, now = nowSeconds() }) {
	const normalized = normalizeReferralCode(code);
	if (!normalized || !newUserId) return null;
	try {
		const owner = await env.DB.prepare(
			'SELECT user_id FROM referral_codes WHERE code = ? COLLATE NOCASE',
		)
			.bind(normalized)
			.first();
		if (!owner?.user_id) return null;
		const referrerId = owner.user_id;
		if (referrerId === newUserId) return null;

		await env.DB.prepare(
			`INSERT OR IGNORE INTO referrals
			   (referrer_id, referred_id, code, reward_referrer, reward_referred, created_at)
			 VALUES (?, ?, ?, ?, ?, ?)`,
		)
			.bind(
				referrerId,
				newUserId,
				normalized,
				REFERRAL_REWARD_REFERRER,
				REFERRAL_REWARD_REFERRED,
				now,
			)
			.run();

		// Ödüller yalnızca referans kaydı gerçekten yeni oluşturulduysa yazılır;
		// creditTokens ayrıca (user_id, kind, ref) tekilliğiyle çift ödülü engeller.
		const writable = await env.DB.prepare('SELECT id FROM referrals WHERE referred_id = ?')
			.bind(newUserId)
			.first();
		if (!writable) return null;

		await creditTokens(
			env,
			referrerId,
			REFERRAL_REWARD_REFERRER,
			'referral',
			`referral:referrer:${newUserId}`,
			'Davet edilen arkadaş ödülü',
			now,
		);
		await creditTokens(
			env,
			newUserId,
			REFERRAL_REWARD_REFERRED,
			'referral',
			`referral:referred:${referrerId}`,
			'Davet koduyla katılım ödülü',
			now,
		);
		await env.DB.prepare('UPDATE referral_codes SET uses = uses + 1 WHERE user_id = ?')
			.bind(referrerId)
			.run();
		await evaluateBadges(env, referrerId, now);
		return {
			referrerId,
			rewardReferrer: REFERRAL_REWARD_REFERRER,
			rewardReferred: REFERRAL_REWARD_REFERRED,
		};
	} catch {
		return null;
	}
}

export async function loadReferralState(env, userId, now = nowSeconds()) {
	const code = await ensureReferralCode(env, userId, now);
	const [summary, recent] = await Promise.all([
		env.DB.prepare(
			`SELECT COUNT(*) AS invited, COALESCE(SUM(reward_referrer), 0) AS earned
			 FROM referrals WHERE referrer_id = ?`,
		)
			.bind(userId)
			.first(),
		env.DB.prepare(
			`SELECT r.referred_id, r.created_at, r.reward_referrer, u.username, u.global_name
			 FROM referrals r LEFT JOIN users u ON u.discord_id = r.referred_id
			 WHERE r.referrer_id = ? ORDER BY r.created_at DESC LIMIT 10`,
		)
			.bind(userId)
			.all(),
	]);
	return {
		code,
		link: code ? `/hesap/?ref=${code}` : '/hesap/',
		invited: Number(summary?.invited) || 0,
		earned: Number(summary?.earned) || 0,
		rewardReferrer: REFERRAL_REWARD_REFERRER,
		rewardReferred: REFERRAL_REWARD_REFERRED,
		recent: (recent.results || []).map((row) => ({
			username: row.username || 'Bilinmeyen',
			globalName: row.global_name || null,
			createdAt: row.created_at,
			reward: row.reward_referrer,
		})),
	};
}

/* ------------------------------ profil ------------------------------ */

export async function loadProfileRow(env, userId) {
	const row = await env.DB.prepare(
		'SELECT bio, banner, accent, showcase_json, updated_at FROM user_profiles WHERE user_id = ?',
	)
		.bind(userId)
		.first();
	if (!row) {
		return { bio: '', banner: 'navy', accent: 'gold', showcase: [], updatedAt: null };
	}
	const showcase = safeParseJson(row.showcase_json, []);
	return {
		bio: row.bio || '',
		banner: BANNER_KEYS.includes(row.banner) ? row.banner : 'navy',
		accent: ACCENT_KEYS.includes(row.accent) ? row.accent : 'gold',
		showcase: Array.isArray(showcase) ? showcase.filter((id) => typeof id === 'string').slice(0, MAX_SHOWCASE) : [],
		updatedAt: row.updated_at || null,
	};
}

export async function loadEquippedCape(env, userId) {
	try {
		const row = await env.DB.prepare(
			`SELECT c.id, c.name FROM user_capes uc JOIN capes c ON c.id = uc.cape_id
			 WHERE uc.discord_id = ? AND c.active = 1`,
		)
			.bind(userId)
			.first();
		if (!row) return null;
		return { id: row.id, name: row.name, url: `/api/capes/${row.id}.png` };
	} catch {
		return null;
	}
}

export function validateProfileInput(input, ownedBadgeIds) {
	const bio = cleanText(input?.bio, MAX_BIO + 1);
	if (bio.length > MAX_BIO) return { error: `Biyografi en fazla ${MAX_BIO} karakter olabilir.` };
	const banner = String(input?.banner ?? 'navy');
	if (!BANNER_KEYS.includes(banner)) return { error: 'Geçersiz banner teması.' };
	const accent = String(input?.accent ?? 'gold');
	if (!ACCENT_KEYS.includes(accent)) return { error: 'Geçersiz vurgu rengi.' };

	const seen = new Set();
	const showcase = [];
	const requested = Array.isArray(input?.showcase) ? input.showcase : [];
	for (const item of requested) {
		const id = String(item || '');
		if (seen.has(id)) continue;
		if (!badgeMeta(id)) return { error: 'Vitrinde bilinmeyen bir rozet var.' };
		if (ownedBadgeIds && !ownedBadgeIds.has(id)) {
			return { error: 'Vitrine yalnızca kazandığın rozetleri ekleyebilirsin.' };
		}
		seen.add(id);
		if (showcase.length < MAX_SHOWCASE) showcase.push(id);
	}
	if (requested.length > MAX_SHOWCASE + 3) return { error: 'Vitrinde en fazla 3 rozet gösterilebilir.' };
	return { bio, banner, accent, showcase };
}

export async function saveProfile(env, userId, input, now = nowSeconds()) {
	await evaluateBadges(env, userId, now);
	const [badges, current] = await Promise.all([
		loadUserBadges(env, userId),
		loadProfileRow(env, userId),
	]);
	// İstemci banner teması göndermiyorsa mevcut değer korunur (VIP banner
	// görselleri ayrı uç noktadan yönetilir).
	const merged = {
		...(input && typeof input === 'object' ? input : {}),
		banner: input?.banner ?? current.banner,
	};
	const validated = validateProfileInput(merged, new Set(badges.map((badge) => badge.id)));
	if (validated.error) return validated;
	await env.DB.prepare(
		`INSERT INTO user_profiles (user_id, bio, banner, accent, showcase_json, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?)
		 ON CONFLICT(user_id) DO UPDATE SET
		   bio = excluded.bio,
		   banner = excluded.banner,
		   accent = excluded.accent,
		   showcase_json = excluded.showcase_json,
		   updated_at = excluded.updated_at`,
	)
		.bind(userId, validated.bio, validated.banner, validated.accent, JSON.stringify(validated.showcase), now)
		.run();
	return { ok: true, profile: { ...validated, updatedAt: now } };
}

/* --------------------------- VIP profil banner'ı --------------------------- */

export function bannerUrlFor(userId, stamp) {
	return stamp ? `/api/banner/${encodeURIComponent(userId)}?v=${stamp}` : null;
}

async function loadBannerStamp(env, userId) {
	try {
		const row = await env.DB.prepare('SELECT updated_at FROM user_banners WHERE user_id = ?')
			.bind(userId)
			.first();
		return row?.updated_at || null;
	} catch {
		// 0020 migration'ı henüz uygulanmadıysa banner yok sayılır.
		return null;
	}
}

export async function saveBanner(env, userId, dataUrl, now = nowSeconds()) {
	const vip = await loadVipMembership(env, userId).catch(() => ({ vip: false }));
	if (!vip.vip) {
		return { error: 'Banner görseli yalnızca VIP üyelere açıktır.', code: 'vip_required', status: 403 };
	}
	const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
	if (!match) return { error: 'Geçersiz görsel verisi.' };
	let bytes;
	try {
		const binary = atob(match[1].replace(/\s+/g, ''));
		bytes = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
	} catch {
		return { error: 'Görsel çözümlenemedi.' };
	}
	if (!bytes.length) return { error: 'Görsel boş.' };
	if (bytes.length > MAX_BANNER_BYTES) return { error: 'Banner görseli en fazla 2 MB olabilir.' };
	const mime = detectImageMime(bytes);
	if (!mime) return { error: 'Yalnızca PNG, JPEG veya WebP görsel yükleyebilirsin.' };
	try {
		await env.DB.prepare(
			`INSERT INTO user_banners (user_id, mime, image, updated_at) VALUES (?, ?, ?, ?)
			 ON CONFLICT(user_id) DO UPDATE SET
			   mime = excluded.mime,
			   image = excluded.image,
			   updated_at = excluded.updated_at`,
		)
			.bind(userId, mime, bytes, now)
			.run();
	} catch {
		return { error: 'Banner kaydedilemedi. Lütfen tekrar dene.' };
	}
	return { ok: true, bannerUrl: bannerUrlFor(userId, now), updatedAt: now };
}

export async function removeBanner(env, userId) {
	const vip = await loadVipMembership(env, userId).catch(() => ({ vip: false }));
	if (!vip.vip) {
		return { error: 'Banner görseli yalnızca VIP üyelere açıktır.', code: 'vip_required', status: 403 };
	}
	try {
		await env.DB.prepare('DELETE FROM user_banners WHERE user_id = ?').bind(userId).run();
	} catch {
		return { error: 'Banner kaldırılamadı. Lütfen tekrar dene.' };
	}
	return { ok: true };
}

/* ------------------------------ bildirimler ------------------------------ */

export async function loadNotifications(env, userId, userCreatedAt, limit = 40) {
	const { results } = await env.DB.prepare(
		`SELECT n.id, n.title, n.body, n.kind, n.link, n.target_user_id, n.created_at,
		        r.read_at
		 FROM user_notifications n
		 LEFT JOIN notification_reads r ON r.notification_id = n.id AND r.user_id = ?
		 WHERE n.active = 1
		   AND (n.target_user_id IS NULL OR n.target_user_id = ?)
		   AND n.created_at >= ?
		 ORDER BY n.created_at DESC, n.id DESC
		 LIMIT ?`,
	)
		.bind(userId, userId, Number(userCreatedAt) || 0, limit)
		.all();
	return (results || []).map((row) => ({
		id: row.id,
		title: row.title,
		body: row.body,
		kind: row.kind || 'info',
		link: row.link || null,
		targeted: Boolean(row.target_user_id),
		createdAt: row.created_at,
		read: Boolean(row.read_at),
		readAt: row.read_at || null,
	}));
}

export async function markNotificationRead(env, userId, userCreatedAt, notificationId, now = nowSeconds()) {
	const row = await env.DB.prepare(
		`SELECT id FROM user_notifications
		 WHERE id = ? AND active = 1
		   AND (target_user_id IS NULL OR target_user_id = ?)
		   AND created_at >= ?`,
	)
		.bind(notificationId, userId, Number(userCreatedAt) || 0)
		.first();
	if (!row) return { error: 'Bildirim bulunamadı.' };
	await env.DB.prepare(
		'INSERT OR IGNORE INTO notification_reads (notification_id, user_id, read_at) VALUES (?, ?, ?)',
	)
		.bind(notificationId, userId, now)
		.run();
	return { ok: true };
}

export async function markAllNotificationsRead(env, userId, userCreatedAt, now = nowSeconds()) {
	const result = await env.DB.prepare(
		`INSERT OR IGNORE INTO notification_reads (notification_id, user_id, read_at)
		 SELECT n.id, ?, ? FROM user_notifications n
		 WHERE n.active = 1
		   AND (n.target_user_id IS NULL OR n.target_user_id = ?)
		   AND n.created_at >= ?`,
	)
		.bind(userId, now, userId, Number(userCreatedAt) || 0)
		.run();
	return { ok: true, marked: result.meta?.changes ?? 0 };
}

/* --------------------------- herkese açık profil --------------------------- */

export async function loadPublicProfile(env, username) {
	const handle = String(username ?? '').trim();
	if (!/^[A-Za-z0-9_.]{3,20}$/.test(handle)) return null;
	const user = await env.DB.prepare(
		`SELECT u.discord_id, u.username, u.global_name, u.avatar, u.created_at, u.banned,
		        COALESCE(u.provider, 'discord') AS provider,
		        (SELECT updated_at FROM user_avatars a WHERE a.user_id = u.discord_id) AS avatar_updated_at
		 FROM users u WHERE u.username = ? COLLATE NOCASE LIMIT 1`,
	)
		.bind(handle)
		.first();
	if (!user || user.banned) return null;

	const now = nowSeconds();
	await evaluateBadges(env, user.discord_id, now);
	const [profile, badges, vip, streakRow, cape, roles, referrals, wallet, bannerStamp] = await Promise.all([
		loadProfileRow(env, user.discord_id),
		loadUserBadges(env, user.discord_id),
		loadVipMembership(env, user.discord_id).catch(() => ({
			vip: false,
			vipTier: null,
			vipUntil: null,
			vipLifetime: false,
		})),
		loadStreak(env, user.discord_id, now),
		loadEquippedCape(env, user.discord_id),
		loadRoles(env, user.discord_id).catch(() => new Set()),
		env.DB.prepare('SELECT COUNT(*) AS count FROM referrals WHERE referrer_id = ?')
			.bind(user.discord_id)
			.first()
			.catch(() => ({ count: 0 })),
		env.DB.prepare('SELECT balance FROM user_wallets WHERE user_id = ?')
			.bind(user.discord_id)
			.first()
			.catch(() => null),
		loadBannerStamp(env, user.discord_id),
	]);

	const owned = new Set(badges.map((badge) => badge.id));
	const showcase = profile.showcase.filter((id) => owned.has(id));
	const base = publicUser(user);
	const created = Number(user.created_at) || 0;

	return {
		profile: {
			username: user.username,
			globalName: user.global_name || null,
			avatarUrl: base.avatarUrl,
			createdAt: user.created_at,
			bio: profile.bio,
			banner: profile.banner,
			bannerUrl: vip.vip && bannerStamp ? bannerUrlFor(user.discord_id, bannerStamp) : null,
			accent: profile.accent,
			showcase,
			badges,
			streak: { current: streakRow.current, longest: streakRow.longest },
			equippedCape: cape,
			roles: roleLabels(roles),
			...vip,
			invited: Number(referrals?.count) || 0,
			tokens: Number(wallet?.balance) || 0,
		},
		meta: {
			joinedYear: created ? new Date(created * 1000).getUTCFullYear() : null,
			memberNumber: null,
		},
	};
}

/* ------------------------------ toplu durum ------------------------------ */

export async function loadCommunityState(env, user, now = nowSeconds()) {
	await evaluateBadges(env, user.discord_id, now);
	const [profile, badges, streak, wallet, referral, notifications, cape, roles, vip, bannerStamp] = await Promise.all([
		loadProfileRow(env, user.discord_id),
		loadUserBadges(env, user.discord_id),
		loadStreak(env, user.discord_id, now),
		loadWallet(env, user.discord_id),
		loadReferralState(env, user.discord_id, now),
		loadNotifications(env, user.discord_id, user.created_at, 40),
		loadEquippedCape(env, user.discord_id),
		loadRoles(env, user.discord_id).catch(() => new Set()),
		loadVipMembership(env, user.discord_id).catch(() => ({
			vip: false,
			vipTier: null,
			vipUntil: null,
			vipLifetime: false,
		})),
		loadBannerStamp(env, user.discord_id),
	]);
	const owned = new Set(badges.map((badge) => badge.id));
	return {
		profile: {
			...profile,
			bannerUrl: vip.vip && bannerStamp ? bannerUrlFor(user.discord_id, bannerStamp) : null,
			showcase: profile.showcase.filter((id) => owned.has(id)),
			showcaseRaw: profile.showcase,
		},
		badges,
		badgeCatalog: BADGES,
		bannerThemes: BANNER_THEMES,
		accentThemes: ACCENT_THEMES,
		streak,
		wallet,
		referral,
		notifications,
		unread: notifications.filter((item) => !item.read).length,
		equippedCape: cape,
		roles: [...roles],
		roleLabels: roleLabels(roles),
		profilePath: `/u/${encodeURIComponent(user.username)}/`,
		vip: Boolean(vip.vip),
		vipTier: vip.vipTier,
		vipUntil: vip.vipUntil,
		vipLifetime: vip.vipLifetime,
		hasBanner: Boolean(vip.vip && bannerStamp),
		serverTime: now,
	};
}
