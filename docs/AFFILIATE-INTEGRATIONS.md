> Zkopírováno z kuponmat.sk (30. 11. 2026); SK zmínky platí pro PL jako analogie.

# Affiliate integrace

Ověřeno proti živým API 15. 10. 2026 (sondy jen čtení + importy na stagingu). Rozlišujeme:
**F** = test proti fixture · **A** = úspěšné načtení živého API · **T** = ověřená affiliate atribuce (konverze v síti).
**Žádná síť zatím nemá T** — atribuci nelze ověřit bez skutečného nákupu a SK kanálů.

| Síť | Účet | Zdroj dat | SK pokrytí (15. 10.) | Stav | Odkazy / sub-ID |
|---|---|---|---|---|---|
| eHUB | sdílený CZ publisher (kuponmat.cz a další weby) | API v3 `GET /v3/publishers/{id}/vouchers?isValid=true&page&perPage≤100`, `…/campaigns` (`?apiKey=`) | 118 SK kampaní, 11 schválených; 180 platných voucherů, 8 SK; Futbaltour.sk zakazuje kupónové weby | F A | `click.php?a_aid&a_bid&desturl=` · sub-ID nepoužito (nezdokumentováno pro náš účet) |
| CJ | sdílený CID, website-id kuponmat.cz | `link-search.api.cj.com/v2/link-search` (Bearer, XML), `advertiser-ids=joined`, `promotion-type=coupon|free shipping` | 609 odkazů, po pravidlech SK ~45 publikováno + review | F A | `clickUrl` (deeplink `?url=`), **`sid=ksk-{offerId}`** (dokumentovaný CJ Shopper/Site ID) |
| AffiliatePort / AffiliateClub | partner 5453 (kuponmat.cz) | veřejný `board.affiliateclub.cz/api/public/coupons` | 75 položek `locale=sk` | F A | `tracking.affiliateport.eu/click?o={offerId}&a=5453` (deeplink `url=` ignoruje) · schválení kampaní z feedu nepoznáme → review |
| Affial (PAP) | `AFFIAL_AID` | `www.affial.com/kupony_feed.xml` | 18 položek `locale=sk` | F A | URL obchodu + `a_aid` · bez `a_bid`, schválení neznámé → review |
| Dognet | kanál „KupónMat“ = kuponmat.cz | API `api.app.dognet.com/api/v1` (`POST /auth/login`, `/ad-channels`, `POST /coupons/filter`) | kanál má 7 SK kampaní z 191; veřejný export je z 6. 5. 2026 (zastaralý) | adaptér hotový, zdroj **vypnutý** | `go.dognet.com/?a_aid=…&url=` (affiliate — regresní test) |
| eSpolupráce | — | HasOffers, bez kupónového feedu | — | neimplementováno (CZ ho také nemá v importu) | — |
| Awin, Tradedoubler | jen přes AffiliatePort | — | — | detekce hostu | — |

## Katalog všech SK obchodů (15. 10. 2026)
Vedle kupónového importu běží **katalogový import** (`*-catalog-sk`, denně): každý SK obchod sítě se stane kampaní + obchodem, i bez kupónu.
Veřejně se zobrazí jen obchod se **schválenou kampaní s funkčním odkazem**, potvrzeným SK a mimo hazard/erotiku/seznamky; ostatní čekají v `/admin/e/obchody/?stav=review`.

| Síť | Zdroj katalogu | SK obchodů (produkce) | Publikováno |
|---|---|---|---|
| eHUB | `/campaigns` (`country=SK`, `logoUrl`, schválení z `commissionGroups`, zákaz kupónových webů z `restrictions`) | 121 | 5 (15 schválených, 89 čeká na přijetí v eHUBu, 6+15 zakazuje kupónové weby) |
| AffiliatePort | Scaleo `affiliate/offers` (stav `availability`, `geo`, `image`, `tracking_link`) — **z Workeru 403**, běží z malinny: `import-cli.ts` | 80 | 28 |
| CJ | `advertiser-lookup` joined + `.sk`/„SK“ v názvu, odkaz z `link-search` | 78 | 35 |
| Dognet | `campaigns/mine/filter` + `countries ∋ SK`, odkaz `campaigns/links/generate` | 8 | 2 |
| eSpolupráce | HasOffers `Affiliate_Offer.findAll` (`.sk` v `preview_url`), `generateTrackingLink` | 2 (zoznamky → review) | 0 |
| Affial | obchody ze SK položek feedu (bez stavu schválení) | 16 | 0 (review) |

Loga: `scripts/fetch-logos.ts` — logo ze sítě → záloha CZ → ikona z webu obchodu; 240 značek, 5 bez loga (ručně v adminu).

## Význam polí a časů
- eHUB `validFrom/validTill`: datum bez času → začátek/konec dne v `Europe/Prague` (stejný posun jako Bratislava); `ends_date_only=1`.
- CJ `promotion-start/end-date` „2026-12-30 23:00:00.0“ = **UTC** (odpovídá půlnoci SEČ; `last-updated` je explicitně UTC).
- AffiliatePort `validFrom/validTill` „YYYY-MM-DD HH:MM:SS“ bez zóny → `Europe/Prague`.
- Affial `validFrom/validTill` prázdné = bez data (nezobrazujeme „platí do“).
- `fetched_at` = kdy jsme ponuku viděli v síti — **nikdy** se nezobrazuje jako ověření kódu.

## Pravidla SK trhu (`src/lib/core/market.ts`)
Potvrzeno: cílová doména `.sk`, nebo SK kampaň/locale s neutrální doménou a dalším SK signálem.
Ke kontrole: SK signál + rozpor, nebo text v češtině/angličtině (editor přeloží). Zamítnuto (neukládá se): Kč/CZK,
cizí doména bez SK signálu, žádný doklad o SK. Česká URL se nikdy mechanicky nepřepisuje na `.sk` a částky se nepřevádějí.

## Detekce sítě
Primárně podle `offers.network_id` z integrace. Záložně podle hostu (`src/lib/core/affiliate.ts`): eHUB, CJ (8 domén),
Dognet (`go.dognet.com`, dognet.sk/cz/com), AffiliatePort, Affial, eSpolupráce, Awin, Tradedoubler, Admitad, TradeTracker,
Affilmaster, PAP parametry (`a_aid/a_bid/a_box`). Zámerne neaffiliate odkaz má `link_status = non_affiliate_intentional`.

## Konverzní callbacky
Neimplementovány — žádná síť nemá pro náš účet zdokumentovaný postback, který bychom mohli ověřit. Prokliky se nikdy
nevydávají za objednávky ani provize; tržby jsou jen v rozhraní sítí.
