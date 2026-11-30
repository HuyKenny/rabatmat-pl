#!/usr/bin/env python3
"""Rows changed by the local import -> SQL for the production D1 (Cloudflare Free plan, 2026-11).

    d1-diff.py --before before.sqlite --after <local d1 .sqlite> --out diff.sql [--max-rows 9000]

Compares every table row by row (primary key, or rowid when a table has none) and writes
  * upserts (INSERT … ON CONFLICT(pk) DO UPDATE) for new and changed rows — never INSERT OR REPLACE, which would
    delete the old row first and fire ON DELETE CASCADE on child tables,
  * deletes for rows the import removed (children first).
Tables are ordered by their foreign keys (parents first for upserts, children first for deletes).
Only rows the local import touched are sent, so editorial changes made in D1 meanwhile (other scripts, Malina cron)
survive unless the import changed the very same row. Exits 3 when the diff is larger than --max-rows (D1 write budget).
"""
import argparse
import sqlite3
import sys

# import_errors: per-row import warnings, only shown by the (retired) admin; ~1.3 k rows a day of the 10 k D1 write budget
SKIP = {"d1_migrations", "sqlite_sequence", "_cf_KV", "_cf_METADATA", "import_errors"}


def lit(v):
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)):
        return repr(v)
    if isinstance(v, bytes):
        return "X'" + v.hex() + "'"
    return "'" + str(v).replace("'", "''") + "'"


def tables(db):
    names = [r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
             if r[0] not in SKIP and not r[0].startswith("_cf_")]
    deps = {t: {r[2] for r in db.execute(f'PRAGMA foreign_key_list("{t}")') if r[2] != t and r[2] in names} for t in names}
    order, seen = [], set()

    def visit(t, stack=()):
        if t in seen or t in stack:
            return
        for d in sorted(deps[t]):
            visit(d, stack + (t,))
        seen.add(t)
        order.append(t)
    for t in sorted(names):
        visit(t)
    return order


def key_cols(db, t):
    info = list(db.execute(f'PRAGMA table_info("{t}")'))
    pk = [r[1] for r in sorted((r for r in info if r[5]), key=lambda r: r[5])]
    return [r[1] for r in info], pk


def rows(db, t, cols, pk):
    sel = ", ".join(f'"{c}"' for c in cols)
    if pk:
        k = [cols.index(c) for c in pk]
        return {tuple(r[i] for i in k): r for r in db.execute(f'SELECT {sel} FROM "{t}"')}
    return {(r[0],): r[1:] for r in db.execute(f'SELECT rowid, {sel} FROM "{t}"')}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--before", required=True)
    ap.add_argument("--after", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--max-rows", type=int, default=9000)
    a = ap.parse_args()
    b = sqlite3.connect(a.before)
    n = sqlite3.connect(a.after)
    order = tables(n)
    ups, dels, stats = [], [], {}
    for t in order:
        cols, pk = key_cols(n, t)
        if not b.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (t,)).fetchone():
            sys.exit(f"table {t} is new locally — run migrations on D1 first")
        old, new = rows(b, t, cols, pk), rows(n, t, cols, pk)
        u = d = 0
        clist = ", ".join(f'"{c}"' for c in cols)
        for k, r in new.items():
            if old.get(k) == r:
                continue
            if pk:
                rest = [c for c in cols if c not in pk]
                upd = ", ".join(f'"{c}" = excluded."{c}"' for c in rest) or None
                conflict = ", ".join(f'"{c}"' for c in pk)
                ups.append(f'INSERT INTO "{t}" ({clist}) VALUES ({", ".join(lit(v) for v in r)}) ON CONFLICT ({conflict}) '
                           + (f"DO UPDATE SET {upd};" if upd else "DO NOTHING;"))
            else:
                # no declared key: replace by rowid (tables without FKs pointing at them)
                ups.append(f'DELETE FROM "{t}" WHERE rowid = {k[0]};')
                ups.append(f'INSERT INTO "{t}" (rowid, {clist}) VALUES ({k[0]}, {", ".join(lit(v) for v in r)});')
            u += 1
        for k in old.keys() - new.keys():
            where = " AND ".join(f'"{c}" = {lit(v)}' for c, v in zip(pk, k)) if pk else f"rowid = {k[0]}"
            dels.append((t, f'DELETE FROM "{t}" WHERE {where};'))
            d += 1
        if u or d:
            stats[t] = (u, d)
    pos = {t: i for i, t in enumerate(order)}
    dels.sort(key=lambda x: -pos[x[0]])
    total = sum(u + d for u, d in stats.values())
    with open(a.out, "w", encoding="utf-8") as f:
        f.write("PRAGMA defer_foreign_keys = ON;\n")
        f.write("\n".join(ups) + "\n")
        f.write("\n".join(s for _, s in dels) + "\n")
    print("d1-diff:", total, "rows", {t: f"+{u}/-{d}" for t, (u, d) in stats.items()})
    if total > a.max_rows:
        print(f"d1-diff: {total} rows > --max-rows {a.max_rows}; not pushing (D1 Free write budget)", file=sys.stderr)
        sys.exit(3)


if __name__ == "__main__":
    main()
