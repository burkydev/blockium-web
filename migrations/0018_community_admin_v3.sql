-- Blockium v3.0.0 topluluk ve yönetim özellikleri.
-- Yalnızca ekleme yapar; mevcut tablolara ve verilere dokunmaz.
-- Yeni tablolar: profil özelleştirme, rozetler, günlük seri, davetler,
-- jeton cüzdanı/hareketleri ve hesap içi bildirimler.

-- ---------------------------------------------------------------------------
-- Herkese açık profil özelleştirme: kısa biyografi, banner/renk teması ve
-- rozet vitrini. Tema anahtarları uygulama tarafında sabit listeden doğrulanır.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_profiles (
	user_id TEXT PRIMARY KEY,
	bio TEXT NOT NULL DEFAULT '',
	banner TEXT NOT NULL DEFAULT 'navy',
	accent TEXT NOT NULL DEFAULT 'gold',
	showcase_json TEXT NOT NULL DEFAULT '[]',
	updated_at INTEGER NOT NULL,
	FOREIGN KEY (user_id) REFERENCES users (discord_id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- Rozetler: katalog uygulama kodunda sabittir; burada kullanıcıya verilmiş
-- rozetler tutulur. `source`: 'auto' (kural gereği) veya 'manual' (panel).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_badges (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id TEXT NOT NULL,
	badge_id TEXT NOT NULL,
	source TEXT NOT NULL DEFAULT 'auto',
	granted_by TEXT,
	created_at INTEGER NOT NULL,
	FOREIGN KEY (user_id) REFERENCES users (discord_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_badges_unique ON user_badges (user_id, badge_id);
CREATE INDEX IF NOT EXISTS idx_user_badges_badge ON user_badges (badge_id, created_at);

-- ---------------------------------------------------------------------------
-- Günlük giriş serisi (UTC günü). `last_claim_day` YYYY-MM-DD biçimindedir.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_streaks (
	user_id TEXT PRIMARY KEY,
	current_streak INTEGER NOT NULL DEFAULT 0,
	longest_streak INTEGER NOT NULL DEFAULT 0,
	last_claim_day TEXT,
	total_claims INTEGER NOT NULL DEFAULT 0,
	updated_at INTEGER NOT NULL,
	FOREIGN KEY (user_id) REFERENCES users (discord_id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- Jeton cüzdanı ve hareket defteri. Her hareket (user_id, kind, ref) ile
-- tekil tutulur; aynı olayın iki kez ödül yazması engellenir.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_wallets (
	user_id TEXT PRIMARY KEY,
	balance INTEGER NOT NULL DEFAULT 0,
	updated_at INTEGER NOT NULL,
	FOREIGN KEY (user_id) REFERENCES users (discord_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS token_transactions (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id TEXT NOT NULL,
	amount INTEGER NOT NULL,
	kind TEXT NOT NULL,
	ref TEXT NOT NULL,
	detail TEXT,
	created_at INTEGER NOT NULL,
	FOREIGN KEY (user_id) REFERENCES users (discord_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_token_transactions_unique ON token_transactions (user_id, kind, ref);
CREATE INDEX IF NOT EXISTS idx_token_transactions_user ON token_transactions (user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Davet / referans sistemi. Her kullanıcının bir davet kodu olur; davet
-- edilen hesap başına en fazla bir referans kaydı tutulur (referred_id tekil).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS referral_codes (
	user_id TEXT PRIMARY KEY,
	code TEXT NOT NULL,
	uses INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	FOREIGN KEY (user_id) REFERENCES users (discord_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_referral_codes_code ON referral_codes (code COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS referrals (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	referrer_id TEXT NOT NULL,
	referred_id TEXT NOT NULL,
	code TEXT NOT NULL,
	reward_referrer INTEGER NOT NULL DEFAULT 0,
	reward_referred INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	FOREIGN KEY (referrer_id) REFERENCES users (discord_id) ON DELETE CASCADE,
	FOREIGN KEY (referred_id) REFERENCES users (discord_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_referrals_referred ON referrals (referred_id);
CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals (referrer_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Hesap içi bildirim merkezi. `target_user_id` NULL ise tüm kullanıcılara
-- yayınlanır; doluysa yalnızca o kullanıcıya görünür. Silme yumuşaktır.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_notifications (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	title TEXT NOT NULL,
	body TEXT NOT NULL,
	kind TEXT NOT NULL DEFAULT 'info',
	link TEXT,
	target_user_id TEXT,
	created_by TEXT,
	created_at INTEGER NOT NULL,
	active INTEGER NOT NULL DEFAULT 1,
	FOREIGN KEY (target_user_id) REFERENCES users (discord_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_user_notifications_active ON user_notifications (active, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_notifications_target ON user_notifications (target_user_id, active, created_at DESC);

CREATE TABLE IF NOT EXISTS notification_reads (
	notification_id INTEGER NOT NULL,
	user_id TEXT NOT NULL,
	read_at INTEGER NOT NULL,
	PRIMARY KEY (notification_id, user_id),
	FOREIGN KEY (notification_id) REFERENCES user_notifications (id) ON DELETE CASCADE,
	FOREIGN KEY (user_id) REFERENCES users (discord_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_notification_reads_user ON notification_reads (user_id, read_at DESC);
