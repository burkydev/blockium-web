-- Sunucu yayın süresi. expires_at NULL ise kalıcı sayılır.
-- Süresi dolan kayıtlar silinmez; launcher listesinde görünmez, panelde
-- "Süresi doldu" olarak işaretlenir. Böylece yanlış süre girilirse geri alınabilir.

ALTER TABLE launcher_servers ADD COLUMN expires_at INTEGER;

CREATE INDEX IF NOT EXISTS idx_launcher_servers_expiry
	ON launcher_servers (expires_at);
