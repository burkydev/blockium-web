-- Blockium accounts, sessions, moderation and site content.
-- Applied once per database; never edit an applied migration.

CREATE TABLE IF NOT EXISTS users (
	discord_id TEXT PRIMARY KEY,
	username TEXT NOT NULL,
	global_name TEXT,
	avatar TEXT,
	created_at INTEGER NOT NULL,
	last_login_at INTEGER NOT NULL,
	banned INTEGER NOT NULL DEFAULT 0,
	ban_reason TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
	token_hash TEXT PRIMARY KEY,
	discord_id TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	expires_at INTEGER NOT NULL,
	user_agent TEXT,
	ip_country TEXT,
	FOREIGN KEY (discord_id) REFERENCES users (discord_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (discord_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS audit_log (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	actor_discord_id TEXT NOT NULL,
	action TEXT NOT NULL,
	target TEXT,
	detail TEXT,
	created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log (created_at DESC);

CREATE TABLE IF NOT EXISTS announcements (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	title TEXT NOT NULL,
	body TEXT NOT NULL,
	created_by TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	published INTEGER NOT NULL DEFAULT 1
);
