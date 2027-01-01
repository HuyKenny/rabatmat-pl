#!/usr/bin/env python3
"""Smoke test of the deployed static rabatmat.pl (after scripts/static/build.sh deploys dist-static/).

    smoke.py https://rabatmat.pl [--out dist-static]

Checks home, robots, sitemaps, search index, a store page, a code-modal JSON, /go/ exits (real 302 to a non-site host),
the 404 page and an old ?strona= URL. Exits 1 on any failure.
"""
import time
import json
import random
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

base = sys.argv[1].rstrip("/")
out = Path(sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else "dist-static")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


op = urllib.request.build_opener(NoRedirect)


def get(path):
    req = urllib.request.Request(base + path, headers={"User-Agent": "rabatmat-pl-smoke/1.0"})
    try:
        with op.open(req, timeout=30) as r:
            return r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read() if e.fp else b""


fails = []
waf = []


def check(path, want, test=None, label=""):
    st, h, body = get(path)
    for _ in range(4):  # a fresh deploy takes a few seconds to reach every edge; retry before calling it a failure
        if st == want and (test is None or test(st, h, body)):
            break  # a changed /go/ target also needs the retry: an edge may still serve the previous deploy
        time.sleep(8)
        st, h, body = get(path)
    if st == 403 and (h.get("cf-mitigated") or "").lower() == "challenge":
        # the zone WAF challenges datacenter IPs (GitHub runners); the deploy itself succeeded -> not a site failure
        print(f"WAF {st} {path} (challenge from this IP, not checked)")
        waf.append(path)
        return
    ok = st == want and (test is None or test(st, h, body))
    print(f"{'ok ' if ok else 'BAD'} {st} {path} {label}")
    if not ok:
        fails.append(path)
    return st, h, body


check("/", 200, lambda s, h, b: b"km-" in b and b"rabatmat" in b.lower())
check("/robots.txt", 200, lambda s, h, b: b"Sitemap:" in b)
check("/sitemap.xml", 200, lambda s, h, b: b"<loc>" in b)
check("/szukaj/?q=alza", 200, lambda s, h, b: b"data-km-search-out" in b)
check("/api/index.json", 200, lambda s, h, b: len(json.loads(b)["stores"]) > 20)
stores = sorted(p.parent.name for p in out.glob("sklep/*/index.html"))
for s in random.sample(stores, min(3, len(stores))):
    check(f"/sklep/{s}/", 200, lambda st, h, b: b"<h1" in b)
offers = sorted(out.glob("api/offer/*.json"))
for o in random.sample(offers, min(2, len(offers))):
    check(f"/api/offer/{o.stem}.json", 200, lambda st, h, b: "id" in json.loads(b))
redir = (out / "_redirects").read_text().splitlines() if (out / "_redirects").exists() else []
go = [l.split() for l in redir if l.startswith("/go/")]
for p, tgt, _ in random.sample(go, min(4, len(go))):
    check(p, 302, lambda s, h, b, t=tgt: h.get("Location", "") == t and "rabatmat.pl" not in t.split("/")[2], "-> affiliate")
gopages = [str(p.parent.relative_to(out)) for p in out.glob("go/**/index.html")]
for p in random.sample(gopages, min(2, len(gopages))):
    check(f"/{p}/", 302 if any(l[0] == f"/{p}/" for l in go) else 200)
check("/zz-nie-istnieje-smoke/", 404)
check("/sklepy/?strona=2", 200)
print(f"{len(fails)} failures" + (f", {len(waf)} not checked (WAF challenge from this IP)" if waf else ""))
sys.exit(1 if fails else 0)
