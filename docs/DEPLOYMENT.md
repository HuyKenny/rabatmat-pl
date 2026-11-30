> Zkopírováno z kuponmat.sk (30. 11. 2026); SK zmínky platí pro PL jako analogie.

# Nasazení

## Prostředí
| | local | staging | production |
|---|---|---|---|
| Web Worker | `wrangler dev` (miniflare) | `rabatmat-pl-staging` → `https://rabatmat-pl-staging.huy-kenny.workers.dev` | `rabatmat-pl` → `https://rabatmat.pl` (custom domain) — **živě od 15. 10. 2026** |
| Import Worker | (CLI dry-run) | `rabatmat-pl-import-staging`, cron `*/30 * * * *` | `rabatmat-pl-import`, cron `*/30 * * * *` |
| D1 | `.wrangler/state` (testovací data) | `rabatmat-pl-staging` (701a77f3-…) | `rabatmat-pl-production` |
| R2 | lokální | `rabatmat-pl-media-staging` | `rabatmat-pl-media` |
| Přístup | bez Access (bypass jen local) | **celý host za Cloudflare Access** (Kenny e-maily + servisní token pro kontroly), `noindex`, robots `Disallow: /` | Access jen `/admin`, `/api/admin` |
| Konfigurace | `wrangler.jsonc` top-level | `env.staging` | `env.production` |

Přístupy a ID: `~/ai/credentials/.rabatmat-pl-credentials.env` (600). Wrangler používá globální klíč z `.cloudflare-credentials.env`
(token pixuvo nemá práva na R2).

## Lokální spuštění
```bash
cd ~/ai/apps/rabatmat-pl
pnpm install
pnpm db:migrate:local && pnpm db:seed:local     # testovací data jen z fixtures (označená TEST)
pnpm build
pnpm preview -- --port 8791 --var ADMIN_DEV_BYPASS:1   # web + admin bez Access (jen ENVIRONMENT=local)
```

## Staging
```bash
pnpm deploy:staging -- --secrets   # první nasazení / změna tajemství
pnpm deploy:staging                # běžné nasazení
```
Skript `scripts/deploy.ts`: (1) export D1 do `backups/` (2) migrace (3) secrets přes stdin, nikdy se nevypisují
(4) import Worker (5) build s `CLOUDFLARE_ENV=staging`, kontrola tajemství v buildu, deploy webu (6) smoke test:
anonymně 302 na Access, se servisním tokenem 200.

Ruční operace na stagingu přes servisní token: `python3 scripts/staging-admin.py import ehub-sk cj-sk …`.

## Produkce — spuštěno 15. 10. 2026
Spuštěno skriptem `KSK_PRODUCTION_APPROVED=yes bash scripts/launch-production.sh` (idempotentní). DNS záloha před spuštěním:
`~/ai/backups/rabatmat-pl/dns-*.json` (smazány jen parkovací A/AAAA WEDOS na apexu; www → apex 301 přes Redirect Rule;
wildcard `*.rabatmat.pl` dál míří na parkování). Běžné nasazení: `KSK_PRODUCTION_APPROVED=yes npx tsx scripts/deploy.ts --env production`.
Po změně DNS může malina chvíli cachovat NXDOMAIN — kontrolovat přes `curl --resolve rabatmat.pl:443:<CF IP>`.

### Původní checklist spuštění (proveden)
1. `wrangler d1 create rabatmat-pl-production --location weur` → ID do `wrangler.jsonc` a `workers/import/wrangler.jsonc`.
2. `wrangler r2 bucket create rabatmat-pl-media`.
3. Access aplikace pro `rabatmat.pl/admin` a `rabatmat.pl/api/admin` (stejná politika), AUD → `ACCESS_AUD_PRODUCTION`.
4. Vygenerovat `CSRF_SECRET_PRODUCTION`, `IP_HASH_SALT_PRODUCTION`, `IMPORT_SHARED_SECRET_PRODUCTION` do credentials.
5. `KSK_PRODUCTION_APPROVED=yes npx tsx scripts/deploy.ts --env production --secrets`
6. Migrace dat ze stagingu (`pnpm backup` + `pnpm restore --target production`) nebo čistý import + `migrate:wp --target production --apply --logos`.
7. DNS: custom domain vytvoří Worker route; zóna rabatmat.pl teď ukazuje na parkovací stránku WEDOS — přepnutí je změna produkce.
8. Kontrola před spuštěním: [OPERATIONS.md](OPERATIONS.md#kontrola-pred-spustenim).

## Návrat k předchozí verzi
- Web: `npx wrangler rollback --name rabatmat-pl-staging` (nebo `wrangler deployments list` + `wrangler rollback <id>`).
- Import: `npx wrangler rollback --name rabatmat-pl-import-staging`.
- Data: D1 Time Travel `npx wrangler d1 time-travel restore rabatmat-pl-staging --timestamp=<ISO>` nebo SQL záloha
  z `backups/` / JSON export z adminu (`pnpm restore`). Migrace jsou jen přidávající — starší kód funguje s novějším schématem.
