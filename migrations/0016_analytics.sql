-- Yönetim paneli analitiği: sayfa görüntüleme, indirme, güncelleme kontrolü ve
-- giriş/kayıt olayları. Yalnızca ekleme yapar; mevcut tablolara dokunmaz.
-- Hiçbir tabloda ham IP, çerez ya da kişisel kimlik saklanmaz: ziyaretçi
-- yalnızca günlük dönen, geri döndürülemez bir özet (visitor_hash) ile sayılır.

-- Launcher kurucu (.exe) indirmeleri: 'site' = sitedeki indirme bölümü,
-- 'launcher' = launcher'ın otomatik güncelleme paketi.
CREATE TABLE IF NOT EXISTS download_events (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	kind TEXT NOT NULL,
	release_id INTEGER,
	version TEXT,
	created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_download_events_time ON download_events (created_at);
CREATE INDEX IF NOT EXISTS idx_download_events_kind_time ON download_events (kind, created_at);

-- Launcher otomatik güncelleme kontrolleri.
-- result: 'update' (yeni sürüm sunuldu), 'uptodate' (güncel), 'none' (yayında paket yok)
CREATE TABLE IF NOT EXISTS update_checks (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	current_version TEXT,
	result TEXT NOT NULL,
	version TEXT,
	created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_update_checks_time ON update_checks (created_at);

-- Site sayfası görüntülemeleri.
CREATE TABLE IF NOT EXISTS page_views (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	path TEXT NOT NULL,
	visitor_hash TEXT NOT NULL,
	device TEXT,
	browser TEXT,
	referrer TEXT,
	created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_page_views_time ON page_views (created_at);
CREATE INDEX IF NOT EXISTS idx_page_views_path_time ON page_views (path, created_at);
CREATE INDEX IF NOT EXISTS idx_page_views_visitor_time ON page_views (visitor_hash, path, created_at);

-- Giriş ve kayıt olayları.
-- kind: 'login' | 'register', provider: 'password' | 'discord'
CREATE TABLE IF NOT EXISTS auth_events (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id TEXT,
	kind TEXT NOT NULL,
	provider TEXT,
	created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_events_time ON auth_events (created_at);
CREATE INDEX IF NOT EXISTS idx_auth_events_kind_time ON auth_events (kind, created_at);
