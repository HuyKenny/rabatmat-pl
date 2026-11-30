#!/usr/bin/env python3
"""rabatmat.pl: hide leaflets that ended more than N days ago (default 45) and delete their images from R2 + media/flyer_pages rows.

    python3 cleanup.py            # list only
    python3 cleanup.py --delete [--days 45]
"""
from __future__ import annotations

import argparse
import datetime as dt
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cf import Cf  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=45)
    ap.add_argument("--delete", action="store_true")
    a = ap.parse_args()
    cf = Cf()
    limit = (dt.date.today() - dt.timedelta(days=a.days)).isoformat()
    old = cf.d1("SELECT id, slug FROM flyers WHERE market = 'pl' AND valid_to < ? AND status != 'hidden' AND source LIKE 'feed:%'", [limit])
    print(f"ended before {limit}: {len(old)} leaflets")
    n = 0
    for f in old:
        keys = [r["r2_key"] for r in cf.d1("SELECT m.r2_key FROM flyer_pages p JOIN media m ON m.id = p.media_id WHERE p.flyer_id = ?", [f["id"]])]
        print(f"  {f['slug']}: {len(keys)} pages")
        if not a.delete:
            continue
        allk = keys + [k.replace("/s-", "/t-") for k in keys]
        with ThreadPoolExecutor(8) as ex:
            for k, code in zip(allk, ex.map(cf.r2_delete, allk)):
                if code >= 300 and code != 404:
                    print(f"    ! R2 DELETE {k}: {code}")
        now = int(time.time())
        cf.d1_batch([("DELETE FROM flyer_pages WHERE flyer_id = ?", [f["id"]]),
                     ("UPDATE flyers SET status = 'hidden', page_count = 0, updated_at = ? WHERE id = ?", [now, f["id"]])] +
                    [("DELETE FROM media WHERE r2_key = ?", [k]) for k in keys])
        n += len(keys)
    if a.delete and old:
        cf.d1("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [int(time.time())])
    print(f"{'deleted' if a.delete else 'would delete'}: {n or len(old)} pages/leaflets")
    return 0


if __name__ == "__main__":
    sys.exit(main())
