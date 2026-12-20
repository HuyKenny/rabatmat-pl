CREATE INDEX IF NOT EXISTS flyer_pages_media_id ON flyer_pages(media_id);
CREATE INDEX IF NOT EXISTS articles_cover_media_id ON articles(cover_media_id) WHERE cover_media_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS campaigns_network_market_fetched ON campaigns(network_id, market, fetched_at);
CREATE INDEX IF NOT EXISTS stores_market_domain ON stores(market, domain);
