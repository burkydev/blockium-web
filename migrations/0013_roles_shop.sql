-- Kullanıcı rol etiketleri (yönetici, owner, yetkili vb.) ve mağaza.
-- VIP etiketi burada tutulmaz; aktif VIP üyeliği olan kullanıcılara
-- uygulama tarafından otomatik eklenir.

CREATE TABLE IF NOT EXISTS user_roles (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	discord_id TEXT NOT NULL,
	label TEXT NOT NULL,
	color TEXT NOT NULL DEFAULT 'gold',
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_by TEXT,
	created_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_roles_unique ON user_roles (discord_id, label);
CREATE INDEX IF NOT EXISTS idx_user_roles_user ON user_roles (discord_id, sort_order);

CREATE TABLE IF NOT EXISTS shop_categories (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL,
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_shop_categories_name ON shop_categories (name);

CREATE TABLE IF NOT EXISTS shop_products (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	category_id INTEGER NOT NULL,
	name TEXT NOT NULL,
	description TEXT,
	badge TEXT,
	price REAL NOT NULL DEFAULT 0,
	sale_price REAL,
	image BLOB NOT NULL,
	image_mime TEXT NOT NULL DEFAULT 'image/png',
	image_width INTEGER,
	image_height INTEGER,
	sort_order INTEGER NOT NULL DEFAULT 0,
	active INTEGER NOT NULL DEFAULT 1,
	created_by TEXT,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_shop_products_category ON shop_products (category_id, sort_order, created_at DESC);

INSERT OR IGNORE INTO shop_categories (name, sort_order, created_at) VALUES ('VIP', 1, unixepoch());
INSERT OR IGNORE INTO shop_categories (name, sort_order, created_at) VALUES ('Kozmetik', 2, unixepoch());
