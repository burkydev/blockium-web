-- Tauri updater: yayınlanan sürümün kurulum dosyası imzası.
--
-- Launcher güncellemeyi indirip çalıştırmadan önce imzayı kendi gömülü açık
-- anahtarıyla doğrular. İmza, indirilen dosyanın .sig içeriğidir; şema boşsa
-- launcher o sürümü güncelleme olarak görmez.

ALTER TABLE launcher_releases ADD COLUMN signature TEXT;
