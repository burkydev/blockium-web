-- Ortak hesap sistemi, güvenli güncelleme paketleri, kozmetikler, MFA ve
-- hız sınırlama. Mevcut tablolar korunur; yalnızca ekleme yapılır.

-- ---------------------------------------------------------------------------
-- Ortak hesaplar (kullanıcı adı + şifre ve Discord aynı `users` satırını
-- paylaşır). Yerel şifre hesapları `local:<rastgele>` kimliğiyle saklanır.
-- ---------------------------------------------------------------------------
ALTER TABLE users ADD COLUMN provider TEXT NOT NULL DEFAULT 'discord';

CREATE TABLE IF NOT EXISTS auth_credentials (
	user_id TEXT PRIMARY KEY,
	username_norm TEXT NOT NULL,
	password_hash TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	FOREIGN KEY (user_id) REFERENCES users (discord_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_credentials_username ON auth_credentials (username_norm);
CREATE INDEX IF NOT EXISTS idx_users_username_nocase ON users (username COLLATE NOCASE);

-- Oturum rotasyonu için ek alanlar (erişim anahtarı kısa ömürlü tutulabilir).
ALTER TABLE sessions ADD COLUMN rotated_from TEXT;
ALTER TABLE sessions ADD COLUMN last_used_at INTEGER;

-- ---------------------------------------------------------------------------
-- Hız sınırlama (giriş, kayıt ve diğer hassas uçlar için).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rate_limits (
	key TEXT PRIMARY KEY,
	count INTEGER NOT NULL,
	reset_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_reset ON rate_limits (reset_at);

-- ---------------------------------------------------------------------------
-- Yönetici MFA (TOTP) ve kritik işlemler için yeniden kimlik doğrulama.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS admin_mfa (
	user_id TEXT PRIMARY KEY,
	secret TEXT NOT NULL,
	confirmed INTEGER NOT NULL DEFAULT 0,
	recovery_hashes TEXT NOT NULL DEFAULT '[]',
	created_at INTEGER NOT NULL,
	confirmed_at INTEGER
);

CREATE TABLE IF NOT EXISTS admin_stepups (
	token_hash TEXT PRIMARY KEY,
	user_id TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_stepups_user ON admin_stepups (user_id, expires_at);

-- Rol tabanlı yetkilendirme. `owner` yalnızca yerleşik ADMIN_IDS'tir; `admin`
-- rolü sahip tarafından verilebilir. Yetki her istekte veritabanından okunur.
CREATE TABLE IF NOT EXISTS admin_roles (
	user_id TEXT NOT NULL,
	role TEXT NOT NULL,
	active INTEGER NOT NULL DEFAULT 1,
	granted_by TEXT,
	created_at INTEGER NOT NULL,
	PRIMARY KEY (user_id, role)
);

-- ---------------------------------------------------------------------------
-- A) Launcher Site Güncellemesi: siteden indirilen launcher kurucusu/exe.
-- Eski sürüm, yeni sürüm doğrulanana kadar silinmez (active = 0 kalır).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS site_releases (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	version TEXT NOT NULL,
	notes TEXT,
	filename TEXT NOT NULL,
	size_bytes INTEGER NOT NULL,
	sha256 TEXT NOT NULL,
	parts INTEGER NOT NULL,
	signature TEXT,
	uploaded_by TEXT NOT NULL,
	uploaded_at INTEGER NOT NULL,
	published_at INTEGER,
	published_by TEXT,
	active INTEGER NOT NULL DEFAULT 0,
	deleted_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_site_releases_active ON site_releases (active, published_at DESC);

CREATE TABLE IF NOT EXISTS site_release_parts (
	release_id INTEGER NOT NULL,
	part_index INTEGER NOT NULL,
	data TEXT NOT NULL,
	PRIMARY KEY (release_id, part_index),
	FOREIGN KEY (release_id) REFERENCES site_releases (id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- B) Launcher Güncelleme: mevcut kurulumlar için imzalı otomatik güncelleme
-- paketi. Manifest sunucuda Ed25519 ile imzalanır; özel anahtar yalnızca
-- gizli ortam değişkenindedir (UPDATE_SIGNING_KEY).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS launcher_updates (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	version TEXT NOT NULL,
	notes TEXT NOT NULL DEFAULT '',
	filename TEXT NOT NULL,
	size_bytes INTEGER NOT NULL,
	sha256 TEXT NOT NULL,
	parts INTEGER NOT NULL,
	manifest TEXT NOT NULL,
	signature TEXT NOT NULL,
	key_id TEXT,
	uploaded_by TEXT NOT NULL,
	uploaded_at INTEGER NOT NULL,
	published_at INTEGER,
	published_by TEXT,
	active INTEGER NOT NULL DEFAULT 0,
	deleted_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_launcher_updates_active ON launcher_updates (active, published_at DESC);

CREATE TABLE IF NOT EXISTS launcher_update_parts (
	update_id INTEGER NOT NULL,
	part_index INTEGER NOT NULL,
	data TEXT NOT NULL,
	PRIMARY KEY (update_id, part_index),
	FOREIGN KEY (update_id) REFERENCES launcher_updates (id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- Launcher oyuncu görünümleri (skin / pelerin / kanat).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cosmetics_profiles (
	user_id TEXT PRIMARY KEY,
	player TEXT,
	skin TEXT,
	slim INTEGER NOT NULL DEFAULT 0,
	cape_json TEXT,
	wings_json TEXT,
	wings_open INTEGER NOT NULL DEFAULT 0,
	wing_speed REAL NOT NULL DEFAULT 1,
	updated_at INTEGER NOT NULL,
	FOREIGN KEY (user_id) REFERENCES users (discord_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cosmetics_updated ON cosmetics_profiles (updated_at DESC);
