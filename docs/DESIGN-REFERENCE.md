> Zkopírováno z kuponmat.sk (30. 11. 2026); SK zmínky platí pro PL jako analogie.

# Design — převzetí „Ústřižek“ z kuponmat.cz

Nejde o redesign: vizuální identita je převzata 1:1 z živého child tématu (`couponis-child`, redesign 11. 10. 2026).

## Převzaté soubory
| SK | Zdroj CZ | Poznámka |
|---|---|---|
| `src/styles/kuponmat.css` | `couponis-child/style.css` (13. 10. 2026) | beze změny pravidel; jen cesta k fontu a odstraněný `.admin-bar` |
| `src/styles/additions.css` | — | to, co dodával rodič Couponis/Bootstrap: kostra modalu, backdrop, stav „Čoskoro“, tabulky, staging pruh |
| `public/fonts/bricolage-km.woff2` | `fonts/bricolage-km.woff2` | self-hosted, `font-display: optional`, preload |
| `public/assets/logo.svg` | `assets/logo.svg` (varianta A, text v křivkách) | logo zůstává „kupónmat“ (slovensky stejné slovo) |
| `public/favicon.ico`, `favicon.svg`, `assets/apple-touch-icon.png`, `icon-192/512.png` | stejné | manifest přepsán na SK |

## Tokeny (z `:root`)
`--bg #FFF8EE`, `--paper #FFF`, `--sand #F4E9DA`, `--ink #1A1A1A`, `--ink-2 #57514B`, `--ink-3 #6F6861`, `--line #E6DACA`,
`--tomato #E8452C`, `--tomato-ink #C3341C`, `--lime #C6F04D`, `--lime-soft #EEFAC9`, `--butter #FFE8A3`; rádiusy 8/12/18 px;
obrys 2 px; ploché stíny `--pop`/`--pop-lg`; kontejner 1200 px (padding 20 / mobil 16 px); hlavička 68/60 px;
breakpointy 1100/900/720/640/560/400 px. Pravidla tématu: žádné gradienty, žádná modrá, jen ploché posunuté stíny.

## Komponenty (stejné třídy jako CZ, takže platí původní CSS)
`km-header`, `km-nav-list`, `km-search` + `store-search-results`, `km-hero*`, `km-coupon-list-item` + `km-cut--v`,
`km-coupon-card` + `km-cut--h`, `coupon-action-button` (`code-text`, `partial-code`, `km-cta-dead`), `km-coupon-value`,
`km-expire` (soon/expired/live), `km-store-header`, `km-store-card` (logo slot s `--k` = √poměru stran),
`km-letak-*`, `km-faq-item`, `km-breadcrumbs`, `km-pagination`, `#showCode` (modal, mobil bottom sheet), `km-lb` (prohlížeč letáku), `km-footer`.

## Vizuální srovnání (screenshoty `docs/screenshots/`, 15. 10. 2026)
CZ = živý kuponmat.cz (desktop 1440 px). SK = staging / lokální prostředí pro obsah, který staging nemá.

| Stránka | Soubory | Významné rozdíly |
|---|---|---|
| Homepage | `01-homepage-{cz,sk}-desktop.jpg`, `01-homepage-sk-mobile.jpg` | SK nemá cookie lištu (měření vypnuté); u obchodů bez loga iniciála |
| Detail obchodu | `02-obchod-*` | SK ukazuje sekci „Pripravované ponuky“ (CZ nemá); SK intro bez slova „ověřené“ |
| Kategorie | `03-kategoria-*` | CZ má dlouhý generovaný text kategorie, SK zatím ne (pole v adminu) |
| Seznam obchodů | `04-obchody-*` | shodné rozložení |
| Výsledky hledání | `05-hladanie-*` | shodné rozložení |
| Otevřený modal | `06-modal-*` | SK bez tlačítek sdílení a „Použito N“ (nemáme reálná data o použití); přidán odkaz „Prejsť do obchodu“ a poznámka o affiliate |
| Článek | `07-clanok-*` | SK = testovací článek (lokálně) |
| Leták | `08-letak-*` | CZ hub vs. SK testovací detail (SK letáky zatím nejsou) |

Mobilní verze CZ nešla automatizovaně zachytit (Cloudflare vrací 403) — mobilní SK screenshoty jsou kontrolovány proti
mobilním pravidlům CSS a e2e testem (žádný horizontální scroll, ovladatelné menu/modal/prohlížeč).
