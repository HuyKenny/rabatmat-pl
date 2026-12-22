> Zkopírováno z kuponmat.sk (30. 11. 2026); SK zmínky platí pro PL jako analogie.

# Provoz

## Denní chod
- **Importy:** cron import Workeru každých 30 min (UTC) spustí zdroje, kterým uplynul interval (eHUB/CJ/AffiliatePort 6 h, Affial 12 h,
  Dognet vypnutý), max. 2 zdroje a 10 stránek na běh. Přerušený běh pokračuje od checkpointu.
- **Kontrola:** `/admin/kontrola/` — co se nepublikovalo automaticky (nejasný SK trh, neschválená kampaň, český/anglický text,
  zakázané kupónové weby). „Publikovať“ vyžaduje potvrzení SK; rozhodnutí se zamkne proti importu.
- **Schválení kampaní:** `/admin/e/kampane/` — ruční „Schválené“ u AffiliatePort/Affial kampaní, kde víme, že náš účet je přijatý;
  pak se jejich potvrzené SK ponuky publikují samy.
- **Hlasy „nefunguje“:** dashboard ukazuje ponuky s převahou negativních hlasů → otestovat, případně `verify_status = Nefunguje` a skrýt.
- **Úklid:** cron maže denní součty prokliků starší 14 měsíců a běhy importu starší 180 dní.

- **Katalog:** `*-catalog-sk` zdroje běží denně (cron), mění kampaně/obchody/značky a zdroje log; po schválení kampaně v síti se obchod sám zveřejní.
  Loga se stahují ručně po novém katalogu: `pnpm tsx scripts/fetch-logos.ts --target production --apply` (idempotentní, ~3 min).
- **AffiliatePort katalog** ručně z malinny.
- **Názvy/loga/nabídky (16. 10.):** `scripts/normalize-store-names.ts`, `scripts/fetch-logos.ts`, `scripts/apply-translations.ts` (+ `scripts/data/translations-sk.json`),
  `scripts/restrict-stores.ts` (hazard/erotika/seznamky → skryje), `scripts/site-facts.ts` (doslovné „doprava zadarmo od X €“ / „až X %“ z webu obchodu → **ruční ponuky ve stavu `review`**,
  publikuje je editor v `/admin/kontrola/` po ověření citované věty; 15 položek 16. 10.). **Texty obchodů (16. 10.):** `store-facts.ts` (podklady z webů → `tmp/store-facts/`), texty v `scripts/data/store-texts-sk/`, `validate-store-texts.ts`, `apply-store-texts.ts` (zamyká intro/popis/FAQ/SEO) — 66 obchodů; 9 bez čitelného webu zůstává na generovaném textu (autodielyonline24, autodoc, colorway, dedoma, ecosupplements, electrolux, intelligentlabs, manboxeo, merkury-market, nature-s-finest, new-balance, notino, portu, remixshop, vivantis).
  **Hreflang:** `build-hreflang-pairs.ts` → `export-hreflang-cz.ts` → nasadit mapu na CZ → `verify-hreflang.ts --apply`.
  Všechny mají dry-run jako výchozí, produkce vyžaduje `KSK_PRODUCTION_APPROVED=yes`.

