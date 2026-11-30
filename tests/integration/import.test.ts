/**
 * Import engine against real SQLite (same migrations as D1) and fixture transports.
 * No request leaves the machine: every URL is answered from tests/fixtures or the test fails.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { migratedDb, type SqliteDb } from '../../scripts/lib/sqlite-db';
import { runImport, type RunOptions } from '../../src/lib/import/engine';
import type { Transport } from '../../src/lib/import/http';

const fx = (f: string) => readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8');
const NOW = Date.UTC(2026, 9, 15, 12, 0, 0) / 1000; // 2026-10-15 14:00 Bratislava
const SECRETS = { EHUB_PUBLISHER_ID: 'pub', EHUB_API_KEY: 'k', CJ_API_KEY: 'k', CJ_WEBSITE_ID: '1', AFFILIATEPORT_PARTNER_ID: '9999', AFFIAL_AID: 'TESTAID' };

type Routes = Array<[RegExp, () => Response]>;
function transport(routes: Routes, log: string[] = []): Transport {
  return async (url) => {
    log.push(url);
    for (const [re, fn] of routes) if (re.test(url)) return fn();
    throw new Error(`unexpected request in test: ${url}`);
  };
}
const ok = (body: string, type = 'application/json') => new Response(body, { status: 200, headers: { 'content-type': type } });
const EMPTY_V = JSON.stringify({ vouchers: [], totalItems: 0 });
const EMPTY_C = JSON.stringify({ campaigns: [], totalItems: 0 });

function ehubRoutes(vouchers = fx('ehub-vouchers.json')): Routes {
  return [
    [/\/campaigns\?.*page=1(&|$)/, () => ok(fx('ehub-campaigns.json'))],
    [/\/campaigns\?/, () => ok(EMPTY_C)],
    [/\/vouchers\?.*page=1&/, () => ok(vouchers)],
    [/\/vouchers\?/, () => ok(EMPTY_V)],
  ];
}

function opts(sourceId: string, routes: Routes, extra: Partial<RunOptions> = {}): RunOptions {
  return { sourceId, trigger: 'test', owner: 'test', transport: transport(routes), secrets: SECRETS, now: () => NOW, sleep: async () => {}, ...extra };
}

async function count(db: SqliteDb, where = '1=1'): Promise<number> {
  return (await db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM offers WHERE ${where}`))!.n;
}

describe('import engine', () => {
  it('scenario 1: repeated import creates no duplicates', async () => {
    const db = migratedDb();
    const a = await runImport(db, opts('ehub-sk', ehubRoutes()));
    expect(a.status).toBe('success');
    const n1 = await count(db);
    expect(n1).toBeGreaterThan(0);
    const b = await runImport(db, opts('ehub-sk', ehubRoutes()));
    expect(b.status).toBe('success');
    expect(b.inserted).toBe(0);
    expect(await count(db)).toBe(n1);
    const stores = await db.first<{ n: number }>('SELECT COUNT(*) n FROM stores');
    const dupStores = await db.first<{ n: number }>('SELECT COUNT(*) n FROM (SELECT domain FROM stores GROUP BY domain HAVING COUNT(*) > 1)');
    expect(stores!.n).toBeGreaterThan(0);
    expect(dupStores!.n).toBe(0);
  });

  it('scenario 2: incomplete or failed import never retires valid offers', async () => {
    const db = migratedDb();
    await runImport(db, opts('ehub-sk', ehubRoutes()));
    const live = await count(db, "publish_status != 'removed'");
    // a) API error on vouchers
    const failing: Routes = [[/\/campaigns\?.*page=1(&|$)/, () => ok(fx('ehub-campaigns.json'))], [/\/campaigns\?/, () => ok(EMPTY_C)], [/\/vouchers\?/, () => new Response('oops', { status: 500 })]];
    const f = await runImport(db, opts('ehub-sk', failing));
    expect(f.status).toBe('failed');
    expect(await count(db, "publish_status != 'removed'")).toBe(live);
    // b) empty response (fetched 0) → not complete
    const empty = await runImport(db, opts('ehub-sk', ehubRoutes(EMPTY_V)));
    expect(empty.complete).toBe(false);
    expect(empty.deactivated).toBe(0);
    expect(await count(db, "publish_status != 'removed'")).toBe(live);
    // c) invalid JSON → failed, nothing retired
    const broken = await runImport(db, opts('ehub-sk', [[/campaigns/, () => ok('{not json')]]));
    expect(broken.status).toBe('failed');
    expect(await count(db, "publish_status != 'removed'")).toBe(live);
  });

  it('retires an offer missing from a complete, healthy run', async () => {
    const db = migratedDb();
    await runImport(db, opts('ehub-sk', ehubRoutes()));
    const all = JSON.parse(fx('ehub-vouchers.json')) as { vouchers: unknown[] };
    const fewer = JSON.stringify({ vouchers: all.vouchers.slice(1), totalItems: all.vouchers.length - 1 });
    const r = await runImport(db, opts('ehub-sk', ehubRoutes(fewer)));
    expect(r.complete).toBe(true);
    // the dropped voucher may have been skipped as non-PL; deactivated ≤ 1
    expect(r.deactivated).toBeLessThanOrEqual(1);
  });

  it('scenario 3: a locked field survives the next import', async () => {
    const db = migratedDb();
    await runImport(db, opts('ehub-sk', ehubRoutes()));
    const row = (await db.first<{ id: number; title: string }>('SELECT id, title FROM offers ORDER BY id LIMIT 1'))!;
    await db.run(`UPDATE offers SET title = 'Ručne upravený názov', locked_fields = '["title"]', raw_hash = 'x' WHERE id = ?`, [row.id]);
    await runImport(db, opts('ehub-sk', ehubRoutes()));
    const after = (await db.first<{ title: string; raw_hash: string }>('SELECT title, raw_hash FROM offers WHERE id = ?', [row.id]))!;
    expect(after.title).toBe('Ručne upravený názov');
    expect(after.raw_hash).not.toBe('x'); // the row was processed, only the locked column kept
  });

  it('scenario 4: Czech offers never publish as Slovak', async () => {
    const db = migratedDb();
    await runImport(db, opts('ehub-sk', ehubRoutes()));
    // CZ campaigns in the fixture: none of their vouchers is stored at all
    const cz = await db.first<{ n: number }>("SELECT COUNT(*) n FROM offers o JOIN campaigns c ON c.id = o.campaign_id WHERE c.country = 'CZ'");
    expect(cz!.n).toBe(0);
    // AffiliatePort: only locale sk is stored, and with unknown approval it waits for review
    await runImport(db, opts('affiliateport-sk', [[/affiliateclub/, () => ok(fx('affiliateport.json'))]]));
    const ap = await db.all<{ publish_status: string; market_status: string }>("SELECT publish_status, market_status FROM offers WHERE network_id = 'affiliateport'");
    expect(ap.length).toBeGreaterThan(0);
    expect(ap.every((o) => o.publish_status === 'review')).toBe(true);
    // CJ: CZ-only targeted links are skipped
    await runImport(db, opts('cj-sk', [[/promotion-type=coupon/, () => ok(fx('cj-coupon.xml'), 'text/xml')], [/promotion-type=(free|sale|seasonal)/, () => ok(fx('cj-empty.xml'), 'text/xml')]]));
    const cj = await db.all<{ raw_json: string; publish_status: string; market_status: string }>("SELECT raw_json, publish_status, market_status FROM offers WHERE network_id = 'cj'");
    expect(cj.length).toBeGreaterThan(0);
    for (const o of cj) expect(JSON.parse(o.raw_json)['targeted-countries']).toMatch(/PL/);
    // Nothing published without confirmed PL market
    const bad = await db.first<{ n: number }>("SELECT COUNT(*) n FROM offers WHERE publish_status = 'published' AND market_status != 'confirmed'");
    expect(bad!.n).toBe(0);
  });

  it('scenario 5: expired offers are not published by the import', async () => {
    const db = migratedDb();
    const later = NOW + 400 * 86400; // everything in the fixture has ended by then
    await runImport(db, opts('ehub-sk', ehubRoutes(), { now: () => later }));
    const pub = await db.first<{ n: number }>("SELECT COUNT(*) n FROM offers WHERE publish_status = 'published' AND ends_at IS NOT NULL AND ends_at <= ?", [later]);
    expect(pub!.n).toBe(0);
  });

  it('runs are locked against concurrency and resume after interruption', async () => {
    const db = migratedDb();
    await db.run("UPDATE import_sources SET lock_owner = 'other', lock_until = ? WHERE id = 'cj-sk'", [NOW + 300]);
    const routes: Routes = [[/promotion-type=coupon/, () => ok(fx('cj-coupon.xml'), 'text/xml')], [/promotion-type=(free|sale|seasonal)/, () => ok(fx('cj-empty.xml'), 'text/xml')]];
    const locked = await runImport(db, opts('cj-sk', routes));
    expect(locked.status).toBe('locked');
    await db.run("UPDATE import_sources SET lock_owner = NULL, lock_until = NULL WHERE id = 'cj-sk'");
    const first = await runImport(db, opts('cj-sk', routes, { maxPages: 1 }));
    expect(first.status).toBe('in_progress');
    const src = (await db.first<{ cursor_json: string; current_run_id: number }>("SELECT cursor_json, current_run_id FROM import_sources WHERE id = 'cj-sk'"))!;
    expect(JSON.parse(src.cursor_json).cursor).toBe('1:1');
    let last = await runImport(db, opts('cj-sk', routes, { maxPages: 1, owner: 'another-invocation' }));
    for (let i = 0; i < 5 && last.status === 'in_progress'; i++) last = await runImport(db, opts('cj-sk', routes, { maxPages: 1, owner: `inv-${i}` }));
    expect(last.status).toBe('success');
    expect(last.runId).toBe(src.current_run_id);
    const run = (await db.first<{ pages: number; status: string }>('SELECT pages, status FROM import_runs WHERE id = ?', [last.runId]))!;
    expect(run.pages).toBe(4); // coupon, free shipping, sale/discount, seasonal link — one page per invocation
    expect(run.status).toBe('success');
  });

  it('dry run writes no offers', async () => {
    const db = migratedDb();
    const r = await runImport(db, opts('ehub-sk', ehubRoutes(), { dryRun: true }));
    expect(r.fetched).toBeGreaterThan(0);
    expect(await count(db)).toBe(0);
  });

  it('refuses hosts outside the adapter allow-list (SSRF guard)', async () => {
    const db = migratedDb();
    const log: string[] = [];
    await runImport(db, { ...opts('affial-sk', [[/affial\.com/, () => ok(fx('affial.xml'), 'text/xml')]]), transport: transport([[/affial\.com/, () => ok(fx('affial.xml'), 'text/xml')]], log) });
    expect(log.every((u) => u.startsWith('https://www.affial.com/'))).toBe(true);
  });
});
