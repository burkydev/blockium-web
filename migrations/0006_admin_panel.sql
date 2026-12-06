-- Yönetim paneli: sürüm notları, duyuru onay kuyruğu, denetim filtreleri
-- ve Discord sağlık durumu için ek alanlar.
-- Mevcut satırlar varsayılanlarla uyumlu kalır; botun pending ucu çalışmaya
-- devam eder.

-- Panelden yazılan duyurular önce onay bekler. Bot yalnızca approved = 1
-- olanları görür; bu yüzden varsayılan 1 (eski davranış korunur).
ALTER TABLE discord_announcements ADD COLUMN approved INTEGER NOT NULL DEFAULT 1;
ALTER TABLE discord_announcements ADD COLUMN cancelled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE discord_announcements ADD COLUMN created_by TEXT;
ALTER TABLE discord_announcements ADD COLUMN sent_at INTEGER;
ALTER TABLE discord_announcements ADD COLUMN sent_by TEXT;
ALTER TABLE discord_announcements ADD COLUMN error TEXT;

CREATE INDEX IF NOT EXISTS idx_da_state ON discord_announcements (cancelled, approved, sent);

-- Denetim kaydında "kim / hangi eylem / tarih" filtresi hızlı çalışsın.
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_log (actor_discord_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log (action, created_at DESC);

-- Sürüm listesi panelde tarih sırasıyla okunuyor.
CREATE INDEX IF NOT EXISTS idx_releases_published ON launcher_releases (published, released_at DESC);

-- Discord sorgularının son başarılı/başarısız zamanı ve sağlık önbelleği.
CREATE TABLE IF NOT EXISTS system_state (
	key TEXT PRIMARY KEY,
	value TEXT,
	updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_expiry_user ON sessions (discord_id, expires_at);
