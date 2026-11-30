# Rabatmat.pl — redakční příručka (polština)

Jediný zdroj pravdy pro každý text na webu: rozhraní (`src/i18n/pl.ts`), šablony, texty obchodů, články, právní stránky. Hlídá ji `scripts/copy-lint.py`.

## Hlas
- Pomáháme šetřit peníze, ne „sprzedajemy“. Konkrétně, věcně, přátelsky. Krátké věty střídat se středně dlouhými. Žádný korporátní slovník („kompleksowy“, „szeroki wachlarz“), žádné AI klišé („w dzisiejszych czasach“, „warto zaznaczyć“, „nie ma wątpliwości“, „odkryj“, „zanurz się“).
- Oslovení: 2. osoba jednotného čísla („Wpisz“, „Sprawdź“). Zájmena **Ty/Twój/Ci/Cię s velkým písmenem** (konvence polských e-shopů), v právních textech „Użytkownik“ ve 3. osobě.
- **Neutrální rod.** Nikdy „znalazłeś/znalazłaś“, „wiedział“, „zadowolony“. Používat rozkazovací způsob, infinitiv, „Jeśli kod nie działa…“, „Masz pytanie?“, „Zauważysz błąd?“.
- Žádné vykřičníky (max. jeden na stránku), žádná slova „najlepszy/najtańszy/nr 1/gwarantujemy/100 % sprawdzone“ a podobné sliby.
- Fakta: čísla, prahy, lhůty jen tam, kde je zdroj (facts obchodu, feed, zákon). Nic nevymýšlet. Neznámé → obecně, bez čísla.

## Terminologie
| Říkáme | Neříkáme |
|---|---|
| **kod rabatowy** (kód), „kod promocyjny“ jen jako synonymum | „kupon rabatowy“ jako hlavní termín |
| **promocja**, **oferta** (obecně), **wyprzedaż** | „zniżki 30 %“ (jako štítek) |
| **rabat 30 %**, „−30 %“, „rabat do 30 %“ | „zniżka“ jako název nabídky |
| **N ofert** při počítání kódů + promocí (1 oferta, 2 oferty, 5 ofert) | „154 kupony i promocji“ |
| **darmowa dostawa**, **sklep**, **gazetka** | „bezpłatna wysyłka“ střídavě bez důvodu |
| „kupon“ jen jako hravá značka (lístek, „Ten kupon ktoś już wyciął“) | „kupon“ jako sběrné jméno všech nabídek |
Název značky: **Rabatmat** (domena rabatmat.pl). Obchody pište tak, jak je píší sami (Eobuwie, x-kom, OleOle!).

## Typografie
- Tvrdá mezera před `%` a `zł`/`PLN`: `30 %`, `129 zł`; po jednopísmenných spojkách a předložkách **i, a, o, u, w, z** (sirotky): „w koszyku“ → `w&nbsp;koszyku`. Na webu to doplňuje `nbspFix()` při vykreslení; v surových textech může zůstat obyčejná mezera.
- Polské uvozovky „takie” (dolní otevírací, horní zavírací), ne "takie". Pomlčka s mezerami „ – “, ne „ - “ a ne dvě pomlčky. Tři tečky „…“.
- Datum „30 listopada 2026“ nebo „30. 11. 2026“ (v UI, kde je málo místa). Částky „1 299 zł“ (tvrdá mezera jako oddělovač tisíců).
- Titulky: velké písmeno jen na začátku a u vlastních jmen, bez tečky na konci.

## Skladba textu obchodu (`description_html`)
Žádný pevný šablonový kostra. Začni tím, co je u tohoto obchodu skutečně zajímavé (sortiment, dostawa, program lojalnościowy, outlet, sezon). 3–5 nadpisů `h2` formulovaných jako užitečné otázky/rady, ne jako štítky; každý obchod jiný pořádek. Vždy hned poznat, co Rabatmat nabízí (kody, promocje, darmowa dostawa) a že **podmínky určuje sklep**. Poznámka o afiliační provizi jednou, neutrálně. Interní odkazy jen: `/kody-rabatowe/`, `/sklepy/`, `/darmowa-dostawa/`, `/gazetki/`, `/promocje/`, `/najlepsze-rabaty/`, `/wyprzedaz/`, `/blog/` a články Magazynu.

## Zakázané (lint)
Rodové tvary (`-łeś/-łaś`), „zniżki 30 %“, „kupony i promocji“, přímé uvozovky ve viditelném textu, dvojité mezery, české/slovenské znaky a slova, AI klišé, superlativy-sliby, kódy kuponů v textu obchodu.
