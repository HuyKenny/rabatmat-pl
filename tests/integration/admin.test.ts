/** Admin save rules (scenarios 3, 4, 16 at DB level), review decisions, backup/restore (17), sitemap (13). */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { migratedDb, type SqliteDb } from '../../scripts/lib/sqlite-db';
import { ENTITIES } from '../../src/lib/admin/entities';
import { decideOffer, saveEntity } from '../../src/lib/admin/save';
import { exportAll, restoreAll } from '../../src/lib/admin/backup';
import { runImport } from '../../src/lib/import/engine';
import { Repo } from '../../src/lib/server/repo';
import { contentEntries, pageEntries, storeEntries } from '../../src/lib/server/sitemap';

const NOW = Date.UTC(2026, 9, 15, 12) / 1000;
const ctx = { actor: 'test@rabatmat.pl', market: 'pl', now: NOW };
const fx = (f: string) => readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8');
const ok = (b: string) => new Response(b, { status: 200 });

async function seeded(): Promise<SqliteDb> {
  const db = migratedDb();
  await runImport(db, {
    sourceId: 'cj-sk', trigger: 'test', owner: 't', now: () => NOW, sleep: async () => {}, secrets: { CJ_API_KEY: 'k', CJ_WEBSITE_ID: '1' },
    transport: async (u) => (/promotion-type=coupon/.test(u) ? ok(fx('cj-coupon.xml')) : ok(fx('cj-empty.xml'))),
  });
  await runImport(db, {
    sourceId: 'affiliateport-sk', trigger: 'test', owner: 't', now: () => NOW, sleep: async () => {}, secrets: { AFFILIATEPORT_PARTNER_ID: '9' },
    transport: async () => ok(fx('affiliateport.json')),
  });
  return db;
}

const offerForm = (row: Record<string, unknown>, patch: Record<string, string>) => {
  const f: Record<string, string> = {};
  for (const fld of ENTITIES.ponuky!.fields) {
    if (fld.readonly) continue;
    const v = row[fld.name];
    f[fld.name] = v === null || v === undefined ? '' : fld.type === 'datetime' ? '' : fld.type === 'percent' ? String(Number(v) / 100) : fld.type === 'money' ? String(Number(v) / 100) : String(v);
  }
  return { ...f, ...patch };
};

let db: SqliteDb;
beforeEach(async () => {
  db = await seeded();
});

