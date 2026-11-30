#!/usr/bin/env python3
"""Load a `wrangler d1 export` dump into the local miniflare D1 file used by `wrangler dev --local`.

    d1-load.py --file <miniflare .sqlite> --dump prod.sql[.gz] [--snapshot before.sqlite]

The miniflare file must exist already (create it with `wrangler d1 execute DB --local --command "SELECT 1"`); it is
replaced by a fresh database built from the dump in one transaction (fast even on an SD card). --snapshot keeps an
identical copy, the baseline for d1-diff.py after the local import.
"""
import argparse
import gzip
import os
import shutil
import sqlite3


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", required=True)
    ap.add_argument("--dump", required=True)
    ap.add_argument("--snapshot")
    a = ap.parse_args()
    opener = gzip.open if a.dump.endswith(".gz") else open
    with opener(a.dump, "rt", encoding="utf-8") as f:
        sql = f.read()
    # the export wraps itself in a transaction on some versions; we use our own
    sql = sql.replace("BEGIN TRANSACTION;", "").replace("\nCOMMIT;", "\n")
    for suffix in ("", "-wal", "-shm", "-journal"):
        if os.path.exists(a.file + suffix):
            os.remove(a.file + suffix)
    db = sqlite3.connect(a.file)
    db.execute("PRAGMA journal_mode=DELETE")
    db.executescript("PRAGMA foreign_keys=OFF; BEGIN;\n" + sql + "\nCOMMIT;")
    n = sum(db.execute(f'SELECT count(*) FROM "{t}"').fetchone()[0]
            for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").fetchall())
    db.close()
    if a.snapshot:
        shutil.copyfile(a.file, a.snapshot)
    print(f"d1-load: {n} rows -> {a.file}")


if __name__ == "__main__":
    main()
