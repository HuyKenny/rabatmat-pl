-- Rabatmat.pl — initial (copied from kuponmat.sk) schema (D1 / SQLite).
-- Conventions: timestamps are UTC unix seconds (INTEGER); money is INTEGER minor units (cents);
-- percentages are basis points (1500 = 15 %). Every market-specific row carries `market`.
-- `locked_fields` = JSON array of column names an editor changed by hand; imports never overwrite them.

PRAGMA foreign_keys = ON;

CREATE TABLE markets (
  code TEXT PRIMARY KEY,                 -- 'pl'
  name TEXT NOT NULL,
  locale TEXT NOT NULL,                  -- 'pl-PL'
  currency TEXT NOT NULL,                -- 'PLN'
  timezone TEXT NOT NULL,                -- 'Europe/Warsaw'
  site_url TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
INSERT INTO markets (code, name, locale, currency, timezone, site_url, active)
VALUES ('pl', 'Polska', 'pl-PL', 'PLN', 'Europe/Warsaw', 'https://rabatmat.pl', 1);

CREATE TABLE settings (
  market TEXT NOT NULL REFERENCES markets(code),
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (market, key)
);
INSERT INTO settings (market, key, value, updated_at) VALUES
  ('pl', 'data_version', '1', unixepoch()),
  ('pl', 'site_name', 'Rabatmat', unixepoch()),
  ('pl', 'operator_json', '{}', unixepoch()),
  ('pl', 'top_demand_store_ids', '[]', unixepoch()),
  ('pl', 'home_quick_links', '[]', unixepoch()),
  ('pl', 'bf_status_json', '{}', unixepoch());

-- Brand = the company behind the shop, shared across markets (logo, name). Not shown on its own.
CREATE TABLE brands (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  root_domain TEXT,                      -- 'notino' style key without TLD, for matching
  logo_key TEXT,                         -- R2 key
  logo_w INTEGER,
  logo_h INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Store = the brand's shop in one market (notino.sk). Everything visible on /sklep/{slug}/.
CREATE TABLE stores (
  id INTEGER PRIMARY KEY,
  market TEXT NOT NULL REFERENCES markets(code),
  brand_id INTEGER REFERENCES brands(id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  domain TEXT,                           -- 'notino.sk'
  homepage_url TEXT,                     -- plain shop URL (never an affiliate URL)
  logo_key TEXT,                         -- overrides brand logo
  logo_w INTEGER,
  logo_h INTEGER,
  kind TEXT NOT NULL DEFAULT 'eshop' CHECK (kind IN ('eshop', 'service', 'finance', 'travel', 'software', 'casino')),
  bucket TEXT,                           -- directory filter group (/sklepy/?kategoria=)
  intro TEXT,
  description_html TEXT,                 -- sanitised editorial HTML
  seo_title TEXT,
  seo_description TEXT,
  faq_json TEXT,                         -- [{q,a}] editorial; empty = generated FAQ
  location TEXT,                         -- "lat,lng" of the operator's seat (map card)
  casino_license TEXT,                   -- SK licence reference (PL); casino stores never publish without it
  free_shipping_from_minor INTEGER,      -- verified free-shipping threshold for PL (PLN grosze), editorial
  priority INTEGER NOT NULL DEFAULT 0,
  featured INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'review', 'published', 'hidden')),
  preferred_campaign_id INTEGER,
  locked_fields TEXT NOT NULL DEFAULT '[]',
  search_norm TEXT NOT NULL DEFAULT '',  -- lower-case, no diacritics, for search
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  published_at INTEGER,
  UNIQUE (market, slug)
);
CREATE INDEX stores_market_status_name ON stores (market, status, name);
CREATE INDEX stores_brand ON stores (brand_id);

CREATE TABLE categories (
  id INTEGER PRIMARY KEY,
  market TEXT NOT NULL REFERENCES markets(code),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description_html TEXT,
  seo_title TEXT,
  seo_description TEXT,
  faq_json TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,     -- = category_hide on CZ (kept out of menus/lists)
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'hidden')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (market, slug)
);

CREATE TABLE store_categories (
  store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (store_id, category_id)
);
CREATE INDEX store_categories_cat ON store_categories (category_id, store_id);

-- Affiliate networks and the accounts we hold in them. No secrets here: only the NAMES of Worker secrets.
CREATE TABLE networks (
  id TEXT PRIMARY KEY,                   -- 'ehub', 'cj', 'dognet', 'affiliateport', 'affial'
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unverified' CHECK (status IN ('active', 'unverified', 'inactive', 'blocked')),
  link_hosts TEXT NOT NULL DEFAULT '[]', -- JSON: tracking hosts that identify this network
  subid_param TEXT,                      -- query parameter for click id, only when documented
  docs_url TEXT,
  notes TEXT
);

