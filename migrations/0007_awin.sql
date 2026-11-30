-- Awin (publisher 3125034): daily PL promotions + catalog of joined programmes. Idempotent: production already has the network and account
-- (created by scripts/add-awin-pl.ts), so everything is INSERT OR IGNORE / WHERE NOT EXISTS and the account is looked up, not assumed.
INSERT OR IGNORE INTO networks (id, name, status, link_hosts, subid_param, docs_url, notes)
VALUES ('awin', 'Awin', 'active', '["awin1.com","zenaps.com"]', 'clickref', 'https://developer.awin.com/', 'publisher API: programmes + promotions; deeplink cread.php?awinmid=&awinaffid=&ued=');
INSERT INTO network_accounts (network_id, label, publisher_ref, secret_names, site_registered_sk, status, notes)
SELECT 'awin', 'rabatmat-pl', '3125034', '["AWIN_API_TOKEN","AWIN_PUBLISHER_ID"]', 0, 'active', 'publisher account 3125034'
WHERE NOT EXISTS (SELECT 1 FROM network_accounts WHERE network_id = 'awin');
INSERT OR IGNORE INTO import_sources (id, network_id, account_id, market, enabled, interval_min, kind, notes)
SELECT 'awin-pl', 'awin', id, 'pl', 1, 1380, 'offers', 'joined PL programmes: active promotions + vouchers (legacy API, 20 calls/min)'
FROM network_accounts WHERE network_id = 'awin' ORDER BY id LIMIT 1;
INSERT OR IGNORE INTO import_sources (id, network_id, account_id, market, enabled, interval_min, kind, notes)
SELECT 'awin-catalog-pl', 'awin', id, 'pl', 1, 1380, 'catalog', 'joined PL programmes (catalog)'
FROM network_accounts WHERE network_id = 'awin' ORDER BY id LIMIT 1;
UPDATE import_sources SET next_run_at = CAST(strftime('%s', date('now', '+1 day') || ' 02:00:00') AS INTEGER) WHERE id IN ('awin-pl', 'awin-catalog-pl') AND next_run_at IS NULL;
