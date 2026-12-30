-- Sponsor sunucu etkileşimleri: sitede/launcher'da adres kopyalama ve
-- launcher'da "sunucuya katıl" tıklaması. Yalnızca ekleme yapar; mevcut
-- tablolara dokunmaz. Ham IP saklanmaz: ziyaretçi yalnızca sunucuya özel,
-- geri döndürülemez bir özetle (visitor_hash) sayılır.

CREATE TABLE IF NOT EXISTS server_events (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	server_id INTEGER NOT NULL,
	kind TEXT NOT NULL, -- 'copy' | 'join'
	source TEXT NOT NULL DEFAULT 'site', -- 'site' | 'launcher'
	visitor_hash TEXT NOT NULL,
	created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_server_events_server_kind
	ON server_events (server_id, kind, source);
CREATE INDEX IF NOT EXISTS idx_server_events_time
	ON server_events (created_at);