CREATE TABLE network_accounts (
  id INTEGER PRIMARY KEY,
  network_id TEXT NOT NULL REFERENCES networks(id),
  label TEXT NOT NULL,
  publisher_ref TEXT,                    -- non-secret identifier (publisher id, channel code)
  secret_names TEXT NOT NULL DEFAULT '[]', -- JSON list of Worker secret names this account needs
  site_registered_sk INTEGER NOT NULL DEFAULT 0, -- rabatmat.pl registered as its own site/channel
  status TEXT NOT NULL DEFAULT 'unverified' CHECK (status IN ('active', 'unverified', 'inactive', 'blocked')),
  notes TEXT,
  UNIQUE (network_id, label)
);

CREATE TABLE campaigns (
  id INTEGER PRIMARY KEY,
  network_id TEXT NOT NULL REFERENCES networks(id),
  account_id INTEGER NOT NULL REFERENCES network_accounts(id),
  market TEXT NOT NULL REFERENCES markets(code),
  external_id TEXT NOT NULL,
  name TEXT NOT NULL,
  web_url TEXT,
  country TEXT,                          -- as reported by the network
  approval_status TEXT NOT NULL DEFAULT 'unknown' CHECK (approval_status IN ('approved', 'pending', 'rejected', 'not_joined', 'unknown')),
  coupon_allowed TEXT NOT NULL DEFAULT 'unknown' CHECK (coupon_allowed IN ('yes', 'no', 'unknown')),
  restrictions_text TEXT,
  store_id INTEGER REFERENCES stores(id) ON DELETE SET NULL,
  priority INTEGER NOT NULL DEFAULT 0,
  tracking_url TEXT,                     -- network's default link for the campaign (no deeplink)
  deeplink_template TEXT,                -- e.g. 'https://ehub.cz/system/scripts/click.php?a_aid=…&a_bid=…&desturl={url}'
  fetched_at INTEGER,
  locked_fields TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL,
  UNIQUE (network_id, account_id, market, external_id)
);
CREATE INDEX campaigns_store ON campaigns (store_id);

-- Offers: coupons and deals. Feed data and editorial overrides live in the same row; `locked_fields`
-- protects editor-changed columns. publish_status (our decision) is separate from campaign approval
-- (network decision), market_status (is it valid in SK?) and verify_status (did a human test the code?).
CREATE TABLE offers (
  id INTEGER PRIMARY KEY,
  market TEXT NOT NULL REFERENCES markets(code),
  store_id INTEGER REFERENCES stores(id) ON DELETE SET NULL,
  source TEXT NOT NULL CHECK (source IN ('feed', 'manual')),
  network_id TEXT REFERENCES networks(id),
  account_id INTEGER REFERENCES network_accounts(id),
  campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL,
  external_id TEXT,
  dedup_key TEXT NOT NULL UNIQUE,        -- feed: network|account|campaign|market|external_id ; manual: manual:<id>
  type TEXT NOT NULL CHECK (type IN ('code', 'deal', 'printable', 'bonus')),
  title TEXT NOT NULL,
  description TEXT,
  conditions TEXT,
  code TEXT,
  discount_kind TEXT CHECK (discount_kind IN ('percent', 'amount', 'free_shipping', 'gift', 'other')),
  discount_value INTEGER,                -- percent: basis points; amount: minor units of `currency`
  currency TEXT,
  min_order_minor INTEGER,
  starts_at INTEGER,
  ends_at INTEGER,
  ends_date_only INTEGER NOT NULL DEFAULT 0, -- source gave a date without time → ends_at = end of that day in source_tz
  source_tz TEXT,
  target_url TEXT,                       -- plain destination (shop page)
  affiliate_url TEXT,                    -- tracking URL from the network
  link_status TEXT NOT NULL DEFAULT 'unknown' CHECK (link_status IN ('affiliate', 'non_affiliate_intentional', 'missing', 'unknown')),
  exclusive INTEGER NOT NULL DEFAULT 0,
  fetched_at INTEGER,                    -- last time an import saw this row (NOT a verification)
  last_seen_run_id INTEGER,
  missing_since INTEGER,                 -- first complete import that no longer listed it
  publish_status TEXT NOT NULL DEFAULT 'review' CHECK (publish_status IN ('draft', 'review', 'published', 'hidden', 'removed')),
  market_status TEXT NOT NULL DEFAULT 'unclear' CHECK (market_status IN ('confirmed', 'unclear', 'rejected')),
  market_evidence TEXT,                  -- JSON list of reasons
  verify_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verify_status IN ('unverified', 'verified', 'failed')),
  verified_at INTEGER,
  verified_by TEXT,
  verify_note TEXT,
  priority INTEGER NOT NULL DEFAULT 0,
  featured INTEGER NOT NULL DEFAULT 0,
  locked_fields TEXT NOT NULL DEFAULT '[]',
  raw_hash TEXT,
  raw_json TEXT,
  votes_up INTEGER NOT NULL DEFAULT 0,
  votes_down INTEGER NOT NULL DEFAULT 0,
  search_norm TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  published_at INTEGER
);
CREATE INDEX offers_store_pub ON offers (store_id, publish_status, ends_at);
CREATE INDEX offers_market_pub ON offers (market, publish_status, ends_at);
CREATE INDEX offers_market_pub_created ON offers (market, publish_status, created_at);
CREATE INDEX offers_campaign ON offers (campaign_id);
CREATE INDEX offers_review ON offers (market, publish_status, market_status, updated_at);

