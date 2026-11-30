"""POLOmarket (polomarket.pl/gazetka): the list shows each leaflet with its date range ("25.11 - 01.12"); the leaflet itself is a
static flipbook on gazetki.polomarket.pl (no robots restrictions), pages are files/assets/common/page-html5-substrates/pageNNNN_4.jpg."""
from __future__ import annotations

import re

from model import Letak, rok_dla
from net import Sit

NAZEV = "POLOmarket"
SLUG = "polomarket"
WEB = "https://polomarket.pl/"
INTRO = "Aktualne gazetki promocyjne POLOmarketu: oferta od wtorku i od soboty oraz superhity tygodnia. Ważność podajemy według gazetki sieci."
ZDROJ = "https://polomarket.pl/gazetka"
# Nuxt state: link:"https://gazetki.polomarket.pl/gazetki/<slug>/",availabilityDateRange:"25.11 - 01.12"
STAN = re.compile(r'name:"([^"]*)",image:"[^"]*",imageAlt:[^,]*,link:"(https:\\u002F\\u002Fgazetki\.polomarket\.pl[^"]+)",availabilityDateRange:"(\d{1,2})\.(\d{1,2}) - (\d{1,2})\.(\d{1,2})"')
STRON = 60


def _katalogi(sit: Sit, t: str):
    for m in STAN.finditer(t):
        yield m.group(1), m.group(2).replace("\\u002F", "/"), *map(int, m.groups()[2:])


def stahni(sit: Sit) -> list[Letak]:
    hrefy = re.findall(r'href="(/gazetka/\d+)[^"]*"', sit.text(ZDROJ))
    out, seen = [], set()
    for h in dict.fromkeys(hrefy):
        t = sit.text("https://polomarket.pl" + h)
        for nazwa, link, d1, m1, d2, m2 in _katalogi(sit, t):
            if link in seen:
                continue
            seen.add(link)
            od = rok_dla(d1, m1)
            do = rok_dla(d2, m2, od)
            if do < od:
                do = do.replace(year=do.year + 1)
            idx = sit.text(link)
            n = max([int(x) for x in re.findall(r'href="\./(\d+)/"', idx)] or [0])
            if n < 2:
                print(f"  ! POLOmarket {link}: page count not found")
                continue
            slug = link.rstrip("/").split("/")[-1]
            img = [f"{link}files/assets/common/page-html5-substrates/page{i:04d}_4.jpg" for i in range(1, min(n, STRON) + 1)]
            titul = "Superhity" if "superhity" in slug else "Gazetka"
            out.append(Letak(obchod_slug=SLUG, obchod_nazev=NAZEV, externi_id=slug, titul=titul if titul != "Gazetka" else "", od=od, do=do,
                             zdroj_url=link, obrazky=img, varianta=slug.split("-id-")[0].replace("oferta-", "")))
    return out
