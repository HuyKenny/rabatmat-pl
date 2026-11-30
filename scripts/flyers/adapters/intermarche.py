"""Intermarché Polska (intermarche.pl/gazetka): list with "Oferta ważna od dd.mm do dd.mm"; each leaflet page has the year in its description
("ważna od 19.11 do 23.12.2026") and a PDF on mobile.intermarche.pl."""
from __future__ import annotations

import datetime as dt
import html
import re

from model import Letak, is_alcohol, slugify
from net import Sit

NAZEV = "Intermarché"
SLUG = "intermarche"
WEB = "https://intermarche.pl/"
INTRO = "Aktualne gazetki promocyjne Intermarché: gazetka tygodniowa, oferty specjalne i katalogi świąteczne. Ważność podajemy według gazetki sieci."
ZDROJ = "https://intermarche.pl/gazetka"
KARTA = re.compile(r'<h3[^>]*>([^<]+)</h3><p[^>]*>([^<]*ważna[^<]*)</p>.*?href="(/gazetka/[0-9a-f]{24})"', re.S)
DATA = re.compile(r"ważna od (\d{1,2})\.(\d{1,2}) do (\d{1,2})\.(\d{1,2})\.(\d{4})")
PDF = re.compile(r'https://mobile\.intermarche\.pl/files/[0-9a-f]+\.pdf')


def stahni(sit: Sit) -> list[Letak]:
    t = html.unescape(sit.text(ZDROJ))
    out, seen = [], set()
    for m in KARTA.finditer(t):
        nazwa, href = m.group(1).strip(), m.group(3)
        if href in seen or is_alcohol(nazwa):
            continue
        seen.add(href)
        p = html.unescape(sit.text("https://intermarche.pl" + href))
        d, pdf = DATA.search(p), PDF.search(p)
        if not d or not pdf:
            print(f"  - Intermarche {href}: no date or pdf, skipped")
            continue
        d1, m1, d2, m2, y2 = map(int, d.groups())
        do = dt.date(y2, m2, d2)
        od = dt.date(y2 if m1 <= m2 else y2 - 1, m1, d1)
        n = nazwa.lower()
        titul = "" if n == "gazetka promocyjna" else nazwa
        out.append(Letak(obchod_slug=SLUG, obchod_nazev=NAZEV, externi_id=href.rsplit("/", 1)[1], titul=titul, od=od, do=do,
                         zdroj_url="https://intermarche.pl" + href, pdf_url=pdf.group(0),
                         varianta=slugify(n)[:24].strip("-") if titul else None))
    if not out:
        raise RuntimeError("Intermarche: no leaflets parsed (redesign?)")
    return out
