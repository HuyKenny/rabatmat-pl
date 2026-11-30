-- AffiliatePort's Scaleo API answers 403 to Cloudflare Worker egress: its catalog is imported from a workstation
-- (pnpm tsx scripts/import-cli.ts --target <env> affiliateport-catalog-sk), not by the Worker cron.
UPDATE import_sources SET enabled = 0, notes = 'run from workstation: scripts/import-cli.ts (Scaleo API blocks Worker egress)' WHERE id = 'affiliateport-catalog-sk';
