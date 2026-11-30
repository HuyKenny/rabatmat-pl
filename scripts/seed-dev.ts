/**
 * LOCAL DEVELOPMENT ONLY: fills the local miniflare D1/R2 with data for clicking through the site and for e2e tests.
 * Offers come from the anonymised network fixtures through the real import engine (no network calls). A few
 * editorial decisions are simulated and every simulated row is marked in audit_log with actor 'seed-dev'.
 * Test-only content (flyer, article, product deals) is labelled "TEST". Refuses any target but local.
 *
 *   pnpm db:migrate:local && pnpm db:seed:local
 */
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CATEGORY_MAP } from './data/categories';
import { localD1Path, ROOT, STATE_DIR, wrangler } from './lib/target';
import { SqliteDb } from './lib/sqlite-db';
import { runImport } from '../src/lib/import/engine';
import type { Transport } from '../src/lib/import/http';

if (process.argv.includes('--target') && !process.argv.includes('local')) throw new Error('seed-dev is local only');
const db = new SqliteDb(localD1Path());
const now = Math.floor(Date.now() / 1000);
const fx = (f: string) => readFileSync(join(ROOT, 'tests/fixtures', f), 'utf8');
const ok = (b: string) => new Response(b, { status: 200 });

// Fixture dates are from 2026-10-15; shift "now" so the offers are current whenever the seed runs.
const transport: Transport = async (url) => {
  if (/campaigns\?.*page=1(&|$)/.test(url)) return ok(fx('ehub-campaigns.json'));
  if (/campaigns/.test(url)) return ok('{"campaigns":[]}');
  if (/vouchers\?.*page=1&/.test(url)) return ok(fx('ehub-vouchers.json'));
  if (/vouchers/.test(url)) return ok('{"vouchers":[]}');
  if (/promotion-type=coupon/.test(url)) return ok(fx('cj-coupon.xml'));
  if (/link-search/.test(url)) return ok(fx('cj-empty.xml'));
  if (/affiliateclub/.test(url)) return ok(fx('affiliateport.json'));
  if (/affial/.test(url)) return ok(fx('affial.xml'));
  throw new Error(`seed: unexpected URL ${url}`);
};
const SECRETS = { EHUB_PUBLISHER_ID: 'seed', EHUB_API_KEY: 'seed', CJ_API_KEY: 'seed', CJ_WEBSITE_ID: '1', AFFILIATEPORT_PARTNER_ID: '9999', AFFIAL_AID: 'TESTAID' };
const fixtureNow = Date.UTC(2026, 9, 15, 12) / 1000;

async function audit(action: string, entity: string, id: string | number, diff: unknown) {
  await db.run('INSERT INTO audit_log (at, actor, action, entity, entity_id, market, diff_json) VALUES (?,?,?,?,?,?,?)', [now, 'seed-dev', action, entity, String(id), 'pl', JSON.stringify(diff)]);
}

