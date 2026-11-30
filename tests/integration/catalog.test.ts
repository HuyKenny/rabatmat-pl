/** Catalog import: every PL shop of every network, published only when approved + linked + confirmed PL + not restricted. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { migratedDb, type SqliteDb } from '../../scripts/lib/sqlite-db';
import { runImport } from '../../src/lib/import/engine';
import type { Transport } from '../../src/lib/import/http';
import { restrictedReason } from '../../src/lib/core/restricted';

const fx = (f: string) => readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8');
const NOW = Date.UTC(2026, 9, 15, 12) / 1000;
const ok = (b: string) => new Response(b, { status: 200 });
const SECRETS = { EHUB_PUBLISHER_ID: 'p', EHUB_API_KEY: 'k', CJ_API_KEY: 'k', CJ_WEBSITE_ID: '101379513', AFFILIATEPORT_API_KEY_FULL: 'k', AFFILIATEPORT_PARTNER_ID: '9', AFFIAL_AID: 'AID', ESPOLUPRACE_NETWORK_ID: 'n', ESPOLUPRACE_API_KEY: 'k', DOGNET_EMAIL: 'e', DOGNET_PASSWORD: 'p', DOGNET_CHANNEL_CODE: 'c' };

const transport: Transport = async (url, init) => {
  if (/api\.ehub\.cz.*campaigns\?.*page=1(&|$)/.test(url)) return ok(fx('ehub-campaigns.json'));
  if (/api\.ehub\.cz.*campaigns/.test(url)) return ok('{"campaigns":[]}');
  if (/scaletrk\.com.*page=1&/.test(url)) return ok(fx('ap-offers.json'));
  if (/scaletrk\.com/.test(url)) return ok('{"info":{"offers":[]}}');
  if (/advertiser-lookup/.test(url)) return ok(fx('cj-advertisers.xml'));
  if (/link-search/.test(url)) return ok(fx('cj-link-one.xml'));
  if (/hasoffers.*generateTrackingLink/.test(url)) return ok('{"response":{"status":1,"data":{"click_url":"https://espoluprace.go2cloud.org/aff_c?offer_id=1&aff_id=2"}}}');
  if (/hasoffers/.test(url)) return ok(fx('espoluprace-offers.json'));
  if (/affial\.com/.test(url)) return ok(fx('affial.xml'));
  if (/dognet.*auth\/login/.test(url)) return ok('{"token":"t"}');
  if (/dognet.*ad-channels/.test(url)) return ok('{"data":[{"id":1,"code":"c"}]}');
  if (/dognet.*campaigns\/mine/.test(url)) return ok(fx('dognet-campaigns.json'));
  if (/dognet.*links\/generate/.test(url)) return ok(JSON.stringify({ data: { url: 'https://go.dognet.com/?a_aid=x&chid=y&url=https%3A%2F%2Fshop.pl%2F' }, init: String(init?.method) }));
  throw new Error(`unexpected request: ${url}`);
};

async function run(db: SqliteDb, source: string, extra: object = {}) {
  await db.run('UPDATE import_sources SET lock_owner = NULL, lock_until = NULL WHERE id = ?', [source]);
  return runImport(db, { sourceId: source, trigger: 'test', owner: 't', now: () => NOW, sleep: async () => {}, transport, secrets: SECRETS, ...extra });
}
const ALL = ['ehub-catalog-sk', 'affiliateport-catalog-sk', 'cj-catalog-sk', 'espoluprace-catalog-sk', 'affial-catalog-sk', 'dognet-catalog-sk'];

describe('catalog import', () => {
  it('imports shops of all networks; only approved + linked + PL are published; dedup by domain', async () => {
    const db = migratedDb();
    for (const s of ALL) {
      const r = await run(db, s);
      expect(r.status, `${s}: ${r.message}`).toBe('success');
    }
    const byNet = await db.all<{ n: string; c: number }>('SELECT network_id n, COUNT(*) c FROM campaigns GROUP BY 1');
    expect(byNet.map((x) => x.n).sort()).toEqual(['affial', 'affiliateport', 'cj', 'dognet', 'ehub', 'espoluprace']);
    const stores = await db.all<{ status: string; domain: string; restricted_reason: string | null; brand: string | null }>("SELECT s.status, s.domain, s.restricted_reason, b.logo_source_url AS brand FROM stores s LEFT JOIN brands b ON b.id = s.brand_id");
    expect(stores.length).toBeGreaterThan(10);
    expect(new Set(stores.map((s) => s.domain)).size).toBe(stores.length); // one store per domain
    // every published store has an approved campaign with a tracking link
    const bad = await db.first<{ n: number }>("SELECT COUNT(*) n FROM stores s WHERE s.status = 'published' AND NOT EXISTS (SELECT 1 FROM campaigns c WHERE c.store_id = s.id AND c.approval_status = 'approved' AND c.tracking_url IS NOT NULL)");
    expect(bad!.n).toBe(0);
    // approval unknown (Affial) and pending (AffiliatePort fixture row 0) never publish
    const unpub = await db.first<{ n: number }>("SELECT COUNT(*) n FROM stores s JOIN campaigns c ON c.store_id = s.id WHERE c.network_id = 'affial' AND s.status = 'published'");
    expect(unpub!.n).toBe(0);
    // restricted (dating from eSpolupráce) stays in review with a reason
    const dating = stores.filter((s) => s.restricted_reason);
    expect(dating.length).toBeGreaterThan(0);
    expect(dating.every((s) => s.status === 'review')).toBe(true);
    // a Czech-domain shop of an PL-targeted program may wait in review, but is never published
    expect(stores.filter((s) => s.domain.endsWith('.cz') && s.status === 'published')).toEqual([]);
    // logo sources stored from the network data (eHUB logoUrl, AffiliatePort image)
    expect((await db.first<{ n: number }>('SELECT COUNT(*) n FROM brands WHERE logo_source_url IS NOT NULL'))!.n).toBeGreaterThan(5);
    // CJ tracking link comes from link-search, deep-link template ready
    const cj = await db.first<{ tracking_url: string; deeplink_template: string }>("SELECT tracking_url, deeplink_template FROM campaigns WHERE network_id = 'cj' LIMIT 1");
    expect(cj!.tracking_url).toContain('/click-');
    expect(cj!.deeplink_template).toContain('{url}');
  });

  it('is idempotent and respects locked campaign fields', async () => {
    const db = migratedDb();
    await run(db, 'affiliateport-catalog-sk');
    const n1 = (await db.first<{ n: number }>('SELECT COUNT(*) n FROM stores'))!.n;
    const camp = (await db.first<{ id: number }>('SELECT id FROM campaigns LIMIT 1'))!;
    await db.run(`UPDATE campaigns SET approval_status = 'rejected', locked_fields = '["approval_status"]' WHERE id = ?`, [camp.id]);
    const r = await run(db, 'affiliateport-catalog-sk');
    expect(r.inserted).toBe(0);
    expect((await db.first<{ n: number }>('SELECT COUNT(*) n FROM stores'))!.n).toBe(n1);
    expect((await db.first<{ a: string }>('SELECT approval_status a FROM campaigns WHERE id = ?', [camp.id]))!.a).toBe('rejected');
  });

  it('a failing API leaves existing stores untouched and reports the error', async () => {
    const db = migratedDb();
    await run(db, 'affiliateport-catalog-sk');
    const n = (await db.first<{ n: number }>("SELECT COUNT(*) n FROM stores WHERE status = 'published'"))!.n;
    const r = await run(db, 'affiliateport-catalog-sk', { transport: async () => new Response('x', { status: 500 }) });
    expect(r.status).toBe('failed');
    expect((await db.first<{ n: number }>("SELECT COUNT(*) n FROM stores WHERE status = 'published'"))!.n).toBe(n);
  });

  it('catalog reuses the store the coupon import already created for the campaign (no empty duplicates)', async () => {
    const db = migratedDb();
    await run(db, 'cj-sk'); // coupon import first: creates stores from offer destinations
    const before = (await db.first<{ n: number }>('SELECT COUNT(*) n FROM stores'))!.n;
    await run(db, 'cj-catalog-sk');
    const orphans = await db.first<{ n: number }>('SELECT COUNT(*) n FROM stores s WHERE NOT EXISTS (SELECT 1 FROM campaigns c WHERE c.store_id = s.id) AND NOT EXISTS (SELECT 1 FROM offers o WHERE o.store_id = s.id)');
    expect(orphans!.n).toBe(0);
    expect((await db.first<{ n: number }>('SELECT COUNT(*) n FROM stores'))!.n).toBeGreaterThanOrEqual(before);
  });

  it('restricted shops: adult, gambling, dating', () => {
    expect(restrictedReason('Seznamka EliteDate', 'elitedate.pl')).toBe('randki');
    expect(restrictedReason('Tipsport kasino', 'tipsport.pl')).toBe('hazard');
    expect(restrictedReason('Vimax.pl', 'vimax.pl')).toBe('treści dla dorosłych');
    expect(restrictedReason('Isexshop', 'isexshop.pl')).toBe('treści dla dorosłych');
    expect(restrictedReason('Footshop.pl', 'footshop.pl', ['Móda'])).toBeNull();
    expect(restrictedReason('Kondela', 'kondela.pl')).toBeNull();
  });
});
