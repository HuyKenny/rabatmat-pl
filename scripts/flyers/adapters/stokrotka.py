"""Stokrotka (stokrotka.pl/oferta/gazetki-promocyjne/): every leaflet has a visible "OD d-m-yyyy DO d-m-yyyy" and an official PDF download."""
from __future__ import annotations

import datetime as dt
import html
import re

from model import Letak, is_alcohol
from net import Sit

NAZEV = "Stokrotka"
SLUG = "stokrotka"
WEB = "https://stokrotka.pl/"
INTRO = "Aktualne gazetki promocyjne Stokrotki: supermarket, market, Express i katalogi sezonowe. Ważność każdej gazetki podajemy według informacji sieci."
ZDROJ = "https://stokrotka.pl/oferta/gazetki-promocyjne/"
NAZWA = re.compile(r'<a href="https://stokrotka\.pl/oferta/gazetki-promocyjne/[a-z0-9-]+-(\d+)\.html" title="([^"]*)" class="NAME')
# the validity text sits right before that leaflet's own "download-file" button
DATA = re.compile(r'OD\s+(\d{1,2})-(\d{1,2})-(\d{4})\s+DO\s+(\d{1,2})-(\d{1,2})-(\d{4})(?:\s|<[^>]*>)*?<a href="https://stokrotka\.pl/oferta/gazetki-promocyjne/([a-z0-9-]+)-(\d+)\.html"')


def stahni(sit: Sit) -> list[Letak]:
    t = sit.text(ZDROJ)
    nazwy = {i: html.unescape(n).strip() for i, n in NAZWA.findall(t)}
    out, seen = [], set()
    for m in DATA.finditer(t):
        slug, gid = m.group(7), m.group(8)
        nazwa = nazwy.get(gid, slug.replace("-", " ").capitalize()).rstrip("!").strip()
        if gid in seen or is_alcohol(nazwa) or "alko" in m.group(0).lower():
            continue
        seen.add(gid)
        d1, m1, y1, d2, m2, y2 = map(int, m.groups()[:6])
        od, do = dt.date(y1, m1, d1), dt.date(y2, m2, d2)
        titul = f"Gazetka {nazwa}" if not nazwa.lower().startswith(("gazetka", "katalog")) else nazwa
        out.append(Letak(obchod_slug=SLUG, obchod_nazev=NAZEV, externi_id=gid, titul=titul, od=od, do=do,
                         zdroj_url=f"https://stokrotka.pl/oferta/gazetki-promocyjne/{slug}-{gid}.html",
                         pdf_url=f"https://stokrotka.pl/oferta/gazetki-promocyjne/download-file,{slug}-{gid}.html", varianta=slug))
    if not out:
        raise RuntimeError("Stokrotka: no leaflets parsed (redesign?)")
    return out
