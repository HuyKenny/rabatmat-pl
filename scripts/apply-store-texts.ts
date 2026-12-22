/** Writes validated editorial store texts to the DB (intro, description_html, faq_json, seo_*), locks those fields against imports.
 *   tsx scripts/apply-store-texts.ts --target staging|production [--apply] [file.json …]   (dry run by default) */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isBlockedBrand } from '../src/lib/core/blocked-brands';
import { sanitizeHtml } from '../src/lib/core/sanitize';
import { locked } from '../src/lib/import/engine';
import type { StoreText } from './validate-store-texts';
import { openTarget, parseTarget, ROOT } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
const DIR = join(ROOT, 'scripts/data/store-texts-pl');
const given = argv.filter((a) => a.endsWith('.json'));
const files = given.length ? given : readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => join(DIR, f));
const texts: StoreText[] = files.flatMap((f) => JSON.parse(readFileSync(f, 'utf8')) as StoreText[]);
const FIELDS = ['description_html', 'faq_json', 'intro', 'seo_description', 'seo_title'];

const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
let n = 0;
for (const t of texts) {
  if (isBlockedBrand(t.slug)) { console.log(`skip ${t.slug}: brand opted out (blocked-brands.ts)`); continue; }
  const row = await db.first<{ id: number; locked_fields: string; intro: string | null }>("SELECT id, locked_fields, intro FROM stores WHERE market = 'pl' AND slug = ?", [t.slug]);
  if (!row) {
    console.log(`skip ${t.slug}: not found`);
    continue;
  }
  const lk = new Set([...locked(row.locked_fields), ...FIELDS]);
  console.log(`${apply ? '→' : '·'} ${t.slug}`);
  if (!apply) continue;
  await db.batch([
    { sql: 'UPDATE stores SET intro = ?, description_html = ?, faq_json = ?, seo_title = ?, seo_description = ?, locked_fields = ?, updated_at = ? WHERE id = ?', params: [t.intro, sanitizeHtml(t.description_html), JSON.stringify(t.faq), t.seo_title, t.seo_description, JSON.stringify([...lk].sort()), now, row.id] },
    { sql: "INSERT INTO audit_log (at, actor, action, entity, entity_id, market, diff_json) VALUES (?, 'apply-store-texts', 'edit', 'stores', ?, 'pl', ?)", params: [now, String(row.id), JSON.stringify({ fields: FIELDS })] },
  ]);
  n++;
}
if (apply && n) await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
console.log(`${apply ? 'APPLIED' : 'DRY RUN'} ${target}: ${apply ? n : texts.length} stores`);
