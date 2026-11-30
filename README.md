# Rabatmat.pl

Polská verze Kuponmatu — kody rabatowe a kupony pro polské e-shopy. Klon `apps/kuponmat-sk` (stejný design „Ústřižek“, stejné funkce), jen trh `pl`, měna PLN, polština.
Astro 7, statický assets-only Cloudflare Worker `rabatmat-pl`, data v D1 `rabatmat-pl-production` + R2 `rabatmat-pl-media`; produkce https://rabatmat.pl. Náklady 0 $ (Free plán).

## Build a nasazení
Denně v GitHub Actions (`.github/workflows/static.yml`), ručně:
```bash
scripts/static/build.sh full            # export D1 → importy → zápis změn do D1 → render → freeze → deploy
scripts/static/build.sh quick           # jen render + deploy (opravy CSS/JS/šablon, bez importů)
scripts/static/build.sh quick --no-deploy
gh workflow run static.yml --repo HuyKenny/rabatmat-pl -f mode=quick
```
Lokálně: `pnpm install`, `pnpm check`, `pnpm test`, `pnpm test:e2e`, `pnpm preview`.

## Přístupy
Jen v `~/ai/credentials/.rabatmat-pl-credentials.env` (+ sdílené `.kuponmat-credentials.env`) a v GitHub Secrets. Nikdy do gitu.

## Dokumentace
`docs/` — architektura, provoz, nasazení, affiliate integrace. Zkopírováno z kuponmat.sk; SK zmínky platí pro PL jako analogie.
Právní stránky (`migrations/0003_pages.sql`) jsou v polštině a čekají na kontrolu.