CREATE TABLE article_categories (
  id INTEGER PRIMARY KEY,
  market TEXT NOT NULL REFERENCES markets(code),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  UNIQUE (market, slug)
);

CREATE TABLE media (
  id INTEGER PRIMARY KEY,
  market TEXT NOT NULL REFERENCES markets(code),
  r2_key TEXT NOT NULL UNIQUE,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  alt TEXT,
  sha256 TEXT,
  purpose TEXT NOT NULL DEFAULT 'article' CHECK (purpose IN ('logo', 'article', 'flyer', 'other')),
  created_by TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE articles (
  id INTEGER PRIMARY KEY,
  market TEXT NOT NULL REFERENCES markets(code),
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  excerpt TEXT,
  body_html TEXT NOT NULL DEFAULT '',    -- sanitised on save
  cover_media_id INTEGER REFERENCES media(id) ON DELETE SET NULL,
  category_id INTEGER REFERENCES article_categories(id) ON DELETE SET NULL,
  author TEXT,
  seo_title TEXT,
  seo_description TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'hidden')),
  published_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (market, slug)
);
CREATE INDEX articles_market_status ON articles (market, status, published_at);

-- Info and legal pages editable in the admin (kontakt, podmienky, ochrana údajov).
CREATE TABLE pages (
  id INTEGER PRIMARY KEY,
  market TEXT NOT NULL REFERENCES markets(code),
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  body_html TEXT NOT NULL DEFAULT '',
  seo_title TEXT,
  seo_description TEXT,
  kind TEXT NOT NULL DEFAULT 'info' CHECK (kind IN ('info', 'legal')),
  noindex INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'hidden')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (market, slug)
);

-- Flyers (letáky): chain → flyer → pages (images in R2). Manual upload only for SK (no scrapers yet).
CREATE TABLE flyer_chains (
  id INTEGER PRIMARY KEY,
  market TEXT NOT NULL REFERENCES markets(code),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  website TEXT,
  store_id INTEGER REFERENCES stores(id) ON DELETE SET NULL,
  intro TEXT,
  seo_title TEXT,
  seo_description TEXT,
  disabled INTEGER NOT NULL DEFAULT 0,   -- = km_lo_vypnuto: chain pages return 404
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (market, slug)
);

CREATE TABLE flyers (
  id INTEGER PRIMARY KEY,
  market TEXT NOT NULL REFERENCES markets(code),
  chain_id INTEGER NOT NULL REFERENCES flyer_chains(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  valid_from TEXT NOT NULL,              -- 'YYYY-MM-DD' (local date in market timezone)
  valid_to TEXT NOT NULL,                -- inclusive local date
  page_count INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'hidden')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (market, slug)
);
CREATE INDEX flyers_chain ON flyers (chain_id, status, valid_to);
CREATE INDEX flyers_market ON flyers (market, status, valid_to);

CREATE TABLE flyer_pages (
  flyer_id INTEGER NOT NULL REFERENCES flyers(id) ON DELETE CASCADE,
  page_no INTEGER NOT NULL,
  media_id INTEGER NOT NULL REFERENCES media(id),
  PRIMARY KEY (flyer_id, page_no)
);

