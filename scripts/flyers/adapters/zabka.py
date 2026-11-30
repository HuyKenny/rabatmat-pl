"""Żabka (zabka.pl): www.zabka.pl/gazetka-promocyjna|gazetka-spozywcza embed the Publitas publications on gazetka.zabka.pl
(robots.txt allows it). Validity is in the publication's own description ("od 18.11 do 01.12.2026"). Alcohol catalogue skipped."""
from __future__ import annotations

import datetime as dt
import html
import re

from model import Letak, is_alcohol
from net import Sit

NAZEV = "Żabka"
SLUG = "zabka"
WEB = "https://www.zabka.pl/"
INTRO = "Aktualne gazetki promocyjne Żabki: oferta spożywcza i gazetka promocyjna dla sklepów w całej Polsce. Ważność podajemy według gazetki sieci."
STRONY = ["https://www.zabka.pl/gazetka-promocyjna/", "https://www.zabka.pl/gazetka-spozywcza/"]
BASE = "https://gazetka.zabka.pl"
DATA = re.compile(r"od (\d{1,2})\.(\d{1,2})(?:\.(\d{4}))? do (\d{1,2})\.(\d{1,2})\.(\d{4})", re.I)
ETYKIETY = (("spozywcza", "Gazetka spożywcza"), ("promocyjna", "Gazetka promocyjna"))


def stahni(sit: Sit) -> list[Letak]:
    slugs: list[str] = []
    for u in STRONY:
        slugs += re.findall(r"gazetka\.zabka\.pl/([a-z0-9-]+)", sit.text(u))
    slugs = [s for s in dict.fromkeys(slugs) if s not in ("robots", "feed") and not is_alcohol(s)]
    if not slugs:
        raise RuntimeError("Zabka: no Publitas slugs on the page (redesign?)")
    out = []
    for s in slugs:
        r = sit.get(f"{BASE}/{s}/")
        if r.status_code != 200:
            continue
        m = re.search(r'og:description"\s+content="([^"]*)"', r.text)
        d = DATA.search(html.unescape(m.group(1))) if m else None
        if not d:
            print(f"  - Zabka {s}: no validity text, skipped")
            continue
        d1, m1, y1, d2, m2, y2 = d.groups()
        do = dt.date(int(y2), int(m2), int(d2))
        od = dt.date(int(y1 or y2), int(m1), int(d1))
        sp = sit.get(f"{BASE}/{s}/spreads.json").json()
        img = []
        for sd in sp:
            for pg in sd.get("pages", []):
                im = pg.get("images") or {}
                u = next((im[k] for k in ("at1600", "at2000", "at1200") if im.get(k)), None)
                if u:
                    img.append(u if u.startswith("http") else "https://view.publitas.com" + u)
        if not img:
            continue
        titul = next((e for k, e in ETYKIETY if k in s), "Gazetka")
        out.append(Letak(obchod_slug=SLUG, obchod_nazev=NAZEV, externi_id=s, titul=titul, od=od, do=do,
                         zdroj_url=f"{BASE}/{s}/", obrazky=img, varianta=titul.split()[-1] if titul != "Gazetka" else None))
    return out
