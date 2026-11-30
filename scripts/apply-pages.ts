/** Writes reviewed page HTML (scripts/data/pages-pl/<slug>.html) to D1 `pages`. Originals are kept in pages-pl/orig.
 *   tsx scripts/apply-pages.ts --target production [--apply] [--restore]   (dry run by default) */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sanitizeHtml } from '../src/lib/core/sanitize';
import { openTarget, parseTarget, ROOT } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
const restore = argv.includes('--restore');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
const DIR = join(ROOT, 'scripts/data/pages-pl');
const PAGES: { slug: string; title: string; kind: 'info' | 'legal'; seo_title?: string; seo_description?: string }[] = [
  { slug: 'kontakt', title: 'Kontakt', kind: 'info' },
  { slug: 'regulamin', title: 'Regulamin', kind: 'legal' },
  { slug: 'polityka-prywatnosci', title: 'Polityka prywatności', kind: 'legal' },
  { slug: 'jak-dzialamy', title: 'Jak działamy', kind: 'info', seo_title: 'Jak działamy – skąd bierzemy kody rabatowe | Rabatmat.pl', seo_description: 'Skąd pochodzą kody rabatowe i promocje na Rabatmat.pl, jak sprawdzamy oferty i na czym zarabia serwis.' },
];
const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
for (const p of PAGES) {
  const file = join(DIR, restore ? 'orig' : '', `${p.slug}.html`);
  if (!existsSync(file)) { console.log(`skip ${p.slug}: no ${restore ? 'orig' : 'file'}`); continue; }
  const html = sanitizeHtml(readFileSync(file, 'utf8'));
  const row = await db.first<{ id: number }>("SELECT id FROM pages WHERE market = 'pl' AND slug = ?", [p.slug]);
  console.log(`${apply ? '→' : '·'} ${p.slug} (${row ? 'update' : 'insert'}, ${html.length} chars)`);
  if (!apply) continue;
  if (row) await db.run('UPDATE pages SET body_html = ?, updated_at = ? WHERE id = ?', [html, now, row.id]);
  else await db.run("INSERT INTO pages (market, slug, title, body_html, seo_title, seo_description, kind, noindex, status, created_at, updated_at) VALUES ('pl', ?, ?, ?, ?, ?, ?, 0, 'published', ?, ?)", [p.slug, p.title, html, p.seo_title ?? null, p.seo_description ?? null, p.kind, now, now]);
}
if (apply) await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
console.log(apply ? 'APPLIED' : 'DRY RUN');
