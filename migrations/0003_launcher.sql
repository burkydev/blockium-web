-- Launcher sign-in: the browser finishes the Discord flow and hands the
-- launcher a one-time code over loopback, which it exchanges for a long-lived
-- bearer token. Raw values are never stored, only their SHA-256 hashes.

CREATE TABLE IF NOT EXISTS launcher_codes (
	code_hash TEXT PRIMARY KEY,
	discord_id TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	expires_at INTEGER NOT NULL,
	used_at INTEGER,
	FOREIGN KEY (discord_id) REFERENCES users (discord_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_launcher_codes_expiry ON launcher_codes (expires_at);

CREATE TABLE IF NOT EXISTS launcher_tokens (
	token_hash TEXT PRIMARY KEY,
	discord_id TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	expires_at INTEGER NOT NULL,
	last_used_at INTEGER,
	FOREIGN KEY (discord_id) REFERENCES users (discord_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_launcher_tokens_user ON launcher_tokens (discord_id);
CREATE INDEX IF NOT EXISTS idx_launcher_tokens_expiry ON launcher_tokens (expires_at);
