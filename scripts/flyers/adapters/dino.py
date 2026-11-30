"""Dino Polska (marketdino.pl/gazetki/lista/standard): the Nuxt page carries every leaflet with the text "Gazetka aktywna od YYYY-MM-DD do YYYY-MM-DD"
and the official PDF (api.marketdino.pl/media/...)."""
from __future__ import annotations

import datetime as dt
import re

from model import Letak, is_alcohol, slugify
from net import Sit

NAZEV = "Dino"
SLUG = "dino"
WEB = "https://www.marketdino.pl/"
INTRO = "Aktualne gazetki promocyjne marketów Dino: gazetka tygodniowa i katalogi okolicznościowe. Ważność podajemy według gazetki sieci."
ZDROJ = "https://www.marketdino.pl/gazetki/lista/standard"
BLOK = re.compile(r'"([^"]{3,80})","[\d-]+ [\d:]+","[\d-]+ [\d:]+","[\d-]+ [\d:]+","Gazetka aktywna od (\d{4}-\d{2}-\d{2}) do (\d{4}-\d{2}-\d{2})"')
PDF = re.compile(r'"(https://api\.marketdino\.pl/media/filer_public/[^"]+\.pdf)"')


def stahni(sit: Sit) -> list[Letak]:
    t = sit.text(ZDROJ)
    out, seen = [], set()
    for m in BLOK.finditer(t):
        nazwa = m.group(1)
        p = PDF.search(t, m.end(), m.end() + 1500)
        if not p or p.group(1) in seen or is_alcohol(nazwa):
            continue
        seen.add(p.group(1))
        od, do = dt.date.fromisoformat(m.group(2)), dt.date.fromisoformat(m.group(3))
        weekly = re.match(r"gazetka \d+ ?/ ?\d{4}", nazwa.lower()) is not None
        titul = "" if weekly else (nazwa if nazwa.lower().startswith(("gazetka", "katalog")) else f"Katalog {nazwa}")
        out.append(Letak(obchod_slug=SLUG, obchod_nazev=NAZEV, externi_id=p.group(1).split("/")[-2], titul=titul, od=od, do=do,
                         zdroj_url=ZDROJ, pdf_url=p.group(1), varianta=None if weekly else slugify(nazwa)[:24].strip("-")))
    if not out:
        raise RuntimeError("Dino: no leaflets parsed (redesign?)")
    return out
