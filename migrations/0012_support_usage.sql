-- Blocky AI destek: IP başına saatlik mesaj sayacı.
-- Ham IP saklanmaz; yalnızca SHA-256 özeti tutulur ve eski pencereler
-- bir sonraki istekte sıfırlanır.

CREATE TABLE IF NOT EXISTS support_usage (
	ip_hash TEXT PRIMARY KEY,
	window_start INTEGER NOT NULL,
	count INTEGER NOT NULL DEFAULT 0
);