## Záloha a obnova
```bash
pnpm backup -- --env staging                     # SQL export D1 → backups/ (gitignored)
# JSON export: admin → Nastavenia → „Stiahnuť export dát“ (/api/admin/export/)
pnpm restore -- --target local --file backup.json   # obnova do lokální/testovací DB (scénář 17 testován integračně)
```
D1 Time Travel drží 30 dní historie (bod v čase obnovíte příkazem v [DEPLOYMENT.md](DEPLOYMENT.md#návrat-k-předchozí-verzi)).
Obnovu vždy nejdřív do lokální nebo staging DB, ne přímo do produkce.

## Naměřená spotřeba (staging, 15. 10. 2026, `scripts/measure.ts`)
Staging nemá edge cache (celý host je za Access), takže je to **horní odhad na požadavek**:
- 50 požadavků (homepage, 2 obchody, kategorie, adresář, hub, hledání, našeptávač, sitemap, kategorie) →
  **221 dotazů D1, 10 810 přečtených řádků, 0 zápisů**, tj. ~216 řádků a ~4,4 dotazu na stránku.
- CPU Workeru p50 **5,7 ms**, p99 **42 ms** (první požadavek izolátu).
- Latence (malina → staging, medián): homepage 142 ms, obchod ~258 ms, hledání 118 ms, našeptávač 47 ms.
- Import (eHUB+CJ+AP+Affial, 882 položek): CJ potřebuje 7 requestů na API, celé importy desítky sekund wall time;
  zápisy ~1 řádek na novou/změněnou ponuku + 1 na nezměněnou (`fetched_at`).

## Odhad nákladů (ceník ověřen 15. 10. 2026)
Účet už platí Workers Paid (5 $/měs, sdílené se všemi projekty): 10 M požadavků, 30 M CPU-ms, D1 25 mld. čtení,
50 M zápisů, 5 GB; statické soubory zdarma. R2: 10 GB, 1 M zápisů, 10 M čtení/měs zdarma, egress zdarma.

Při 100 000 zobrazeních/měs bez cache: ~22 M čtení D1 (0,1 % zahrnutého), ~0,6 M CPU-ms (2 %), 0,1 M požadavků.
S edge cache v produkci (TTL ≤ 300 s) bude spotřeba nižší. Prokliky = 1 zápis/proklik (denní agregace).
**Placený provoz navíc** by vyžadovaly: miliony zobrazení denně, ruční odstranění edge cache, nebo velký archiv letáků v R2 (> 10 GB).
Pozor: limity D1 a CPU jsou sdílené s hlidamo/pokector (viz paměť „D1 čtení účtu ~2,4 mld./den“) — rabatmat-pl k nim přidá zanedbatelně.

## Kontrola před spuštěním
- [ ] `ENVIRONMENT=production`, `REQUIRE_ACCESS_EVERYWHERE=0`, `ALLOWED_HOSTS=rabatmat.pl`, `workers_dev=false` v `dist/server/wrangler.json`
- [ ] `curl -sI https://rabatmat.pl/ | grep -i x-robots` → nic; `<meta name="robots" content="index, follow…">`; robots.txt bez `Disallow: /`
- [ ] `/admin/` bez přihlášení → Access login (ne 200), `rabatmat-pl.ACCOUNT.workers.dev` → neexistuje
- [ ] Žádné testovací záznamy (`SELECT COUNT(*) FROM offers WHERE title LIKE '%TEST%'` = 0, žádný `testovaci-*` leták)
- [ ] Právní texty zkontrolované, kontaktní e-mail funkční
- [ ] `pnpm verify:secrets`, `pnpm verify:cz-untouched`, e2e suite zelená
- [ ] GSC property `rabatmat.pl` + odeslání sitemapy (`/sitemap.xml`)

## SEO a výkon (audit 16. 10. 2026)
Změřeno před → po (mobil, Playwright): obrázky `/obchody/` 1 473 → 485 KB, home 686 → 92 KB, obchod 267 → 11 KB; LCP 0,3–0,5 s, CLS 0. Crawl 335 URL: 0 chyb, 0 duplicit title/description.
- Cloudflare zóna: `always_use_https=on`, `min_tls_version=1.2`, `email_obfuscation=off` (HTTP → 301 na HTTPS).
- `public/_headers`: fonty `immutable` rok, `/assets/*` 30 dní; loga v R2 mají neměnný klíč (`immutable`).
- Loga: `scripts/optimize-logos.py` (max 360×144, PNG/paleta), `trim-logos.py` (okraje), `upgrade-logos.ts` (ostřejší z webu obchodu). Po přidání nových log pustit všechny tři (idempotentní).
- Sitemap má `xhtml:link` hreflang u ověřených párů; písmena s < 6 obchody a prázdné kategorie jsou `noindex` a nejsou v sitemapě; `/blog/` je `noindex`, dokud nemá článek.
- Titulek > 62 znaků se zkrátí o koncovku „ | …“; `og:image` výchozí 1200×630 (`public/assets/og-rabatmat.png`), `twitter:card` large, `Organization` JSON-LD na homepage, `x-default` hreflang.
- Mimo kód: GSC property `rabatmat.pl` + sitemapa, Bing Webmaster (nelze přes API bez ověření).

## Letáky / gazetki (30. 11. 2026, GitHub Actions)
Zdroj dat: oficiální weby polských řetězců, jen obyčejné HTTP požadavky (žádné obcházení 403/WAF, žádné agregátory, žádné OCR/AI). Adaptéry: `scripts/flyers/adapters/*.py` (dataclass `Letak` v `scripts/flyers/model.py`).
Tok: `.github/workflows/flyers.yml` (cron 04:30 UTC, před nočním „Static site“ 05:15 UTC; ruční spuštění s `dry=true|false`) → `scripts/flyers/sync.py` (PDF / obrázky stran → WEBP 1200 px + náhled 480 px → R2 `rabatmat-pl-media` `flyers/{řetězec}/{otisk}/s-NN.webp` + `t-NN.webp`; D1 `flyer_chains` / `flyers` / `flyer_pages` / `media` přes Cloudflare REST API) → `scripts/flyers/cleanup.py --delete` (leták skončený > 45 dní → `hidden`, obrázky z R2 pryč). Ruční běh s `dry=false` na konci spustí `static.yml` v režimu quick; noční běh to nedělá, leták vyjde s nočním buildem.
Limity: max 40 stran na leták, max 6 letáků na řetězec a běh, bere se jen běžící a ten, který začíná do 8 dní; leták bez data platnosti, skončený nebo bez stran se nepřebírá. Dedup přes `flyers.source = 'feed:<otisk>'` (otisk = řetězec + id + platnost). Alkoholové katalogy se nepřebírají (reklama alkoholu v PL je omezená).
Tajemství: GitHub secrets `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` (D1) a `CLOUDFLARE_R2_TOKEN` (zápis do R2; CI token ze `static` má jen R2 Read → vytvoří ho `python3 scripts/flyers/r2-token.py`). Lokálně čte skript `credentials/.rabatmat-pl-credentials.env`.
Řetězce (30. 11.): Lidl (oficiální leaflets API), Stokrotka (PDF), Żabka (Publitas), POLOmarket (flipbook), Netto (data v HTML stránky), Dino (PDF), Intermarché (PDF). Mimo: Biedronka (leták jde stáhnout, ale web uvádí jen „od DD.MM“ bez konce platnosti), Rossmann + Action (robots.txt `Disallow: /` na hostu s letáky), Kaufland, Carrefour, Hebe, Pepco, Media Expert, RTV Euro AGD, Leroy Merlin, Dr.Max, Decathlon, Bricomarché (HTTP 403 z tohoto stroje), OBI + KiK (leták bez data platnosti), Castorama, Auchan, Jysk, Smyk (jen JS aplikace / issuu bez dat), Lewiatan, Spar (bez letáku na vlastním webu).
Ověření: `gh workflow run flyers.yml -R HuyKenny/rabatmat-pl -f dry=true` (stáhne a vyrenderuje 3 strany z každého letáku, nic nezapíše) a log `gh run view --log`. Lokálně: `python3 scripts/flyers/sync.py --dry [--only lidl]`.
Řetězec bez řádku v `stores` má `store_id NULL` a vlastní `intro` (konstanta `INTRO` v adaptéru); sync při založení párování podle `stores.domain` ⇔ host webu.

## Rychlost a bezpečnost (16. 10. 2026, fáze 3)
- Letáky: ke každé straně `t-NN.webp` 480 px (grid/dlaždice), plná `s-NN.webp` jen ve prohlížeči; detail Billa na pomalé 4G: LCP 16 s → 1,1 s, 5,4 → 1,3 MB. Náhledy `t-NN` vyrábí `scripts/flyers/sync.py` při importu.
- Speculation Rules (prefetch moderate, mimo `/go/`, `/admin/`, `/api/`, `/hladat/`); CSP `script-src 'self' 'inline-speculation-rules'`.
- Zahřátí cache po importu/deploy: `npx tsx scripts/warm-cache.ts`.
- Cloudflare WAF (zóna rabatmat.pl): blok skenerů (.php, /wp-, /.env, /.git, /phpmyadmin, /cgi-bin, /vendor/), blok zápisových metod mimo /api a /admin, blok prázdného UA; rate limit `/api/*` 60/10 s; Worker `RL_GO` 40/min na `/go/*` (429). Záloha původní konfigurace: `backups/rabatmat-pl/cf-zone-before-hardening-2026-10-16.json`. Bot Fight Mode NEzapínat (na Free by zasáhl `/api`, viz paměť pixuvo).
- `/.well-known/security.txt`; CI `.github/workflows/ci.yml` (check, lint, test, verify:secrets, `pnpm audit --prod`, týdně); Dependabot; `scripts/backup-d1.ts` (JSON export všech tabulek do `backups/rabatmat-pl/`).
- Čeká na povolení (DNS): smazání wildcardu `*.rabatmat.pl` a WEDOS A/AAAA u `www`; DNSSEC (DS ručně v panelu WEDOS).
- Sitemapy: `sitemap-letaky.xml` (image sitemap prvních 3 stran běžících letáků).

## SEO fáze 5 (7. 11. 2026)
- Titulek/description obchodu se skládá z doložených údajů (`t.store.serpTitle/serpDesc`, `SerpFacts`): vždy „{obchod} zľavový kód“ na začátku, pak BF nabídka v listopadu > počet kódů > „až X %“ > doprava zadarmo od X €. Datum jen když je < 14 dní.
- Homepage „Najhľadanejšie obchody“ = `settings.top_demand_store_ids` (`scripts/set-top-demand.ts`), zobrazí se i obchod bez nabídky (kvůli indexaci).
- Import zahazuje bannerové kreativy (`isBannerTitle`, `src/lib/core/text.ts`); jednorázově `scripts/hide-banner-offers.ts`.
- Fronta review: `scripts/review-pass-2026-11.ts` (jen SK landing page, doslovný překlad titulku, titulek zamčený).
- Měření: `python3 scripts/gsc-weekly.py` → `reports/rabatmat-pl/gsc-YYYY-MM-DD.md` (baseline 7. 11.: 50 kliků / 2 384 impr., indexováno 7/25 hlavních značek).

## Fáze 6 (7. 11. 2026)
- `scripts/apply-store-shipping.ts`: doslovné fakty z webů obchodů na pozici 4–20 (doprava zadarmo → `stores.free_shipping_from_minor` + nabídka, kódy BABY40 Rastlinkovo, 25WOW bonprix do 11. 11.).
- `scripts/check-store-domains.ts`: kontrola domovských stránek všech obchodů (přebrané domény se spamem, parkování, přesměrování). 7. 11.: hairburst.sk = thajský slot spam → obchod skrytý; housebrand.sk zaparkovaná → housebrand.com/sk/sk/; skylink → Canal+ (skrytý). Pouštět měsíčně.
- Odkazy na rabatmat.pl: kuponmat.cz patička + „Nakupujete zo Slovenska?“ u obchodů s ověřeným párem (`includes/hreflang-sk.php`), kuzelnemiesta.sk patička. Gambling weby (spiny.sk, ziveprenosy.sk) záměrně ne.

## SEO fáze 7 (7. 11. 2026)
- Content gap (Marketing Miner, vs topkody/vasekupony/tipli): 100 dotazů, skoro vše brandové; obchody už na webu jsou, brání indexace (Alza, About You, Dr. Max nejsou známé Googlu).
- Přidány 4F Store, H&M; Lepšia TV vynechána (doména neodpovídá).
- Nové huby `/cyber-monday/` a `/vianocne-zlavy/`: noindex a mimo sitemapu, dokud nejsou ≥ 3 nabídky, které samy zmiňují téma (`sitemap.ts` pageEntries).
- 123 obchodů dostalo text (83 z webů obchodů, 40 z obecné znalosti bez čísel); 19 malých obchodů čeká na podklady.

## Ukončené affiliate programy (25. 11. 2026)
`scripts/unlink-ended-affiliate.ts --target production [--apply]` — publikovaný obchod bez schválené kampaně (ukončeno, zamítnuto, nepřipojeno, čeká, Affial „unknown“) vede na vlastní URL obchodu (`non_affiliate_intentional`, pole zamčená proti importu); výjimka Vimax/BreastExtra/Kloubus. Protějšek `relink-affiliate.ts` vrátí affiliate odkaz po schválení. Pouštět po každém importu / měsíčně. Nové schválené .sk kampaně publikuje `publish-stores.ts --include-adult` (pozor: nezná SK v seznamu zemí s čárkou — Dognet „AT, CZ, SK“ se publikuje ručně).

**Pozor (od 23. 11. 2026): web je statický.** Worker nečte D1, takže ruční zápisy do DB (publikace obchodů, `unlink-ended-affiliate`, `relink-affiliate`, texty) se projeví až po buildu `Static site` (denně 05:15 UTC). Po zásahu pustit: `gh workflow run static.yml --repo HuyKenny/rabatmat-pl -f mode=quick` (~4 min). Zápisy do D1 samy o sobě ještě stránky nemění.

**Audit ukončených programů (30. 11. 2026):** `scripts/audit-ended-affiliate.ts --target production [--apply] [--report …]` porovná approved kampaně, které síť >2 dny nevrací, s živým výpisem sítě (Dognet kanál SK, CJ joined, AffiliatePort, eHUB; jen čtení). Nevedená → `rejected` + zámek `approval_status`; poté `unlink-ended-affiliate.ts --apply` přepne odkazy na e-shop. Pořadí po novém partnerovi: `static.yml -f mode=full` (import) → `relink-affiliate.ts --apply` → `quick` build. Pozor: když import nevygeneruje Dognet tracking (429), kampaň zůstane bez `tracking_url` → doplnit přes `campaigns/links/generate` (url_type 3).

**Řazení nabídek (30. 11. 2026):** `OFFER_ORDER` v `src/lib/server/repo.ts` — pin editora (featured/priority), pak % a € slevy (kódy před slevami bez kódu, větší výš, % před €), pak ostatní (doprava, dárky…). Na stránce obchodu `groupOffers()` dává za skupinu „kódy“ skupiny, které mají % nebo € slevu. Neřadí se tak `/najlepsie-zlavy/`, `/doprava-zadarmo/`, `/vypredaj/`. Změna je v kódu → projeví se po buildu `Static site` (quick).

## Zabezpečení, rychlost a SEO (30. 11. 2026)
- **Cloudflare zóna** (spravuje soukromý skript mimo repo): TLS ≥ 1.2, always HTTPS, ssl strict, Early Hints, CAA, Email Routing pro `info@`, DMARC `p=reject`, 5 WAF pravidel pro statický web, rate limit `/go/`, 301 pro cesty bez lomítka. DNSSEC: DS záznam se nastavuje u registrátora.
- **Hlavičky**: `scripts/static/freeze.py` (`HEADERS`, `html_rules`) — HTML `max-age=300, stale-while-revalidate=3600` + `Link` preload (fonty, CSS); statické třídy zůstávají `immutable`. V `_headers` se hodnoty z více pravidel *sčítají*, proto se HTML sekce vypisují explicitně a nepoužívá se `/*` pro Cache-Control.
- **Loga**: po každém `fetch-logos.ts` pustit `python3 -I scripts/logos-webp.py --apply` (WebP ≤ 360×144, idempotentní).
- **Brána SEO**: `scripts/static/seo-audit.py` běží v `build.sh` před nasazením; chyba = build se nenasadí (lang, canonical, h1, og:locale pl_PL, JSON-LD, sitemapa, rozbité odkazy, slovenská slova, duplicitní titulky).
- **Lokální build**: Astro 7.4+ vyžaduje Node ≥ 22.23.4 → Node 24 (`~/.nvm/versions/node/v24.22.3`); `build.sh` vybírá volný port.
- **Závislosti**: `pnpm audit --prod` musí být čistý (CI); přepisy v `pnpm-workspace.yaml` (`overrides`).

## Copy a obsah (30. 11. 2026)
- Příručka: `docs/COPY.md`; kontrola `python3 scripts/copy-lint.py` (rodové tvary, „zniżki“, CZ/SK, AI klišé).
- Assety s verzí: `src/lib/core/assets.ts` (`ASSET_V`, `asset()`); při změně loga/ikon zvýšit `ASSET_V` a přejmenovat og soubor.
- Názvy nabídek: `normalizeTitle`/`polishTitle` (`src/lib/core/polish-title.ts`, testy) – čistí syrové feed tituly při zobrazení.
- Texty obchodů: `scripts/data/store-texts-pl/*.json` → `validate-store-texts.ts` → `apply-store-texts.ts --apply`.
- Stránky: `scripts/data/pages-pl/*.html` (+ `orig/` zálohy) → `apply-pages.ts [--restore]`.
- Magazyn: `scripts/data/articles-pl/*.json`; fotky `article-cover.py` (Pexels, kandidáti do `tmp/covers`) → `apply-articles.ts --picks '{slug:n}'`.

## Čítače „Użyto N razy“ + hlasy „Działa / Nie działa“ (1. 12. 2026)
Web je statický, proto čítače běží v samostatném Workeru `rabatmat-pl-votes` (`workers/votes/`, route `rabatmat.pl/api/v/*`, vlastní D1 `rabatmat-pl-votes`, secret `IP_HASH_SALT`). Endpointy `GET /api/v/stats/` (cache 5 min), `POST /api/v/use {o}` (odkrytí kódu), `POST /api/v/vote {o,v}`; dedup 1×/návštěvník/offer/den, 30 požadavků/min/IP, boti ignorováni. Front-end `km-ux.ts` (`initStats`, `postCounter`), statistika se zobrazí od ≥ 5 použití / ≥ 5 hlasů. „Użyto“ = odkrytí kódu na Rabatmatu, ne nákup. Nasazení Workeru: `wrangler deploy -c workers/votes/wrangler.jsonc --env production` (CF API občas vrací 503 → opakovat). Vynulování: `wrangler d1 execute rabatmat-pl-votes --remote --command "DELETE FROM offer_stats"`.

## Značky, které si nepřejí být uvedeny (22. 12. 2026)
Seznam: `src/lib/core/blocked-brands.ts` (`BLOCKED_BRANDS`, klíč = značka z domény, např. `mixit` pro mixit.pl/.cz). Importní engine
(nabídky i katalog) a skripty zakládající/publikující obchody (`add-cj-pl-joined`, `add-network-pl-stores`, `add-awin-pl`,
`sync-ap-approvals`, `publish-stores`, `apply-store-texts`) takovou značku přeskočí. Stávající záznamy: obchod `hidden` + zamčený
`status`, texty vymazané, nabídky `hidden` + zamčený `publish_status`, kampaň `rejected` + zámek, hreflang pár `rejected`.
**Staré URL se přesměrují 301 na stránku konkurenčního obchodu, nikdy 410/404** (pokyn Kennyho 22. 12.): řádky v D1 `redirects`
(status 301) pro `/sklep/<slug>/`, `/go/s/<slug>/` a `/go/<id nabídky>/` → statický build je zapíše do `_redirects` (bez Workeru).
Nová značka: klíč do `BLOCKED_BRANDS`, skrýt v D1, redirect řádky na nejbližšího konkurenta se schválenou kampaní, quick build.
Zatím: **Mixit** (e-mail 22. 12. 2026) → `/sklep/brainmarket/` (zdravá/funkční výživa, schválená CJ kampaň; totéž na kuponmat.cz → Svět plodů).

## 404 → 301 (22. 12. 2026)
Statický build sám přidává do `_redirects` 301 pro URL, které dřív existovaly a teď by vrátily 404 (`gone_rules` ve `scripts/static/freeze.py`):
- leták, který se už nerenderuje (skrytý/smazaný úklidem) → stránka řetězce `/gazetki/<řetězec>/` (nejnovější první, max. 600 pravidel),
- stránkování mimo rozsah (`/…/strona/N/` do max(20, poslední + 5) a `/strona/1/`) u výpisů kody-rabatowe, sklepy, kategoria, blog → strana 1 výpisu.
Pravidlo se zapíše jen pro cestu, která v buildu NEMÁ stránku (`_redirects` má přednost před assety). Huby bez odkazů
(`/swiateczne-promocje/`, `/cyber-monday/`, …) se renderují vždy (`HUB_SEEDS`). Jednotlivé URL (např. `/shop/mixit-pl/`) → řádek
v D1 `redirects` (301) na nejrelevantnější obchod/výpis, ne na homepage. Bot skeny (`/api/`, `.php`, `/.well-known/…`) zůstávají 404.
