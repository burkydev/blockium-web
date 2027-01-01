-- VIP üyelere özel profil banner görselleri.
-- Görsel D1'de BLOB olarak tutulur; tür yükleme sırasında sihirli baytlardan
-- doğrulanır. Banner yalnızca aktif VIP üyelikte görüntülenir.
CREATE TABLE IF NOT EXISTS user_banners (
	user_id TEXT PRIMARY KEY,
	mime TEXT NOT NULL,
	image BLOB NOT NULL,
	updated_at INTEGER NOT NULL
);
