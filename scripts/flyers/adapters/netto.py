"""Netto Polska (netto.pl/gazetka-netto/): the page itself embeds the leaflet list (validity in run_from/run_till, UTC for Warsaw
midnight) and the page images of each leaflet. Alcohol catalogues (strong spirits, wine) are skipped."""
from __future__ import annotations

import datetime as dt
import json
import re
from zoneinfo import ZoneInfo

from model import Letak, is_alcohol
from net import Sit

NAZEV = "Netto"
SLUG = "netto"
WEB = "https://netto.pl/"
INTRO = "Aktualne gazetki promocyjne Netto: gazetka spożywcza, gazetka non-food i katalogi sezonowe. Ważność podajemy według gazetki sieci."
ZDROJ = "https://www.netto.pl/gazetka-netto/"
WAW = ZoneInfo("Europe/Warsaw")


def _titul(label: str) -> tuple[str, str]:
    l = label.lower()
    if "nonfood" in l or "non-food" in l:
        return "Gazetka non-food", "nonfood"
    if "food" in l:
        return "Gazetka spożywcza", "food"
    if "zabawk" in l:
        return "Katalog zabawek", "zabawki"
    return "Katalog", re.sub(r"[^a-z0-9]+", "-", l).strip("-")[:30]


def _data(s: str) -> dt.date:
    return dt.datetime.strptime(s, "%Y-%m-%dT%H:%M:%S%z").astimezone(WAW).date()


def stahni(sit: Sit) -> list[Letak]:
    t = sit.text(ZDROJ).replace('\\"', '"').replace("\\u0026", "&")
    i = t.find('"leaflets":[')
    if i < 0:
        raise RuntimeError("Netto: no leaflets block in the page (redesign?)")
    arr, _ = json.JSONDecoder().raw_decode(t[i + len('"leaflets":'):])
    out = []
    for l in arr:
        c = l["catalog"]
        if is_alcohol(c["label"]):
            continue
        pages = [p["zoom"] for p in l.get("pages", []) if p.get("zoom")]
        if not pages:
            continue
        od = _data(c["run_from"])
        # run_till is 22:59:59 UTC = last second of the Warsaw day before the next midnight -> still that day
        do = _data(c["run_till"])
        titul, var = _titul(c["label"])
        out.append(Letak(obchod_slug=SLUG, obchod_nazev=NAZEV, externi_id=c["id"], titul=titul, od=od, do=do,
                         zdroj_url=ZDROJ + f"?leafletid={c['id']}", obrazky=pages, varianta=var))
    return out
