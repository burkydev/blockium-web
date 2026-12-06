-- Launcher içeriği: sidebar haberleri ve "Oynayabileceğin sunucular" sekmesi.
-- İkisi de yalnızca panelden yönetilir; launcher yayında olanları okur.

CREATE TABLE IF NOT EXISTS launcher_news (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	title TEXT NOT NULL,
	body TEXT NOT NULL,
	badge TEXT,
	published INTEGER NOT NULL DEFAULT 1,
	created_by TEXT,
	created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_launcher_news_published
	ON launcher_news (published, created_at DESC);

CREATE TABLE IF NOT EXISTS launcher_servers (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL,
	address TEXT NOT NULL,
	description TEXT,
	icon_url TEXT,
	tag TEXT,
	sort_order INTEGER NOT NULL DEFAULT 0,
	published INTEGER NOT NULL DEFAULT 1,
	created_by TEXT,
	created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_launcher_servers_order
	ON launcher_servers (published, sort_order, created_at DESC);
