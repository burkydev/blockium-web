-- Pelerin dokuları artık herhangi bir PNG olabilir (ör. 16x16 amblem).
-- Görünen arka yüz, piksel koordinatlarında saklanan bir kırpma çerçevesiyle
-- tanımlanır; böylece panelde sürükleyerek hizalanan sonuç sitede, hesap
-- sayfasında ve launcher galerisinde birebir aynı görünür.

ALTER TABLE capes ADD COLUMN tex_width INTEGER NOT NULL DEFAULT 64;
ALTER TABLE capes ADD COLUMN tex_height INTEGER NOT NULL DEFAULT 32;
ALTER TABLE capes ADD COLUMN crop_x REAL NOT NULL DEFAULT 1;
ALTER TABLE capes ADD COLUMN crop_y REAL NOT NULL DEFAULT 1;
ALTER TABLE capes ADD COLUMN crop_w REAL NOT NULL DEFAULT 10;
ALTER TABLE capes ADD COLUMN crop_h REAL NOT NULL DEFAULT 16;

-- Varsayılanlar eski 64x32 dokulari dogru sekilde karsilar: gorunen arka yuz
-- x 1-11, y 1-17. Diger boyuttaki kayitlar admin panelinden bir kez duzenlenip
-- kaydedildiginde gercek doku boyutu ve cercevesi yazilir.
