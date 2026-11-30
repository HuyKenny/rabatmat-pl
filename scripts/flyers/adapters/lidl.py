"""Lidl Polska (lidl.pl). The leaflet list on lidl.pl links to /l/pl/gazetki/<slug>/; the official leaflet API
(endpoints.leaflets.schwarz, the same one the viewer calls) returns validity (offerStartDate/offerEndDate) and the PDF."""
from __future__ import annotations

import datetime as dt
import re

from model import DNI_GEN, Letak, is_alcohol
from net import Sit

NAZEV = "Lidl"
SLUG = "lidl"
WEB = "https://www.lidl.pl/"
INTRO = "Aktualne gazetki promocyjne Lidl Polska: oferta tygodnia od poniedziałku i od czwartku oraz katalogi okolicznościowe. Ceny i ważność podajemy według gazetki sieci."
ZDROJ = "https://www.lidl.pl/c/nasze-gazetki/s10008614"
API = "https://endpoints.leaflets.schwarz/v4/flyer?flyer_identifier={}&region_id=0"
LINK = re.compile(r"https://www\.lidl\.pl/l/pl/gazetki/([a-z0-9-]+)/ar/0")


def stahni(sit: Sit) -> list[Letak]:
    slugs = list(dict.fromkeys(LINK.findall(sit.text(ZDROJ))))
    if not slugs:
        raise RuntimeError("Lidl PL: no leaflet links on the list page (redesign?)")
    out = []
    for s in slugs:
        if is_alcohol(s):
            continue
        j = sit.get(API.format(s)).json()
        f = j.get("flyer") if j.get("success") else None
        if not f or not f.get("pdfUrl"):
            print(f"  ! Lidl PL: {s} has no flyer/pdf")
            continue
        od = dt.date.fromisoformat(f["offerStartDate"] or f["startDate"])
        do = dt.date.fromisoformat(f["offerEndDate"] or f["endDate"])
        katalog = "katalog" in s or (f.get("name") or "").lower().startswith("katalog")
        dlugi = (do - od).days > 8
        titul = "Katalog" if katalog else ("Oferta specjalna" if dlugi else f"Gazetka od {DNI_GEN[od.weekday()]}")
        out.append(Letak(obchod_slug=SLUG, obchod_nazev=NAZEV, externi_id=f["id"], titul=titul, od=od, do=do,
                         zdroj_url=f.get("flyerUrlAbsolute") or ZDROJ, pdf_url=f["pdfUrl"], varianta="katalog" if katalog else ("specjalna" if dlugi else None)))
    return out
