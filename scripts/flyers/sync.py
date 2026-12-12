#!/usr/bin/env python3
"""rabatmat.pl: download current leaflets of Polish chains -> WEBP pages -> R2 + D1 (flyer_chains / flyers / flyer_pages / media).

    python3 sync.py --dry                 # download + render 3 pages per leaflet, write nothing
    python3 sync.py --only lidl --dry
    python3 sync.py                       # production write (D1 rabatmat-pl-production, R2 rabatmat-pl-media)

Dedup: flyers.source = 'feed:<hash>' (hash = chain + external id + validity). Leaflets without a validity date are never imported; ended ones
and ones starting later than a week ahead are skipped. Per leaflet at most MAX_PAGES pages (1200 px WEBP + 480 px thumbnails t-NN).
Only plain HTTP requests are made: a 401/403/429 answer stops that chain (nothing is bypassed).
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import importlib.util
import io
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "adapters"))

from cf import Cf                      # noqa: E402
from model import Letak                # noqa: E402
from net import Blocked, Sit           # noqa: E402

WIDTH, QUALITY = 1200, 72
THUMB_W, THUMB_Q = 480, 58
MAX_PAGES = 40
MAX_PER_CHAIN = 6
AHEAD_DAYS = 8
DRY_PAGES = 3


def load_adapters(only: str | None) -> list:
    out = []
    for p in sorted((HERE / "adapters").glob("*.py")):
        if p.name.startswith("_"):
            continue
        spec = importlib.util.spec_from_file_location(f"pl_{p.stem}", p)
        m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m)
        if only and m.SLUG != only:
            continue
        out.append(m)
    return out


def webp(im, width: int, quality: int, upscale=False) -> bytes:
    from PIL import Image
    im = im.convert("RGB")
    if im.width > width or upscale:
        im = im.resize((width, max(1, round(im.height * width / im.width))), Image.LANCZOS)
    b = io.BytesIO()
    im.save(b, "WEBP", quality=quality, method=4)
    return b.getvalue()


def render_pdf(pdf: Path, limit: int) -> list:
    """PDF -> list of PIL images (first `limit` pages, width WIDTH). PyMuPDF if present, else pdftoppm."""
    from PIL import Image
    try:
        import fitz
    except ImportError:
        fitz = None
    out = []
    if fitz:
        doc = fitz.open(pdf)
        for i in range(min(limit, doc.page_count)):
            pg = doc[i]
            pix = pg.get_pixmap(matrix=fitz.Matrix(WIDTH / pg.rect.width, WIDTH / pg.rect.width), alpha=False)
            out.append(Image.frombytes("RGB", (pix.width, pix.height), pix.samples))
        return out
    tmp = pdf.parent / "pp"
    tmp.mkdir(exist_ok=True)
    subprocess.run(["pdftoppm", "-jpeg", "-jpegopt", "quality=90", "-f", "1", "-l", str(limit), "-scale-to-x", str(WIDTH), "-scale-to-y", "-1", str(pdf), str(tmp / "p")], check=True, capture_output=True)
    for f in sorted(tmp.glob("p-*.jpg")):
        im = Image.open(f)
        im.load()
        out.append(im)
    return out


def fetch_images(sit: Sit, urls: list[str]) -> list:
    from PIL import Image

    def one(u):
        r = sit.get(u, timeout=120)
        if r.status_code != 200:
            raise RuntimeError(f"page image HTTP {r.status_code} {u[:80]}")
        im = Image.open(io.BytesIO(r.content))
        im.load()
        return im
    with ThreadPoolExecutor(6) as ex:
        return list(ex.map(one, urls))


def get_pages(sit: Sit, l: Letak, limit: int, work: Path) -> list:
    if l.pdf_url:
        r = sit.get(l.pdf_url, timeout=300)
        if r.status_code != 200 or not r.content.startswith(b"%PDF"):
            raise RuntimeError(f"PDF not downloaded (HTTP {r.status_code})")
        f = work / "l.pdf"
        f.write_bytes(r.content)
        return render_pdf(f, limit)
    return fetch_images(sit, l.obrazky[:limit])


def setup_chain(cf: Cf, m) -> int:
    host = urllib.parse.urlparse(m.WEB).hostname.removeprefix("www.")
    st = cf.d1("SELECT id FROM stores WHERE market = 'pl' AND status = 'published' AND (domain = ? OR domain = ?) LIMIT 1", [host, "www." + host])
    now = int(time.time())
    cf.d1("INSERT INTO flyer_chains (market, slug, name, website, store_id, intro, disabled, created_at, updated_at) VALUES ('pl', ?, ?, ?, ?, ?, 0, ?, ?) "
          "ON CONFLICT (market, slug) DO UPDATE SET website = excluded.website, store_id = COALESCE(flyer_chains.store_id, excluded.store_id), "
          "intro = COALESCE(flyer_chains.intro, excluded.intro)",
          [m.SLUG, m.NAZEV, m.WEB, st[0]["id"] if st else None, getattr(m, "INTRO", None), now, now])
    return cf.d1("SELECT id FROM flyer_chains WHERE market = 'pl' AND slug = ?", [m.SLUG])[0]["id"]


def upload_leaflet(cf: Cf, m, chain_id: int, l: Letak, imgs: list) -> str:
    now = int(time.time())
    enc = []
    with ThreadPoolExecutor(4) as ex:
        enc = list(ex.map(lambda im: (webp(im, WIDTH, QUALITY), webp(im, THUMB_W, THUMB_Q, upscale=True), im.size), imgs))
    jobs = []
    for i, (full, th, _) in enumerate(enc, start=1):
        jobs += [(f"flyers/{m.SLUG}/{l.hash}/s-{i:02d}.webp", full), (f"flyers/{m.SLUG}/{l.hash}/t-{i:02d}.webp", th)]
    with ThreadPoolExecutor(8) as ex:
        list(ex.map(lambda kv: cf.r2_put(*kv), jobs))
    slug = l.slug
    if cf.d1("SELECT 1 AS x FROM flyers WHERE market = 'pl' AND slug = ?", [slug]):
        slug = f"{slug}-{l.hash[:6]}"
    stmts = []
    for i, (full, _, size) in enumerate(enc, start=1):
        key = f"flyers/{m.SLUG}/{l.hash}/s-{i:02d}.webp"
        stmts.append(("INSERT INTO media (market, r2_key, mime, bytes, width, height, alt, sha256, purpose, created_by, created_at) VALUES ('pl', ?, 'image/webp', ?, ?, ?, ?, ?, 'flyer', ?, ?) ON CONFLICT (r2_key) DO NOTHING",
                      [key, len(full), size[0], size[1], f"{l.titul_zobrazeny} strona {i}", hashlib.sha256(full).hexdigest(), f"flyers-pl:{m.SLUG}", now]))
    stmts.append(("INSERT INTO flyers (market, chain_id, slug, title, valid_from, valid_to, page_count, source, status, created_at, updated_at) VALUES ('pl', ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?)",
                  [chain_id, slug, l.titul_zobrazeny, l.od.isoformat(), l.do.isoformat(), len(enc), f"feed:{l.hash}" + (":derived" if l.end_derived else ""), now, now]))
    for i in range(1, len(enc) + 1):
        stmts.append(("INSERT INTO flyer_pages (flyer_id, page_no, media_id) VALUES ((SELECT id FROM flyers WHERE market = 'pl' AND slug = ?), ?, (SELECT id FROM media WHERE r2_key = ?))",
                      [slug, i, f"flyers/{m.SLUG}/{l.hash}/s-{i:02d}.webp"]))
    for i in range(0, len(stmts), 40):
        cf.d1_batch(stmts[i:i + 40])
    return slug


def main() -> int:
    try:
        sys.stdout.reconfigure(line_buffering=True)
    except AttributeError:
        pass
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--only")
    ap.add_argument("--limit", type=int, default=0, help="max new leaflets per run (0 = no limit)")
    a = ap.parse_args()
    cf = Cf()
    sit = Sit()
    today = dt.date.today()
    adapters = load_adapters(a.only)
    print(f"adapters: {', '.join(m.SLUG for m in adapters)}  (dry={a.dry}, today={today})")
    known = {r["source"].removesuffix(":derived") for r in cf.d1("SELECT source FROM flyers WHERE market = 'pl'")}
    # second dedup key: some feeds (Dino) hand out a new external id per run and some chains (Lidl) extend the end date,
    # both change the hash and re-imported the same leaflet. Same chain + title + start = same leaflet; a later end only extends it.
    known_leaf = {(r["chain_id"], r["title"], r["valid_from"]): (r["id"], r["valid_to"]) for r in cf.d1("SELECT id, chain_id, title, valid_from, valid_to FROM flyers WHERE market = 'pl' AND status = 'published'")}
    done = errors = 0
    status = []
    for m in adapters:
        print(f"\n=== {m.NAZEV} ===")
        t0 = time.time()
        try:
            letaky = m.stahni(sit)
        except Blocked as e:
            print(f"  BLOCKED: {e}")
            status.append((m.SLUG, "BLOCKED"))
            errors += 1
            continue
        except Exception as e:
            print(f"  ADAPTER FAILED: {type(e).__name__}: {e}")
            status.append((m.SLUG, f"FAILED {type(e).__name__}"))
            errors += 1
            continue
        letaky = [l for l in letaky if l.do >= today and l.od <= today + dt.timedelta(days=AHEAD_DAYS)]
        letaky.sort(key=lambda l: (l.od > today, l.do))
        print(f"  usable leaflets: {len(letaky)}")
        chain_id, n_new, n_err = None, 0, 0
        for l in letaky[:MAX_PER_CHAIN]:
            src = f"feed:{l.hash}"
            if src in known:
                print(f"  = {l.titul_zobrazeny} {l.od}..{l.do} already imported")
                continue
            if chain_id is None:
                chain_id = setup_chain(cf, m) if not a.dry else None
            if chain_id is not None and (chain_id, l.titul_zobrazeny, l.od.isoformat()) in known_leaf:
                fid, vto = known_leaf[(chain_id, l.titul_zobrazeny, l.od.isoformat())]
                if l.do.isoformat() > vto and not a.dry:
                    cf.d1("UPDATE flyers SET valid_to = ?, updated_at = ? WHERE id = ?", [l.do.isoformat(), int(time.time()), fid])
                    known_leaf[(chain_id, l.titul_zobrazeny, l.od.isoformat())] = (fid, l.do.isoformat())
                    print(f"  ~ {l.titul_zobrazeny} {l.od}: end extended {vto} -> {l.do}")
                else:
                    print(f"  = {l.titul_zobrazeny} {l.od}..{l.do} already imported (same title and start)")
                continue
            if a.limit and done >= a.limit:
                break
            work = Path(tempfile.mkdtemp(prefix="flyer-"))
            try:
                limit = DRY_PAGES if a.dry else MAX_PAGES
                imgs = get_pages(sit, l, limit, work)
                if not imgs:
                    raise RuntimeError("no pages rendered")
                print(f"  + {l.titul_zobrazeny} {l.od}..{l.do}: {len(imgs)} pages {imgs[0].size[0]}x{imgs[0].size[1]}")
                if a.dry:
                    n_new += 1
                    continue
                if chain_id is None:
                    chain_id = setup_chain(cf, m)
                slug = upload_leaflet(cf, m, chain_id, l, imgs)
                known.add(src)
                n_new += 1
                done += 1
                print(f"      ok /gazetka/{slug}/")
            except Blocked as e:
                print(f"  BLOCKED: {e}")
                n_err += 1
                break
            except Exception as e:
                print(f"  ! {l.titul_zobrazeny}: {type(e).__name__}: {e}")
                n_err += 1
            finally:
                shutil.rmtree(work, ignore_errors=True)
        errors += n_err
        status.append((m.SLUG, f"ok new={n_new} errors={n_err}" if not n_err or n_new else f"FAILED errors={n_err}"))
        print(f"  [{m.SLUG}] {time.time() - t0:.0f}s")
    if not a.dry and done:
        cf.d1("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [int(time.time())])
    print(f"\nnew leaflets: {done}, errors: {errors}")
    for s, st in status:
        print(f"  {s}: {st}")
    summ = Path(__import__("os").environ.get("GITHUB_STEP_SUMMARY", ""))
    if summ.name:
        with open(summ, "a") as f:
            f.write("### flyers sync\n\n| chain | result |\n|---|---|\n" + "\n".join(f"| {s} | {st} |" for s, st in status) + f"\n\nnew leaflets: {done}\n")
    return 1 if status and all(st.startswith(("BLOCKED", "FAILED")) for _, st in status) else 0


if __name__ == "__main__":
    sys.exit(main())
