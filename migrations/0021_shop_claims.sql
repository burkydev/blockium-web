-- Ücretsiz mağaza ürünlerinin hesaplara doğrudan tanımlanması.
-- Her satır bir kullanıcının hesabına eklenmiş tek bir ürünü tutar; ürün
-- adı ve fiyat o günkü haliyle saklanır, ürün sonradan silinse de kayıt kalır.

CREATE TABLE IF NOT EXISTS shop_claims (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	discord_id TEXT NOT NULL,
	product_id INTEGER NOT NULL,
	product_name TEXT NOT NULL,
	price REAL NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_shop_claims_unique ON shop_claims (discord_id, product_id);
CREATE INDEX IF NOT EXISTS idx_shop_claims_user ON shop_claims (discord_id, created_at DESC);
