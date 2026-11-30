-- Reference data: affiliate networks and the shared publisher accounts as of 2026-10-15.
-- Statuses reflect what was verified against the live APIs on that day (docs/AFFILIATE-INTEGRATIONS.md).
-- Secrets are NOT here — only the names of Worker secrets the import Worker reads.

INSERT INTO networks (id, name, status, link_hosts, subid_param, docs_url, notes) VALUES
  ('ehub', 'eHUB', 'active', '["ehub.cz"]', NULL, 'https://ehub.cz/', 'API v3 vouchers + campaigns; deeplink click.php?…&desturl='),
  ('cj', 'CJ Affiliate', 'active', '["dpbolvw.net","anrdoezrs.net","kqzyfj.com","jdoqocy.com","tkqlhce.com","emjcd.com","ftjcfx.com","afcyhf.com"]', 'sid', 'https://developers.cj.com/', 'link-search v2 (XML); deeplink ?url='),
  ('affiliateport', 'AffiliatePort / AffiliateClub', 'active', '["affiliateport.eu","affiliateport.com","scaletrk.com"]', NULL, NULL, 'public coupon feed board.affiliateclub.cz; tracking link ignores url='),
  ('affial', 'Affial (PAP)', 'unverified', '["affial.com"]', NULL, NULL, 'XML feed kupony_feed.xml; tracking params a_aid/a_bid'),
  ('dognet', 'Dognet', 'unverified', '["go.dognet.com","dognet.com","dognet.sk","dognet.cz"]', NULL, 'https://api.app.dognet.com/', 'channel must be registered for rabatmat.pl (own PL ad channel)');

INSERT INTO network_accounts (network_id, label, publisher_ref, secret_names, site_registered_sk, status, notes) VALUES
  ('ehub', 'shared-publisher', NULL, '["EHUB_PUBLISHER_ID","EHUB_API_KEY"]', 0, 'active', 'shared account across portfolio sites; no PL sub-ID'),
  ('cj', 'shared-website', NULL, '["CJ_API_KEY","CJ_WEBSITE_ID"]', 0, 'active', 'CID shared with kakapo/uverko; links carry the rabatmat.pl website PID (own CJ website, to be set)'),
  ('affiliateport', 'public-feed', '5453', '[]', 0, 'active', 'shared partner id 5453'),
  ('affial', 'public-feed', NULL, '["AFFIAL_AID"]', 0, 'unverified', 'feed has no tracking links; a_aid appended by adapter'),
  ('dognet', 'channel-rabatmat-pl', NULL, '["DOGNET_EMAIL","DOGNET_PASSWORD","DOGNET_CHANNEL_CODE"]', 0, 'unverified', 'needs an own PL ad channel for rabatmat.pl');

INSERT INTO import_sources (id, network_id, account_id, market, enabled, interval_min, notes)
SELECT 'ehub-sk', 'ehub', id, 'pl', 1, 360, 'valid vouchers of PL campaigns' FROM network_accounts WHERE network_id = 'ehub';
INSERT INTO import_sources (id, network_id, account_id, market, enabled, interval_min, notes)
SELECT 'cj-sk', 'cj', id, 'pl', 1, 360, 'coupon/free-shipping links targeted at PL' FROM network_accounts WHERE network_id = 'cj';
INSERT INTO import_sources (id, network_id, account_id, market, enabled, interval_min, notes)
SELECT 'affiliateport-sk', 'affiliateport', id, 'pl', 1, 360, 'public feed, locale=pl' FROM network_accounts WHERE network_id = 'affiliateport';
INSERT INTO import_sources (id, network_id, account_id, market, enabled, interval_min, notes)
SELECT 'affial-sk', 'affial', id, 'pl', 1, 720, 'XML feed, locale=pl' FROM network_accounts WHERE network_id = 'affial';
INSERT INTO import_sources (id, network_id, account_id, market, enabled, interval_min, notes)
SELECT 'dognet-sk', 'dognet', id, 'pl', 0, 720, 'disabled until rabatmat.pl has its own Dognet channel' FROM network_accounts WHERE network_id = 'dognet';
