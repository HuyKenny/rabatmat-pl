-- 30. 11. 2026: hreflang cluster CZ + SK + PL (viz kuponmat-sk 0007). `alts` = JSON [{"lang":"sk-SK","href":"https://kuponmat.sk/obchod/x/"}].
ALTER TABLE hreflang_pairs ADD COLUMN alts TEXT;