-- Akcie podľa produktu: prices typed in from a flyer (no OCR for SK).
CREATE TABLE product_deals (
  id INTEGER PRIMARY KEY,
  market TEXT NOT NULL REFERENCES markets(code),
  product_slug TEXT NOT NULL,
  product_name TEXT NOT NULL,
  chain_id INTEGER NOT NULL REFERENCES flyer_chains(id) ON DELETE CASCADE,
  flyer_id INTEGER REFERENCES flyers(id) ON DELETE SET NULL,
  price_minor INTEGER NOT NULL,
  old_price_minor INTEGER,
  unit TEXT,
  valid_from TEXT NOT NULL,
  valid_to TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'hidden')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX product_deals_product ON product_deals (market, product_slug, valid_to);

-- Imports
CREATE TABLE import_sources (
  id TEXT PRIMARY KEY,                   -- 'ehub-sk'
  network_id TEXT NOT NULL REFERENCES networks(id),
  account_id INTEGER NOT NULL REFERENCES network_accounts(id),
  market TEXT NOT NULL REFERENCES markets(code),
  enabled INTEGER NOT NULL DEFAULT 0,
  interval_min INTEGER NOT NULL DEFAULT 360,
  next_run_at INTEGER NOT NULL DEFAULT 0,
  lock_owner TEXT,
  lock_until INTEGER,
  cursor_json TEXT,                      -- checkpoint of the run in progress
  current_run_id INTEGER,
  last_success_at INTEGER,
  last_full_success_at INTEGER,
  last_full_count INTEGER,               -- items fetched by the last complete run (deactivation guard)
  last_error TEXT,
  notes TEXT
);

CREATE TABLE import_runs (
  id INTEGER PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES import_sources(id),
  market TEXT NOT NULL,
  trigger TEXT NOT NULL CHECK (trigger IN ('cron', 'manual', 'test')),
  triggered_by TEXT,
  dry_run INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'success', 'partial', 'failed', 'aborted')),
  complete INTEGER NOT NULL DEFAULT 0,   -- 1 = the source listed everything (safe to deactivate missing rows)
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  pages INTEGER NOT NULL DEFAULT 0,
  fetched INTEGER NOT NULL DEFAULT 0,
  inserted INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL DEFAULT 0,
  unchanged INTEGER NOT NULL DEFAULT 0,
  skipped INTEGER NOT NULL DEFAULT 0,
  to_review INTEGER NOT NULL DEFAULT 0,
  deactivated INTEGER NOT NULL DEFAULT 0,
  errors INTEGER NOT NULL DEFAULT 0,
  message TEXT
);
CREATE INDEX import_runs_source ON import_runs (source_id, started_at);

CREATE TABLE import_errors (
  id INTEGER PRIMARY KEY,
  run_id INTEGER NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('warn', 'error')),
  external_id TEXT,
  message TEXT NOT NULL
);
CREATE INDEX import_errors_run ON import_errors (run_id);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  market TEXT,
  diff_json TEXT
);
CREATE INDEX audit_log_entity ON audit_log (entity, entity_id, at);

-- Click statistics: daily aggregates only (no IPs, no cookies). event: out | reveal | copy.
CREATE TABLE click_daily (
  day TEXT NOT NULL,                     -- 'YYYY-MM-DD' Europe/Warsaw
  market TEXT NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('out', 'reveal', 'copy')),
  store_id INTEGER NOT NULL DEFAULT 0,
  offer_id INTEGER NOT NULL DEFAULT 0,
  network_id TEXT NOT NULL DEFAULT '',
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, market, event, store_id, offer_id)
);

CREATE TABLE redirects (
  market TEXT NOT NULL,
  from_path TEXT NOT NULL,
  to_path TEXT NOT NULL,
  status INTEGER NOT NULL DEFAULT 301 CHECK (status IN (301, 302, 410)),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (market, from_path)
);

-- Hreflang CZ↔SK. Only rows with status 'verified_both' are rendered (needs the CZ side too).
CREATE TABLE hreflang_pairs (
  id INTEGER PRIMARY KEY,
  market TEXT NOT NULL,
  sk_path TEXT NOT NULL,
  cz_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'verified_sk_only', 'verified_both', 'rejected')),
  note TEXT,
  verified_at INTEGER,
  UNIQUE (market, sk_path)
);

-- Provenance of rows migrated from WordPress (kuponmat.cz) — only as editorial basis.
CREATE TABLE legacy_map (
  source TEXT NOT NULL,                  -- 'wp-cz'
  source_type TEXT NOT NULL,             -- 'coupon-store', 'coupon-category'
  source_id TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (source, source_type, source_id)
);
