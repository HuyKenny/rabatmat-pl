#!/usr/bin/env python3
"""Read-only freshness check of the evidence-backed manual offers (scripts/data/store-offers-pl/batch-*.json).
Re-fetches every evidence_url and looks for the stored evidence_quote. Reports OK / QUOTE GONE / BLOCKED (403, 5xx, timeout).
Nothing is written anywhere; a 'QUOTE GONE' line means the offer text should be re-checked by hand (shops reword, but also end promos).
  python3 scripts/audit-evidence-offers.py [--out reports.md]
"""
import concurrent.futures as cf
import glob
import html
import json
import re
import sys
import urllib.request

UA = "Mozilla/5.0 (compatible; RabatmatPL-audit/1.0; +https://rabatmat.pl/)"


def norm(s: str) -> str:
    s = html.unescape(re.sub(r"<[^>]+>", " ", s))
    return re.sub(r"[^0-9a-ząćęłńóśźż%]+", " ", s.lower()).strip()


def check(it):
    try:
        r = urllib.request.urlopen(urllib.request.Request(it["evidence_url"], headers={"User-Agent": UA, "Accept-Language": "pl"}), timeout=25)
        body = r.read(2_500_000).decode("utf8", "ignore")
    except Exception as e:  # noqa: BLE001
        return it, f"BLOCKED ({getattr(e, 'code', type(e).__name__)})"
    return it, "OK" if norm(it["evidence_quote"]) in norm(body) else "QUOTE GONE"


items = []
for f in sorted(glob.glob("scripts/data/store-offers-pl/batch-*.json")):
    d = json.load(open(f))
    items += d if isinstance(d, list) else d.get("items", d.get("offers", []))
with cf.ThreadPoolExecutor(8) as ex:
    res = list(ex.map(check, items))
lines = [f"# Evidence-backed offers freshness ({len(items)} offers)", ""]
for status in ("QUOTE GONE", "BLOCKED", "OK"):
    rows = [(i, s) for i, s in res if s.startswith(status)]
    lines.append(f"## {status} ({len(rows)})")
    lines += [f"- {i['slug']}: {i['title']} — {s} — {i['evidence_url']}" for i, s in rows]
    lines.append("")
out = "\n".join(lines)
if "--out" in sys.argv:
    open(sys.argv[sys.argv.index("--out") + 1], "w").write(out)
print(out)
