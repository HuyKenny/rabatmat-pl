#!/usr/bin/env python3
"""Freeze the locally running SSR app into a static site (Cloudflare Free plan, 2026-11).

    freeze.py --base http://127.0.0.1:8795 --client dist/client --db <local d1 .sqlite> --out dist-static \
              [--media-cache .media-cache]

The app runs with `wrangler dev --local` over a copy of the production D1 (env "render" in wrangler.jsonc). This script:
  * copies the build's static files (dist/client: /_astro, fonts, favicons),
  * crawls sitemaps + every internal link (HTML pages, robots.txt, sitemaps),
  * maps whitelisted query pages to path pages: /kody-rabatowe/?typ=kod&strona=2 -> /kody-rabatowe/typ/kod/strona/2/
    (links in the HTML are rewritten the same way; km-ux.ts redirects old ?query URLs in the browser),
  * saves the code-modal JSON for every offer on a page (/api/offer/{id}.json) and the search index (/api/index.json),
  * turns /go/ affiliate exits into `_redirects` rules (real 302) plus an HTML redirect page as fallback,
  * copies /media/ files (logos, flyer pages) from the local cache, the live site, or R2 (REST API),
  * writes `_redirects` (editorial redirects from D1 + /go/), `_headers` (security + cache) and 404.html,
  * adds 301s for URLs that used to exist and would now 404 (`gone_rules`): flyers that are no longer rendered
    → their chain's /gazetki/<chain>/, out-of-range listing pages (/…/strona/N/) → page 1 of that listing.
    `_redirects` rules win over assets, so a rule is only ever written for a path that has NO page in this build.
Nothing here talks to the production D1; the output is deployed as an assets-only Worker (no script runs per request).
"""
import argparse
import concurrent.futures as cf
import html as htmlmod
import json
import os
import re
import shutil
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import deque
from pathlib import Path

SITE_HOSTS = {"rabatmat.pl", "www.rabatmat.pl"}
LIVE = "https://rabatmat.pl"
QUERY_KEYS = ["kategoria", "typ", "strona"]          # same order as km-ux.ts queryToPath()
SKIP_PREFIX = ("/admin", "/api/", "/cdn-cgi/")
MAX_FILES = 19_500                                   # Free plan: 20 000 files per Worker version
MAX_REDIRECTS = 1_900                                # Workers static assets: 2 000 static redirect rules
# hub pages that no page links to while they are thin (noindex, not in the sitemap) but that exist and get visits
HUB_SEEDS = ["/swiateczne-promocje/", "/cyber-monday/", "/black-friday/", "/darmowa-dostawa/", "/wyprzedaz/", "/najlepsze-rabaty/"]
PAGE_HORIZON = 20       # out-of-range pagination: 301 for /strona/N/ up to page max(20, last + 5) of every listing
MAX_FLYER_RULES = 600   # newest gone flyers first; the rest falls back to the 404 page
UA = "rabatmat-pl-freeze/1.0"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


OPENER = urllib.request.build_opener(NoRedirect)


def fetch(url, tries=3, headers=None):
    """(status, headers, body). Redirects are not followed."""
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})})
            with OPENER.open(req, timeout=90) as r:
                return r.status, r.headers, r.read()
        except urllib.error.HTTPError as e:
            if e.code in (301, 302, 303, 307, 308):
                return e.code, e.headers, b""
            if e.code in (429, 500, 502, 503, 504) and i < tries - 1:
                time.sleep(2 * (i + 1))
                continue
            return e.code, e.headers, (e.read() if e.fp else b"")
        except Exception as e:  # noqa: BLE001 — network hiccup, retry
            if i == tries - 1:
                print(f"  fetch failed {url}: {e}", file=sys.stderr)
                return 0, {}, b""
            time.sleep(2 * (i + 1))
    return 0, {}, b""


def query_path(path, query):
    """'/kody-rabatowe/', 'typ=kod&strona=2' -> '/kody-rabatowe/typ/kod/strona/2/' (None if not mappable)."""
    if not path.endswith("/"):
        return None
    qs = urllib.parse.parse_qs(query, keep_blank_values=True)
    if not qs or any(k not in QUERY_KEYS for k in qs):
        return None
    tail = ""
    for k in QUERY_KEYS:
        v = (qs.get(k) or [""])[0]
        if not v:
            continue
        if not re.fullmatch(r"[a-z0-9-]{1,40}", v, re.I):
            return None
        tail += f"{k}/{v.lower()}/"
    return path + tail if tail else path


