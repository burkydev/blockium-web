-- Kullanıcıların Profilim bölümünden yüklediği profil fotoğrafları.
-- Yalnızca ekleme yapar; mevcut tablolara dokunmaz. Bir kullanıcının en
-- fazla bir özel avatarı olur; kaldırılınca satır silinir ve Discord
-- avatarına (yoksa baş harfe) geri dönülür.

CREATE TABLE IF NOT EXISTS user_avatars (
	user_id TEXT PRIMARY KEY,
	mime TEXT NOT NULL,
	image BLOB NOT NULL,
	updated_at INTEGER NOT NULL
);
