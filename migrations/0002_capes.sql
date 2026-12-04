-- Free cape gallery: admins upload textures, members pick one.
-- Textures are small PNG files (64x32), so storing them in D1 keeps the
-- setup to a single binding with no extra bucket to provision.

CREATE TABLE IF NOT EXISTS capes (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL,
	texture BLOB NOT NULL,
	mime TEXT NOT NULL DEFAULT 'image/png',
	created_by TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS user_capes (
	discord_id TEXT PRIMARY KEY,
	cape_id INTEGER,
	updated_at INTEGER NOT NULL,
	FOREIGN KEY (discord_id) REFERENCES users (discord_id) ON DELETE CASCADE,
	FOREIGN KEY (cape_id) REFERENCES capes (id) ON DELETE SET NULL
);
