-- Discord bot entegrasyonu: VIP kaydı, hesap eşleştirme, sürüm ve duyurular.
-- VIP'nin tek gerçek kaynağı burasıdır; Discord rolü tek başına yetki vermez.

CREATE TABLE IF NOT EXISTS vip_memberships (
	discord_id TEXT PRIMARY KEY,
	tier TEXT NOT NULL DEFAULT 'vip',
	lifetime INTEGER NOT NULL DEFAULT 0,
	granted_by TEXT NOT NULL,
	reason TEXT,
	started_at INTEGER NOT NULL,
	expires_at INTEGER,
	active INTEGER NOT NULL DEFAULT 1,
	updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vip_active ON vip_memberships (active, expires_at);

-- Discord kullanıcısı ile Blockium hesabı arasındaki eşleştirme.
-- blockium_id, web tarafındaki kullanıcı adı/oyun içi adıdır.
CREATE TABLE IF NOT EXISTS discord_links (
	discord_id TEXT PRIMARY KEY,
	blockium_id TEXT NOT NULL,
	linked_at INTEGER NOT NULL,
	link_token_hash TEXT,
	updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_discord_links_blockium ON discord_links (blockium_id);

-- Bot tarafından üretilen tek kullanımlık eşleştirme kodları (hash'lenmiş).
CREATE TABLE IF NOT EXISTS discord_link_codes (
	code_hash TEXT PRIMARY KEY,
	discord_id TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	expires_at INTEGER NOT NULL,
	used_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_link_codes_expiry ON discord_link_codes (expires_at);

-- Launcher sürüm kaydı. Bot /version ve otomatik duyuru buradan okur.
CREATE TABLE IF NOT EXISTS launcher_releases (
	version TEXT PRIMARY KEY,
	released_at INTEGER NOT NULL,
	download_url TEXT NOT NULL,
	sha256 TEXT,
	size_bytes INTEGER,
	notes TEXT,
	added TEXT,
	fixed TEXT,
	published INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_releases_time ON launcher_releases (released_at DESC);

-- Botun göndermediği olaylar (launcher güncellemesi, bakım, haber).
CREATE TABLE IF NOT EXISTS discord_announcements (
	id TEXT PRIMARY KEY,
	kind TEXT NOT NULL,
	title TEXT NOT NULL,
	body TEXT NOT NULL,
	fields TEXT,
	url TEXT,
	version TEXT,
	published_at INTEGER NOT NULL,
	ends_at INTEGER,
	sent INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_da_pending ON discord_announcements (sent, published_at);

-- Botun servis anahtarı yalnızca ortam değişkeninde tutulur (BLOCKIUM_API_TOKEN).
-- D1'de anahtar kopyası saklanmaz; yalnızca Hash'lenmiş karşılaştırma yapılır.
