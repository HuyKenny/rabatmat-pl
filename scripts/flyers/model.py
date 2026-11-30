"""Flyer model + helpers shared by the adapters (port of the SK pipeline, Polish texts).

Every chain publishes leaflets differently, so an adapter is a small module that only returns a list of `Letak`.
Everything else (download, render, R2 upload, D1 rows) is done uniformly by sync.py.

An adapter exposes:
    NAZEV = 'Lidl'                  # chain name as shown on the site
    SLUG  = 'lidl'                  # flyer_chains.slug
    WEB   = 'https://www.lidl.pl/'  # official site (matched to stores.domain)
    INTRO = '...'                   # Polish intro for /gazetki/<slug>/ (chains without a stores row)
    def stahni(sit) -> list[Letak]
"""
from __future__ import annotations

import datetime as dt
import hashlib
import re
from dataclasses import dataclass, field

DNI_GEN = ["poniedziałku", "wtorku", "środy", "czwartku", "piątku", "soboty", "niedzieli"]


@dataclass
class Letak:
    obchod_slug: str
    obchod_nazev: str
    externi_id: str            # id at the chain: primary dedup key
    titul: str                 # variant label in Polish ("Katalog zabawek"); '' = plain "Gazetka <chain>"
    od: dt.date
    do: dt.date
    zdroj_url: str
    pdf_url: str | None = None
    obrazky: list[str] = field(default_factory=list)
    varianta: str | None = None   # slug part when a chain publishes several leaflets at once
    end_derived: bool = False

    def __post_init__(self):
        if not self.pdf_url and not self.obrazky:
            raise ValueError(f"{self.obchod_slug}/{self.externi_id}: no PDF and no images")
        if self.do < self.od:
            raise ValueError(f"{self.obchod_slug}/{self.externi_id}: end before start")

    @property
    def hash(self) -> str:
        konec = "open" if self.end_derived else self.do.isoformat()
        return hashlib.sha1(f"{self.obchod_slug}|{self.externi_id}|{self.od.isoformat()}|{konec}".encode()).hexdigest()[:16]

    @property
    def slug(self) -> str:
        casti = [self.obchod_slug]
        if self.varianta:
            casti.append(slugify(self.varianta))
        casti += ["gazetka", f"{self.od.day}-{self.od.month}-{self.od.year}"]
        return "-".join(c for c in casti if c)

    @property
    def titul_zobrazeny(self) -> str:
        return f"{self.titul} {self.obchod_nazev}" if self.titul else f"Gazetka {self.obchod_nazev}"


def slugify(text: str) -> str:
    t = text.translate(str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ", "acelnoszzACELNOSZZ")).lower()
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")


def is_alcohol(text: str) -> bool:
    """Alcohol advertising is restricted in Poland: such catalogues are never imported."""
    t = text.lower()
    return any(w in t for w in ("alkohol", "wina", "wino", "mocne", "mocnych", "piwo", "piwa", "whisky", "spirytus", "win-"))


def rok_dla(d: int, m: int, ref: dt.date | None = None) -> dt.date:
    """dd.mm without a year -> nearest plausible date (within +-6 months of today)."""
    ref = ref or dt.date.today()
    best = None
    for y in (ref.year - 1, ref.year, ref.year + 1):
        try:
            c = dt.date(y, m, d)
        except ValueError:
            continue
        if best is None or abs((c - ref).days) < abs((best - ref).days):
            best = c
    if best is None:
        raise ValueError(f"bad date {d}.{m}")
    return best
