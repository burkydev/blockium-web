-- Launcher güncellemesini yalnızca belirli bir internet IP'sindeki
-- bilgisayarlara hedeflemek için (test yayını). NULL/boş = herkes.
ALTER TABLE launcher_updates ADD COLUMN target_ip TEXT;
