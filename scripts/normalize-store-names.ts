/**
 * Unifies store (and brand) names: "Allegro PL" → "Allegro", "FRESHLABELS CZ-PL" → "Freshlabels", …
 * Published stores also get a clean slug (adidas-sk → adidas) with a 301 from the old URL.
 * Stores whose name/slug an editor locked are left alone. Dry run by default.
 *   tsx scripts/normalize-store-names.ts --target production            plan
 *   KSK_PRODUCTION_APPROVED=yes tsx scripts/normalize-store-names.ts --target production --apply
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dedupeNames, displayName } from '../src/lib/core/store-name';
import { normalize, slugify } from '../src/lib/core/text';
import { locked } from '../src/lib/import/engine';
import { openTarget, parseTarget, ROOT } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');

async function main() {
  const db = openTarget(target);
  const now = Math.floor(Date.now() / 1000);
  const stores = await db.all<{ id: number; name: string; slug: string; domain: string | null; status: string; brand_id: number | null; locked_fields: string }>("SELECT id, name, slug, domain, status, brand_id, locked_fields FROM stores WHERE market = 'pl'");
  const clean = stores.map((s) => ({ id: s.id, name: displayName(s.name, s.domain ?? ''), domain: s.domain }));
  const names = dedupeNames(clean);
  const taken = new Set(stores.map((s) => s.slug));
  const stmts: Array<{ sql: string; params: Array<string | number | null> }> = [];
  const report: Array<{ id: number; status: string; from: string; to: string; slugFrom?: string; slugTo?: string }> = [];
  for (const s of stores) {
    const lk = locked(s.locked_fields);
    const to = names.get(s.id)!;
    const row: (typeof report)[number] = { id: s.id, status: s.status, from: s.name, to };
    const sets: string[] = [];
    const params: Array<string | number | null> = [];
    if (!lk.has('name') && to !== s.name) {
      sets.push('name = ?', 'search_norm = ?');
      params.push(to, normalize(to));
    }
    if (s.status === 'published' && !lk.has('slug')) {
      let slug = slugify(to);
      if (slug !== s.slug && taken.has(slug)) slug = `${slug}-${slugify(s.domain ?? 'pl').slice(0, 24)}`;
      if (slug !== s.slug && !taken.has(slug)) {
        taken.delete(s.slug);
        taken.add(slug);
        sets.push('slug = ?');
        params.push(slug);
        row.slugFrom = s.slug;
        row.slugTo = slug;
        stmts.push({ sql: 'INSERT INTO redirects (market, from_path, to_path, status, created_at) VALUES (?, ?, ?, 301, ?) ON CONFLICT (market, from_path) DO UPDATE SET to_path = excluded.to_path', params: ['pl', `/sklep/${s.slug}/`, `/sklep/${slug}/`, now] });
        stmts.push({ sql: "UPDATE redirects SET to_path = ? WHERE market = 'pl' AND to_path = ?", params: [`/sklep/${slug}/`, `/sklep/${s.slug}/`] });
      }
    }
    if (sets.length) {
      stmts.push({ sql: `UPDATE stores SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, params: [...params, now, s.id] });
      report.push(row);
    }
  }
  const brands = await db.all<{ id: number; name: string }>('SELECT id, name FROM brands');
  for (const b of brands) {
    const to = displayName(b.name);
    if (to !== b.name) stmts.push({ sql: 'UPDATE brands SET name = ?, updated_at = ? WHERE id = ?', params: [to, now, b.id] });
  }
  if (apply && stmts.length) {
    for (let i = 0; i < stmts.length; i += 80) await db.batch(stmts.slice(i, i + 80));
    await db.batch([
      { sql: "INSERT INTO audit_log (at, actor, action, entity, entity_id, market, diff_json) VALUES (?, 'normalize-store-names', 'bulk', 'stores', '', 'pl', ?)", params: [now, JSON.stringify({ renamed: report.length, slugs: report.filter((r) => r.slugTo).length })] },
      { sql: "UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", params: [now] },
    ]);
  }
  mkdirSync(join(ROOT, 'tmp'), { recursive: true });
  writeFileSync(join(ROOT, `tmp/names-report-${target}.json`), JSON.stringify(report, null, 2));
  for (const r of report.filter((x) => x.status === 'published').slice(0, 80)) console.log(`${r.from}  →  ${r.to}${r.slugTo ? `   [${r.slugFrom} → ${r.slugTo}]` : ''}`);
  console.log(`${apply ? 'APPLIED' : 'DRY RUN'} ${target}: ${report.length} stores renamed (${report.filter((r) => r.slugTo).length} slugs with 301), ${stores.length} total`);
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
