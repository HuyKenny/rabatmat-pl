-- Catalog import: all Polish shops of every network (stores without coupons too) + where each logo comes from.
ALTER TABLE brands ADD COLUMN logo_source_url TEXT;
ALTER TABLE import_sources ADD COLUMN kind TEXT NOT NULL DEFAULT 'offers' CHECK (kind IN ('offers', 'catalog'));
ALTER TABLE stores ADD COLUMN restricted_reason TEXT;   -- adult / gambling / dating: never auto-published

INSERT INTO import_sources (id, network_id, account_id, market, enabled, interval_min, kind, notes)
SELECT n.id || '-catalog-sk', n.id, a.id, 'pl', 1, 1440, 'catalog', 'all PL shops of the network (catalog), publish only approved campaigns'
FROM networks n JOIN network_accounts a ON a.network_id = n.id;
INSERT INTO networks (id, name, status, link_hosts, subid_param, docs_url, notes)
VALUES ('espoluprace', 'eSpolupráce (HasOffers)', 'active', '["go2cloud.org","espoluprace.cz"]', NULL, 'https://developers.tune.com/', 'Affiliate_Offer.findAll + generateTrackingLink')
ON CONFLICT (id) DO NOTHING;
INSERT INTO network_accounts (network_id, label, publisher_ref, secret_names, site_registered_sk, status, notes)
VALUES ('espoluprace', 'shared-account', NULL, '["ESPOLUPRACE_NETWORK_ID","ESPOLUPRACE_API_KEY"]', 0, 'active', 'shared account; catalog only (no coupon feed)');
INSERT INTO import_sources (id, network_id, account_id, market, enabled, interval_min, kind, notes)
SELECT 'espoluprace-catalog-sk', 'espoluprace', id, 'pl', 1, 1440, 'catalog', 'PL offers of the network' FROM network_accounts WHERE network_id = 'espoluprace';
-- the shared Dognet channel is accepted for PL (one shared account for all networks)
UPDATE import_sources SET enabled = 1 WHERE id = 'dognet-sk';
UPDATE networks SET status = 'active' WHERE id IN ('dognet', 'affial');
UPDATE network_accounts SET status = 'active' WHERE network_id IN ('dognet', 'affial');
