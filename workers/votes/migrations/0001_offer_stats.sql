-- Public counters for the static site: how often a code was revealed ("uses") and the works / does-not-work votes.
-- Separate D1 database (rabatmat-pl-votes) — the main database is never touched at request time.
CREATE TABLE offer_stats (
  offer_id INTEGER PRIMARY KEY,
  uses INTEGER NOT NULL DEFAULT 0,
  up INTEGER NOT NULL DEFAULT 0,
  down INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);
