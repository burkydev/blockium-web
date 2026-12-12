-- "Oyun İçi Server" kategorisi: bu sunucular launcher tarafından her kurulumun
-- servers.dat dosyasına yazılır, oyunda sunucu listesinde görünür ve oyuncu
-- tarafından silinemez. Launcher listesinde de yıldızla işaretlenir.

ALTER TABLE launcher_servers ADD COLUMN ingame INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_launcher_servers_ingame
	ON launcher_servers (ingame, published, sort_order);
