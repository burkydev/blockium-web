-- Discord sunucu üyeliği kontrolü.
-- Launcher'da oynayabilmek için üyenin Blockium sunucusunda olması zorunludur.
-- Bu tablo yalnızca sorgu sonucunu kısa süreliğine tutar; yetki vermez.

CREATE TABLE IF NOT EXISTS discord_membership (
	discord_id TEXT PRIMARY KEY,
	member INTEGER NOT NULL DEFAULT 0,
	role INTEGER NOT NULL DEFAULT 0,
	pending INTEGER NOT NULL DEFAULT 0,
	reason TEXT,
	checked_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_membership_checked ON discord_membership (checked_at);