describe('admin save', () => {
  it('locks edited importable fields; the next import keeps them (scenario 3)', async () => {
    const row = (await db.first<Record<string, unknown>>("SELECT * FROM offers WHERE network_id = 'cj' AND publish_status = 'published' LIMIT 1"))!;
    const r = await saveEntity(db, ENTITIES.ponuky!, row.id as number, offerForm(row, { title: 'Zľava 6 % pri nákupe nad 60 zł' }), ctx);
    expect(r.ok).toBe(true);
    const after = (await db.first<{ title: string; locked_fields: string }>('SELECT title, locked_fields FROM offers WHERE id = ?', [row.id as number]))!;
    expect(JSON.parse(after.locked_fields)).toContain('title');
    await runImport(db, { sourceId: 'cj-sk', trigger: 'test', owner: 't2', now: () => NOW + 3600, sleep: async () => {}, secrets: { CJ_API_KEY: 'k', CJ_WEBSITE_ID: '1' }, transport: async (u) => (/promotion-type=coupon/.test(u) ? ok(fx('cj-coupon.xml')) : ok(fx('cj-empty.xml'))) });
    expect((await db.first<{ title: string }>('SELECT title FROM offers WHERE id = ?', [row.id as number]))!.title).toBe('Zľava 6 % pri nákupe nad 60 zł');
  });

  it('refuses to publish an offer not confirmed for Slovakia (scenario 4)', async () => {
    const row = (await db.first<Record<string, unknown>>("SELECT * FROM offers WHERE market_status = 'unclear' LIMIT 1"))!;
    const r = await saveEntity(db, ENTITIES.ponuky!, row.id as number, offerForm(row, { publish_status: 'published' }), ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.market_status).toBeTruthy();
  });

  it('validates input server-side (unsafe URL, bad JSON, slug clash)', async () => {
    const row = (await db.first<Record<string, unknown>>('SELECT * FROM offers LIMIT 1'))!;
    const r = await saveEntity(db, ENTITIES.ponuky!, row.id as number, offerForm(row, { affiliate_url: 'javascript:alert(1)' }), ctx);
    expect(r.ok).toBe(false);
    const stores = await db.all<{ id: number; slug: string; name: string }>('SELECT id, slug, name FROM stores LIMIT 2');
    const clash = await saveEntity(db, ENTITIES.obchody!, stores[0]!.id, { name: stores[0]!.name, slug: stores[1]!.slug, status: 'published', kind: 'eshop', bucket: 'eshop' }, ctx);
    expect(clash.ok).toBe(false);
    const json = await saveEntity(db, ENTITIES.obchody!, stores[0]!.id, { name: stores[0]!.name, slug: stores[0]!.slug, status: 'published', kind: 'eshop', bucket: 'eshop', faq_json: '{oops' }, ctx);
    expect(json.ok).toBe(false);
  });

  it('slug change creates a 301 redirect, an audit entry and bumps the cache version (scenario 16)', async () => {
    const st = (await db.first<{ id: number; slug: string; name: string }>("SELECT id, slug, name FROM stores WHERE status = 'published' LIMIT 1"))!;
    const v0 = (await db.first<{ value: string }>("SELECT value FROM settings WHERE key = 'data_version'"))!.value;
    const r = await saveEntity(db, ENTITIES.obchody!, st.id, { name: st.name, slug: `${st.slug}-novy`, status: 'published', kind: 'eshop', bucket: 'eshop', description_html: '<p onclick="x()">Text<script>alert(1)</script></p>' }, ctx);
    expect(r.ok).toBe(true);
    expect(await db.first('SELECT to_path, status FROM redirects WHERE from_path = ?', [`/sklep/${st.slug}/`])).toEqual({ to_path: `/sklep/${st.slug}-novy/`, status: 301 });
    expect((await db.first<{ description_html: string }>('SELECT description_html FROM stores WHERE id = ?', [st.id]))!.description_html).toBe('<p>Text</p>');
    expect(Number((await db.first<{ value: string }>("SELECT value FROM settings WHERE key = 'data_version'"))!.value)).toBeGreaterThan(Number(v0));
    expect(await db.first("SELECT action FROM audit_log WHERE entity = 'stores' AND entity_id = ?", [String(st.id)])).toEqual({ action: 'update' });
    // the public read model sees the change immediately
    const repo = new Repo(db, 'pl', NOW);
    expect(await repo.storeBySlug(`${st.slug}-novy`)).not.toBeNull();
  });

  it('manual offer with test data stays a draft until published explicitly', async () => {
    const st = (await db.first<{ id: number }>("SELECT id FROM stores WHERE status = 'published' LIMIT 1"))!;
    const r = await saveEntity(db, ENTITIES.ponuky!, null, { store_id: String(st.id), title: 'Ručný kupón', type: 'code', code: 'RUCNE10', discount_kind: 'percent', discount_value: '10', currency: 'PLN', link_status: 'non_affiliate_intentional', target_url: 'https://www.example.pl/', market_status: 'confirmed', publish_status: 'draft', verify_status: 'unverified' }, ctx);
    expect(r.ok).toBe(true);
    const row = (await db.first<{ source: string; publish_status: string; discount_value: number; dedup_key: string }>('SELECT source, publish_status, discount_value, dedup_key FROM offers WHERE id = ?', [r.ok ? r.id : 0]))!;
    expect(row).toMatchObject({ source: 'manual', publish_status: 'draft', discount_value: 1000 });
    expect(row.dedup_key).toMatch(/^manual:/);
  });

  it('review queue: publishing needs PL confirmation, approval rules and a link', async () => {
    const unclear = (await db.first<{ id: number }>("SELECT id FROM offers WHERE market_status = 'unclear' AND link_status = 'affiliate' LIMIT 1"))!;
    expect((await decideOffer(db, unclear.id, 'publish', false, ctx)).ok).toBe(false);
    const r = await decideOffer(db, unclear.id, 'publish', true, ctx);
    expect(r.ok).toBe(true);
    const row = (await db.first<{ publish_status: string; locked_fields: string }>('SELECT publish_status, locked_fields FROM offers WHERE id = ?', [unclear.id]))!;
    expect(row.publish_status).toBe('published');
    expect(JSON.parse(row.locked_fields)).toEqual(expect.arrayContaining(['publish_status', 'market_status']));
    expect((await decideOffer(db, unclear.id, 'hide', false, ctx)).ok).toBe(true);
  });
});

