> Zkopírováno z kuponmat.sk (30. 11. 2026); SK zmínky platí pro PL jako analogie.

# Architektura

```
            ┌──────────── Cloudflare (účet huy.kenny, Workers Paid) ─────────────┐
 návštěvník │  rabatmat-pl(-staging)  Web Worker (Astro SSR + static assets)     │
 ─────────► │   middleware: host allow-list · Access JWT (admin / celý staging) │
            │               · redirecty · edge cache (Cache API) · hlavičky      │
            │   /go/* (302 no-store) · /api/* · /admin/* · /media/* (R2)        │
            │        │ D1 (DB)     │ R2 (MEDIA)      │ service binding IMPORTER │
            │        ▼             ▼                 ▼                          │
            │   rabatmat-pl-…  D1 ◄────────── rabatmat-pl-import(-staging)     │
            │                                 cron */30 · adaptéry sítí        │
            └───────────────────────────────────────┬─────────────────────────┘
                                                    │ HTTPS (allow-list hostů)
                              eHUB API · CJ link-search · AffiliatePort feed · Affial XML · (Dognet API)
```

## Zvolené verze (ověřeno 15. 10. 2026, `npm view` + datum vydání)
| Balíček | Verze | Důvod |
|---|---|---|
| astro | 7.3.8 | nejnovější stabilní 7.3.x; 7.4.0 vyšla v den práce — bez provozní zkušenosti |
| @astrojs/cloudflare | 14.3.4 | oficiální adaptér pro Astro 7 (vite plugin, `cloudflare:workers` env) — stejná generace jako `apps/pixuvo` |
| wrangler | 4.151.0 | vyžaduje ho `@cloudflare/vite-plugin` 1.64 (adaptér) |
| typescript | 6.0.3 | `@astrojs/check` zatím nepodporuje TS 7 |
| vitest | 4.1.11 · @playwright/test 1.61.1 | Playwright 1.61 = Chromium 1228, který je na malině nainstalovaný (ARM) |
| zod | 4.6.7 | (k dispozici, validace je ruční per pole) |
Node 22.23.1 (nvm). Lockfile `pnpm-lock.yaml`.

Ověřené vlastnosti adaptéru (z kódu v `node_modules`): prostředí se volí při buildu `CLOUDFLARE_ENV`, výsledný
`dist/server/wrangler.json` je zploštělý; `Astro.locals.cfContext.waitUntil`; env přes `import { env } from 'cloudflare:workers'`;
`session: false` a passthrough image service (jinak by adaptér přidal KV/Images bindings).

## Rendering a cache
- `output: 'server'`: stránky se renderují z D1 při požadavku → změna dat se projeví bez buildu.
- Statické soubory (CSS/JS/font/obrázky v `public`) servíruje Workers Static Assets (zdarma, bez Workeru).
- Edge cache (Cache API, `src/middleware.ts`): klíč = host + cesta + povolené parametry + `data_version` + `BUILD_ID`.
  `data_version` zvyšuje každá změna v adminu a každý dokončený import → staré položky se už nečtou.
  TTL = min(300 s, čas do nejbližšího začátku/konce publikované ponuky) → skončený kupón nezůstane „aktivní“ z cache.
  Klient navíc přepočítá expiraci (`km-ux.ts`) a zablokuje skončené tlačítko.
- Admin, `/api/*`, `/go/*`, `/media/*` a celý staging (Access) se do HTML cache neukládají.
- Propagace změny z adminu: ve stejném izolátu okamžitě, v ostatních do 30 s (paměť `data_version`), max. 300 s TTL nepadne,
  protože se mění klíč.

## Datový model (D1, `migrations/`)
- `markets`, `settings` (`data_version`, top obchody, BF poznámky…)
- `brands` (globální značka + logo) → `stores` (SK varianta obchodu; `locked_fields`)
- `categories` + `store_categories`
- `networks`, `network_accounts` (bez tajemství, jen jména secretů), `campaigns` (schválení v síti, `coupon_allowed`, deeplink šablona)
- `offers`: interní/externí ID, síť, účet, kampaň, trh, typ, kód, `discount_kind/value` (bp / centy), měna, min. objednávka (centy),
  `starts_at/ends_at` (UTC) + `ends_date_only` + `source_tz`, cílová a affiliate URL, `link_status`, `fetched_at` (≠ ověření),
  `publish_status` × `market_status` (+ důkazy) × `verify_status` (+ kdo/kdy), priorita, zvýraznění, `locked_fields`, `raw_json/raw_hash`.
  Unikátní `dedup_key = síť|účet|kampaň|trh|externí ID`.
- `articles`, `article_categories`, `pages`, `media`
- `flyer_chains`, `flyers`, `flyer_pages`, `product_deals`
- `import_sources` (lease lock, checkpoint), `import_runs`, `import_errors`
- `audit_log`, `click_daily` (jen denní součty), `redirects`, `hreflang_pairs`, `legacy_map`

Další trh = řádek v `markets` + vlastní hodnoty `market` ve všech tabulkách + nový Worker s `MARKET=…` a vlastní D1/R2
(nebo sdílené D1 s filtrem `market`). Dnes je implementováno jen `sk`.

## Import (`src/lib/import/`)
- Adaptér na síť: `fetchPage(cursor)` → normalizované `OfferDraft` + důkazy SK trhu (`judgeSk`). Transport je injektovaný (testy bez sítě).
- Engine: lease lock (`lock_owner/lock_until`), checkpoint po každé stránce (pokračuje po přerušení), max. stránek na běh,
  HTTP timeout 15 s + 2 retry s backoffem, allow-list hostů (SSRF), nepřijímá redirecty.
- Upsert podle `dedup_key`; `locked_fields` se nepřepisují; ručně skrytá ponuka se neobnoví.
- Publikace automaticky jen: SK potvrzeno ∧ kampaň schválena ∧ kupónové weby nezakázány ∧ affiliate odkaz ∧ neskončila.
  Ostatní → `review`. Bez jakéhokoli SK důkazu, s Kč nebo s cizí doménou → neuloží se vůbec.
- Stažení chybějících jen po úplném bezchybném běhu zdroje s úplným výpisem a ≥ 50 % položek posledního úplného běhu.

## Bezpečnost
- Admin: Cloudflare Access + vlastní ověření JWT (RS256, JWKS, iss, aud, exp, nbf); bez konfigurace 503; lokální bypass jen `ENVIRONMENT=local|test`.
- Host allow-list: produkce jen `rabatmat.pl` (workers.dev vypnutý), staging jen svůj workers.dev host a celý za Access.
- CSRF: HMAC token (e-mail + den) + kontrola Origin; rate limit admin POST, eventů a hledání.
- SQL jen parametrizované (admin identifikátory jen z deklarací v kódu); HTML ze vstupů přes allow-list sanitizer;
  uploady jen PNG/JPEG/WebP/GIF podle magic bytes, ≤ 8 MB, obsahově adresované klíče; SVG z R2 s `CSP sandbox`.
- CSP `script-src 'self'` (žádné inline skripty), `frame-ancestors 'none'`, HSTS, nosniff, Referrer-Policy.
- Tajemství jen ve Worker secrets a `~/ai/credentials/`; build se kontroluje skriptem `verify-no-secrets` při každém deployi.
- Chyby: uživatel vidí obecnou hlášku, stack trace jen v logu Workeru.