async function main() {
  for (const m of CATEGORY_MAP) {
    await db.run('INSERT INTO categories (market, slug, name, sort, hidden, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (market, slug) DO NOTHING', ['pl', m.plSlug, m.plName, m.sort, m.hidden ? 1 : 0, 'published', now, now]);
  }
  const run = async () => {
    for (const s of ['ehub-sk', 'cj-sk', 'affiliateport-sk', 'affial-sk']) {
      await db.run('UPDATE import_sources SET lock_owner = NULL, lock_until = NULL WHERE id = ?', [s]);
      const r = await runImport(db, { sourceId: s, trigger: 'test', owner: 'seed', actor: 'seed-dev', transport, secrets: SECRETS, now: () => fixtureNow, sleep: async () => {} });
      console.log(s, r.status, `fetched ${r.fetched}, +${r.inserted}, review ${r.toReview}`);
    }
  };
  await run();
  // Simulated editor decision (dev only): AffiliatePort and Affial campaigns approved, locked against imports.
  const camps = await db.all<{ id: number; name: string }>("SELECT id, name FROM campaigns WHERE network_id IN ('affiliateport', 'affial')");
  for (const c of camps) {
    await db.run(`UPDATE campaigns SET approval_status = 'approved', locked_fields = '["approval_status"]' WHERE id = ?`, [c.id]);
    await audit('campaign.approve', 'campaign', c.id, { approval_status: 'approved', note: 'seed-dev simulation' });
  }
  await run();
  // Offers dated against fixtureNow: move their dates relative to the real now so the local site has current data.
  const shift = now - fixtureNow;
  await db.run('UPDATE offers SET starts_at = starts_at + ?, ends_at = ends_at + ? WHERE ends_at IS NOT NULL OR starts_at IS NOT NULL', [shift, shift]);
  // One offer starting tomorrow, one that ended yesterday (states for e2e).
  const two = await db.all<{ id: number }>("SELECT id FROM offers WHERE publish_status = 'published' ORDER BY id LIMIT 2");
  if (two[0]) await db.run('UPDATE offers SET starts_at = ?, ends_at = ? WHERE id = ?', [now + 86400, now + 20 * 86400, two[0].id]);
  if (two[1]) await db.run('UPDATE offers SET ends_at = ? WHERE id = ?', [now - 86400, two[1].id]);

  // Categories for the fixture stores (dev convenience — on staging/production the editor assigns them).
  const rules: Array<[RegExp, string]> = [
    [/pneu/, 'auto-moto'], [/jeans|wrangler/, 'panska-a-damska-moda'], [/lentiamo/, 'lekaren-a-zdravie'], [/namaximum|superstrava|blendea/, 'zdrava-vyziva-a-superpotraviny'],
    [/oxalis/, 'spodna-bielizen'], [/elegabags/, 'doplnky-hodinky-a-sperky'], [/albatros/, 'knihy-filmy-a-hry'], [/outdoor/, 'outdoor-a-kemping'],
    [/roses/, 'kvety-a-darceky'], [/vimax|proerecta/, 'eroticky-tovar'], [/austria|daka|futbal/, 'cestovanie-a-ubytovanie'], [/british/, 'sluzby'], [/bezdoteku/, 'ostatne'],
  ];
  const stores = await db.all<{ id: number; slug: string; domain: string | null }>('SELECT id, slug, domain FROM stores');
  for (const st of stores) {
    const hay = `${st.slug} ${st.domain ?? ''}`;
    const rule = rules.find(([re]) => re.test(hay));
    if (!rule) continue;
    await db.run('INSERT OR IGNORE INTO store_categories (store_id, category_id) SELECT ?, id FROM categories WHERE slug = ?', [st.id, rule[1]]);
  }

  // TEST flyer with three SVG pages in local R2, a TEST article and TEST product deals.
  const chain = await db.run("INSERT INTO flyer_chains (market, slug, name, website, intro, created_at, updated_at) VALUES ('pl', 'testowa-siec', 'Testowa sieć', 'https://example.com/', 'TEST — len pre lokálny vývoj.', ?, ?) ON CONFLICT (market, slug) DO NOTHING", [now, now]);
  const chainId = chain.lastRowId || (await db.first<{ id: number }>("SELECT id FROM flyer_chains WHERE slug = 'testowa-siec'"))!.id;
  const today = new Date(now * 1000).toISOString().slice(0, 10);
  const plus = new Date((now + 6 * 86400) * 1000).toISOString().slice(0, 10);
  const flyer = await db.run("INSERT INTO flyers (market, chain_id, slug, title, valid_from, valid_to, page_count, status, created_at, updated_at) VALUES ('pl', ?, 'testowa-gazetka', 'TEST gazetka', ?, ?, 3, 'published', ?, ?) ON CONFLICT (market, slug) DO NOTHING", [chainId, today, plus, now, now]);
  if (flyer.lastRowId) {
    const dir = mkdtempSync(join(tmpdir(), 'ksk-seed-'));
    for (let p = 1; p <= 3; p++) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 850" width="600" height="850"><rect width="600" height="850" fill="#FFF8EE" stroke="#1A1A1A" stroke-width="6"/><text x="300" y="400" font-size="48" text-anchor="middle" font-family="sans-serif">TEST gazetka</text><text x="300" y="470" font-size="36" text-anchor="middle" font-family="sans-serif">strona ${p}</text></svg>`;
      const key = `letaky/test/strona-${p}.svg`;
      const f = join(dir, `p${p}.svg`);
      writeFileSync(f, svg);
      wrangler(['r2', 'object', 'put', `rabatmat-pl-media-local/${key}`, '--file', f, '--content-type', 'image/svg+xml', '--local', '--persist-to', STATE_DIR]);
      const m = await db.run("INSERT INTO media (market, r2_key, mime, bytes, width, height, alt, purpose, created_by, created_at) VALUES ('pl', ?, 'image/svg+xml', ?, 600, 850, ?, 'flyer', 'seed-dev', ?) ON CONFLICT (r2_key) DO NOTHING", [key, svg.length, `TEST gazetka strona ${p}`, now]);
      await db.run('INSERT OR IGNORE INTO flyer_pages (flyer_id, page_no, media_id) VALUES (?,?,?)', [flyer.lastRowId, p, m.lastRowId]);
    }
    await db.run("INSERT INTO product_deals (market, product_slug, product_name, chain_id, flyer_id, price_minor, old_price_minor, unit, valid_from, valid_to, note, status, created_at, updated_at) VALUES ('pl', 'maslo', 'Maslo (TEST)', ?, ?, 189, 249, '250 g', ?, ?, 'TEST', 'published', ?, ?)", [chainId, flyer.lastRowId, today, plus, now, now]);
  }
  await db.run("INSERT INTO article_categories (market, slug, name) VALUES ('pl', 'porady', 'Porady zakupowe') ON CONFLICT DO NOTHING");
  await db.run(
    "INSERT INTO articles (market, slug, title, excerpt, body_html, category_id, author, status, published_at, created_at, updated_at) SELECT 'pl', 'test-artykul-jak-uzyc-kodu', 'TEST: Jak użyć kodu rabatowego', 'Testowy artykuł do lokalnego rozwoju.', '<p>TEST treść artykułu.</p><h2>Kroki</h2><ol><li>Wybierz kupon.</li><li>Skopiuj kod.</li></ol>', id, 'Redakcja', 'published', ?, ?, ? FROM article_categories WHERE slug = 'porady' ON CONFLICT (market, slug) DO NOTHING",
    [now - 3600, now, now],
  );
  await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
  const c = await db.first<{ p: number; r: number; s: number }>("SELECT SUM(publish_status = 'published') p, SUM(publish_status = 'review') r, (SELECT COUNT(*) FROM stores WHERE status = 'published') s FROM offers");
  console.log(`seed done: ${c?.p} published offers, ${c?.r} in review, ${c?.s} published stores`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