describe('backup and restore (scenario 17)', () => {
  it('restores an export into an empty database identically', async () => {
    await db.run("INSERT INTO media (market, r2_key, mime, bytes, width, height, purpose, created_at) VALUES ('pl', 'logos/abc-test.png', 'image/png', 10, 1, 1, 'logo', 1)");
    const backup = await exportAll(db);
    const fresh = migratedDb();
    const counts = await restoreAll(fresh, JSON.parse(JSON.stringify(backup)));
    for (const [t, n] of Object.entries(counts)) {
      expect((await fresh.first<{ n: number }>(`SELECT COUNT(*) n FROM ${t}`))!.n, t).toBe(n);
    }
    const a = await db.all('SELECT id, title, code, publish_status, locked_fields FROM offers ORDER BY id');
    const b = await fresh.all('SELECT id, title, code, publish_status, locked_fields FROM offers ORDER BY id');
    expect(b).toEqual(a);
    expect(counts.offers).toBeGreaterThan(0);
    expect(await fresh.first('SELECT r2_key FROM media')).toEqual({ r2_key: 'logos/abc-test.png' });
    await expect(restoreAll(fresh, { format: 'x' } as never)).rejects.toThrow();
  });
});

describe('sitemap (scenario 13)', () => {
  it('lists only published, existing pages', async () => {
    const s = { db, repo: new Repo(db, 'pl', NOW), now: NOW, market: 'pl', env: {}, siteUrl: 'https://rabatmat.pl' } as never;
    await db.run("UPDATE stores SET status = 'draft' WHERE id = (SELECT id FROM stores ORDER BY id LIMIT 1)");
    const draft = (await db.first<{ slug: string }>("SELECT slug FROM stores WHERE status = 'draft' LIMIT 1"))!.slug;
    const review = await db.all<{ slug: string }>("SELECT slug FROM stores WHERE status != 'published'");
    const stores = await storeEntries(s);
    const locs = stores.map((e) => e.loc);
    expect(locs).not.toContain(`https://rabatmat.pl/sklep/${draft}/`);
    for (const r of review) expect(locs).not.toContain(`https://rabatmat.pl/sklep/${r.slug}/`);
    expect(locs.length).toBe((await db.first<{ n: number }>("SELECT COUNT(*) n FROM stores WHERE status = 'published' AND kind != 'casino'"))!.n);
    for (const e of stores) expect(e.lastmod).toBeGreaterThan(0);
    await db.run("INSERT INTO articles (market, slug, title, body_html, status, created_at, updated_at) VALUES ('pl', 'koncept', 'Koncept', '<p>x</p>', 'draft', 1, 1)");
    const content = (await contentEntries(s)).map((e) => e.loc);
    expect(content).not.toContain('https://rabatmat.pl/koncept/');
    const pages = (await pageEntries(s)).map((e) => e.loc);
    expect(pages).toContain('https://rabatmat.pl/');
    expect(pages.some((p) => p.includes('/szukaj/'))).toBe(false);
  });
});