class Freezer:
    def __init__(self, base, out, workers, media_cache, cf_auth):
        self.base = base.rstrip("/")
        self.out = Path(out)
        self.workers = workers
        self.media_cache = Path(media_cache) if media_cache else None
        self.cf = cf_auth
        self.lock = threading.Lock()
        self.files = set()
        self.go = {}            # path -> absolute or site-relative target
        self.redirects = {}     # path -> (status, location) for non-/go/ redirects met while crawling
        self.errors = {}
        self.offers = set()
        self.media_src = {"cache": 0, "live": 0, "r2": 0, "missing": 0}

    # ---- helpers -----------------------------------------------------------------
    def internal(self, href, page_path):
        """Normalise a link to (path, query) on this site, or None."""
        if not href:
            return None
        href = htmlmod.unescape(href.strip())
        if href.startswith(("#", "mailto:", "tel:", "javascript:", "data:")):
            return None
        u = urllib.parse.urlsplit(urllib.parse.urljoin("https://rabatmat.pl" + page_path, href))
        if u.scheme not in ("http", "https") or u.hostname not in SITE_HOSTS:
            return None
        path = urllib.parse.unquote(u.path) or "/"
        return path, u.query

    def rewrite_links(self, text):
        """href="...?typ=kod&amp;strona=2" -> href=".../typ/kod/strona/2/" (relative and absolute site URLs)."""
        def sub(m):
            attr, q, val = m.group(1), m.group(2), m.group(3)
            raw = htmlmod.unescape(val)
            u = urllib.parse.urlsplit(raw)
            if not u.query or (u.netloc and u.hostname not in SITE_HOSTS):
                return m.group(0)
            p = query_path(u.path or "/", u.query)
            if p is None:
                return m.group(0)
            new = (f"{u.scheme}://{u.netloc}" if u.netloc else "") + p + (f"#{u.fragment}" if u.fragment else "")
            return f"{attr}={q}{htmlmod.escape(new, quote=True)}{q}"
        return re.sub(r'''\b(href)=(["'])([^"']*\?[^"']*)\2''', sub, text)

    def save(self, rel, data):
        dest = self.out / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        with self.lock:
            self.files.add(rel)

    @staticmethod
    def rel_html(path):
        if path.endswith("/"):
            return path.lstrip("/") + "index.html"
        return path.lstrip("/")

    # ---- media -------------------------------------------------------------------
    def media(self, path):
        rel = path.lstrip("/")
        if (self.out / rel).exists():
            return
        key = rel[len("media/"):]
        data = None
        cached = self.media_cache / key if self.media_cache else None
        if cached and cached.is_file():
            data = cached.read_bytes()
            src = "cache"
        if data is None:
            st, _, body = fetch(LIVE + urllib.parse.quote(path))
            if st == 200 and body:
                data, src = body, "live"
        if data is None and self.cf:
            acc, hdr = self.cf
            # CF API allows 1 200 requests / 5 min per user: back off on 429 instead of dropping the image
            # (first CI run 23. 11.: 660 flyer pages "media missing" although the objects were in R2)
            for attempt in range(6):
                st, _, body = fetch(f"https://api.cloudflare.com/client/v4/accounts/{acc}/r2/buckets/rabatmat-pl-media/objects/"
                                    + urllib.parse.quote(key, safe=""), headers=hdr)
                if st not in (429, 500, 502, 503, 504):
                    break
                time.sleep(min(60, 5 * 2 ** attempt))
            if st == 200 and body:
                data, src = body, "r2"
            elif st not in (404,):
                with self.lock:
                    self.media_src[f"r2 {st}"] = self.media_src.get(f"r2 {st}", 0) + 1
        if data is None:
            with self.lock:
                self.media_src["missing"] += 1
                self.errors[path] = "media missing"
            return
        if cached and src != "cache":
            cached.parent.mkdir(parents=True, exist_ok=True)
            cached.write_bytes(data)
        self.save(rel, data)
        with self.lock:
            self.media_src[src] += 1

    # ---- one URL -----------------------------------------------------------------
    def handle(self, item):
        path, query = item
        if path.startswith("/media/"):
            self.media(path)
            return []
        if path.startswith("/api/offer/"):
            oid = path.split("/")[3]
            st, _, body = fetch(f"{self.base}/api/offer/{oid}/")
            if st == 200:
                self.save(f"api/offer/{oid}.json", body)
            else:
                with self.lock:
                    self.errors[path] = st
            return []
        target_path = path
        if query:
            target_path = query_path(path, query)
            if target_path is None:
                return []
        rel = self.rel_html(target_path)
        if not path.startswith("/go/") and rel in self.files:
            return []
        url = self.base + urllib.parse.quote(path) + (("?" + query) if query else "")
        st, hdr, body = fetch(url)
        if st in (301, 302, 303, 307, 308):
            loc = hdr.get("Location", "")
            if path.startswith("/go/"):
                with self.lock:
                    self.go[path] = loc
                return [self.internal(loc, path)] if not loc.startswith("http") else []
            with self.lock:
                self.redirects[path] = (st, loc)
            n = self.internal(loc, path)
            return [n] if n else []
        if st != 200:
            with self.lock:
                self.errors[url[len(self.base):]] = st
            return []
        ctype = (hdr.get("Content-Type") or "").lower()
        if "text/html" not in ctype:
            self.save(path.lstrip("/") if not path.endswith("/") else rel, body)
            if "xml" in ctype:
                return [self.internal(x, path) for x in re.findall(r"<loc>\s*([^<\s]+)", body.decode("utf-8", "replace"))]
            return []
        text = body.decode("utf-8", "replace")
        new = []
        refs = re.findall(r'''(?:href|src|poster|data-src|data-km-go|data-full)\s*=\s*["']([^"']+)["']''', text)
        for s in re.findall(r'''srcset\s*=\s*["']([^"']+)["']''', text):
            refs += [x.strip().split(" ")[0] for x in s.split(",")]
        refs += [x for x in re.findall(r'''content\s*=\s*["']([^"']+)["']''', text) if x.startswith(("/", "https://rabatmat.pl"))]
        for r in refs:
            n = self.internal(r, path)
            if n:
                new.append(n)
        for oid in set(re.findall(r'data-km-offer="(\d+)"', text)):
            new.append((f"/api/offer/{oid}/", ""))
        self.save(rel, self.rewrite_links(text).encode("utf-8"))
        return new

    def crawl(self, start):
        queued = set()
        q = deque()
        for s in start:
            if s and s not in queued:
                queued.add(s)
                q.append(s)
        done = 0
        with cf.ThreadPoolExecutor(self.workers) as ex:
            futs = {}
            while q or futs:
                while q and len(futs) < self.workers * 3:
                    it = q.popleft()
                    p, qs = it
                    if p.startswith(SKIP_PREFIX) and not p.startswith("/api/offer/"):
                        continue
                    if p.startswith("/go/"):
                        it = (p if p.endswith("/") else p + "/", "")
                    elif qs and query_path(p, qs) is None:
                        it = (p, "")             # unknown params (utm, ?q=, …): the plain page
                    if it != (p, qs):
                        if it in queued:
                            continue
                        queued.add(it)
                    futs[ex.submit(self.handle, it)] = it
                if not futs:
                    break
                fin, _ = cf.wait(list(futs), return_when=cf.FIRST_COMPLETED)
                for f in fin:
                    futs.pop(f)
                    done += 1
                    try:
                        for n in f.result():
                            if n and n not in queued:
                                queued.add(n)
                                q.append(n)
                    except Exception as e:  # noqa: BLE001
                        print("  error:", e, file=sys.stderr)
                    if done % 500 == 0:
                        print(f"  {done} done, {len(self.files)} files, queue {len(q)}", flush=True)
                    if len(self.files) > MAX_FILES:
                        sys.exit(f"over {MAX_FILES} files — the Free plan allows 20 000 per Worker version")

    # ---- outputs -----------------------------------------------------------------
    def write_go_pages(self):
        for path, tgt in self.go.items():
            t = htmlmod.escape(tgt, quote=True)
            page = (f'<!doctype html><html lang="pl"><meta charset="utf-8"><meta name="robots" content="noindex,nofollow">'
                    f'<meta name="referrer" content="strict-origin-when-cross-origin">'
                    f'<meta http-equiv="refresh" content="0;url={t}"><title>Presmerovanie…</title>'
                    f'<p><a href="{t}" rel="nofollow sponsored">Przejdź do sklepu</a></p></html>')
            self.save(self.rel_html(path), page.encode("utf-8"))

    def has_page(self, path):
        return self.rel_html(path) in self.files

    def gone_rules(self, db_path):
        """301s for former URLs that this build no longer renders (never for a path that has a page)."""
        out = []
        if db_path:
            db = sqlite3.connect(db_path)
            rows = db.execute(
                "SELECT f.slug, c.slug FROM flyers f LEFT JOIN flyer_chains c ON c.id = f.chain_id WHERE f.market = 'pl' "
                "ORDER BY f.valid_from DESC, f.id DESC").fetchall()
            db.close()
            n = 0
            for slug, chain in rows:
                src = f"/gazetka/{slug}/"
                if not slug or not slug.isascii() or " " in slug or self.has_page(src):
                    continue
                tgt = f"/gazetki/{chain}/" if chain and self.has_page(f"/gazetki/{chain}/") else "/gazetki/"
                out.append(f"{src} {tgt} 301")
                n += 1
                if n >= MAX_FLYER_RULES:
                    break
        last = {}
        for f in self.files:
            m = re.fullmatch(r"(.*/)strona/(\d+)/index\.html", f)
            if m:
                last[m.group(1)] = max(last.get(m.group(1), 1), int(m.group(2)))
        for f in self.files:      # paginated listings that have a single page today (e.g. /kody-rabatowe/typ/kod/)
            m = re.fullmatch(r"((?:kody-rabatowe|sklepy|kategoria|blog)/(?:[^/]+/)*)index\.html", f)
            if m and "/strona/" not in "/" + m.group(1) and "/litera/" not in "/" + m.group(1):
                last.setdefault(m.group(1), 1)
        for base, n in sorted(last.items()):
            b = "/" + base
            if not self.has_page(b):
                continue
            for i in range(n + 1, max(PAGE_HORIZON, n + 5) + 1):
                out.append(f"{b}strona/{i}/ {b} 301")
            if not self.has_page(f"{b}strona/1/"):
                out.append(f"{b}strona/1/ {b} 301")
        return out

    def write_redirects(self, db_path):
        lines = []
        if db_path:
            db = sqlite3.connect(db_path)
            for f, t, st in db.execute("SELECT from_path, to_path, status FROM redirects WHERE market = 'pl' AND status IN (301, 302, 307, 308) ORDER BY from_path"):
                if " " in f or " " in t or not f.isascii():
                    continue
                lines.append(f"{f} {t} {st}")
            db.close()
        for line in self.gone_rules(db_path):
            if not any(l.startswith(line.split(" ", 1)[0] + " ") for l in lines):
                lines.append(line)
        for p, (st, loc) in sorted(self.redirects.items()):
            u = urllib.parse.urlsplit(loc)
            tgt = (u.path + (("?" + u.query) if u.query else "")) if (not u.netloc or u.hostname in SITE_HOSTS) else loc
            if tgt.rstrip("/") == p.rstrip("/") or " " in p or not p.isascii() or any(l.startswith(p + " ") for l in lines):
                continue
            lines.append(f"{p} {tgt} {301 if st in (301, 308) else 302}")
        go = 0
        for p, tgt in sorted(self.go.items()):
            line = f"{p} {tgt} 302"
            if (len(lines) >= MAX_REDIRECTS or len(line) > 1000 or " " in tgt or not tgt.isascii()
                    or not tgt.startswith(("https://", "/"))):   # _redirects rejects http:// targets
                continue                  # the HTML redirect page serves it
            lines.append(line)
            go += 1
        (self.out / "_redirects").write_text("\n".join(lines) + "\n", encoding="utf-8")
        return len(lines), go


HEADERS = """/*
  Content-Security-Policy: {csp}
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: DENY
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Cross-Origin-Opener-Policy: same-origin-allow-popups
  X-Permitted-Cross-Domain-Policies: none

/_astro/*
  Cache-Control: public, max-age=31536000, immutable

/fonts/*
  Cache-Control: public, max-age=31536000, immutable

/assets/*
  Cache-Control: public, max-age=2592000

/media/*
  Cache-Control: public, max-age=31536000, immutable
  Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox

/go/*
  X-Robots-Tag: noindex, nofollow
  Cache-Control: no-store

/api/*
  X-Robots-Tag: noindex
  Cache-Control: public, max-age=300

/szukaj/*
  X-Robots-Tag: noindex
"""

CSP = ("default-src 'self'; script-src 'self' 'inline-speculation-rules' https://www.googletagmanager.com; "
       "style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.google-analytics.com https://www.googletagmanager.com; "
       "frame-src https://maps.google.com https://www.google.com; "
       "connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com; "
       "font-src 'self'; manifest-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; "
       "object-src 'none'; upgrade-insecure-requests")


HTML_CACHE = "public, max-age=300, stale-while-revalidate=3600"


def html_rules(out):
    """Browser cache + Early Hints (Link preload) for the HTML pages ONLY.
    Duplicate headers in `_headers` are JOINED, so a `/*` Cache-Control would be merged with the immutable rules of /_astro, /media, /fonts and
    /go. The HTML sections are therefore listed explicitly (taken from the rendered output, so a new section needs no manual change)."""
    skip = {"_astro", "api", "assets", "fonts", "go", "media", ".well-known"}
    segs = sorted(d.name for d in out.iterdir() if d.is_dir() and d.name not in skip and any(d.rglob("index.html")))
    css = sorted((out / "_astro").glob("Base.*.css")) if (out / "_astro").is_dir() else []
    link = ['Link: </fonts/bricolage-km.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin']
    if css:
        link.append(f"Link: </_astro/{css[0].name}>; rel=preload; as=style")
    body = "".join(f"  {h}\n" for h in [f"Cache-Control: {HTML_CACHE}"] + link)
    return "".join(f"\n{path}\n{body}" for path in ["/"] + [f"/{s}/*" for s in segs])


def cf_auth():
    """R2 REST fallback for media: scoped token in CI (CLOUDFLARE_API_TOKEN), global key on Kenny's machine."""
    acc = os.environ.get("CLOUDFLARE_ACCOUNT_ID")
    tok = os.environ.get("CLOUDFLARE_API_TOKEN")
    email = os.environ.get("CLOUDFLARE_EMAIL")
    key = os.environ.get("CLOUDFLARE_API_KEY")
    if acc and tok:
        return acc, {"Authorization": f"Bearer {tok}"}
    if acc and email and key:
        return acc, {"X-Auth-Email": email, "X-Auth-Key": key}
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--client", required=True, help="dist/client of the render build")
    ap.add_argument("--db", help="local D1 sqlite (editorial redirects)")
    ap.add_argument("--out", required=True)
    ap.add_argument("--media-cache")
    ap.add_argument("--workers", type=int, default=6)
    a = ap.parse_args()
    out = Path(a.out)
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(a.client, out)
    fz = Freezer(a.base, out, a.workers, a.media_cache, cf_auth())
    for p in out.rglob("*"):
        if p.is_file():
            fz.files.add(str(p.relative_to(out)))
    t0 = time.time()
    start = [("/", ""), ("/robots.txt", ""), ("/sitemap.xml", ""), ("/szukaj/", ""), ("/api/index.json", "")] + [(h, "") for h in HUB_SEEDS]
    if a.db:
        # store exits that no page links to (store without a tracked link -> SSR sent them to the store page / homepage)
        # still answer, e.g. for links from sister sites
        db = sqlite3.connect(a.db)
        start += [(f"/go/s/{slug}/", "") for (slug,) in db.execute(
            "SELECT slug FROM stores WHERE market = 'pl' AND status = 'published' ORDER BY slug")]
        db.close()
    # /api/index.json is skipped by SKIP_PREFIX in crawl(); fetch it explicitly
    st, _, body = fetch(fz.base + "/api/index.json")
    if st != 200:
        sys.exit(f"/api/index.json: HTTP {st}")
    fz.save("api/index.json", body)
    fz.crawl(start)
    st, _, body = fetch(fz.base + "/zz-nie-istnieje-" + str(int(t0)) + "/")
    if st == 404 and body:
        fz.save("404.html", body)
    fz.write_go_pages()
    nred, ngo = fz.write_redirects(a.db)
    (out / "_headers").write_text(HEADERS.format(csp=CSP) + html_rules(out), encoding="utf-8")
    nfiles = sum(1 for p in out.rglob("*") if p.is_file())
    pages = sum(1 for f in fz.files if f.endswith(".html"))
    meta = {"files": nfiles, "html": pages, "offers_json": sum(1 for f in fz.files if f.startswith("api/offer/")),
            "go": len(fz.go), "go_rules": ngo, "redirect_rules": nred, "media": fz.media_src,
            "errors": len(fz.errors), "error_sample": dict(list(fz.errors.items())[:15]), "seconds": round(time.time() - t0)}
    print(json.dumps(meta, ensure_ascii=False))
    (out.parent / (out.name + ".meta.json")).write_text(json.dumps(meta, ensure_ascii=False, indent=1))
    if nfiles > MAX_FILES:
        sys.exit("too many files")
    if pages < int(os.environ.get("KSK_MIN_PAGES", "40")):
        sys.exit(f"only {pages} HTML pages — refusing to deploy a broken render")


if __name__ == "__main__":
    main()
