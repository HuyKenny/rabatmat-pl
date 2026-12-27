/** Publishes Magazyn articles from scripts/data/articles-pl/*.json with Pexels covers (tmp/covers/<slug>-<n>.webp, see article-cover.py).
 *   tsx scripts/apply-articles.ts --target production --picks '{"slug":2,…}' [--apply]   (dry run by default); pick -1 = update the text only */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sanitizeHtml } from '../src/lib/core/sanitize';
import { openTarget, parseTarget, ROOT } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
const picks: Record<string, number> = JSON.parse(argv[argv.indexOf('--picks') + 1] ?? '{}');
const BUCKET = process.env.R2_BUCKET ?? 'rabatmat-pl-media';
const CATS: Record<string, string> = { poradniki: 'Poradniki', okazje: 'Okazje' };
type Art = { slug: string; title: string; excerpt: string; seo_title: string; seo_description: string; body_html: string; category: string; cover_query: string; cover_alt: string };
const dir = join(ROOT, 'scripts/data/articles-pl');
const arts: Art[] = readdirSync(dir).filter((f) => f.endsWith('.json')).sort().flatMap((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as Art[]);
const meta = JSON.parse(readFileSync(join(ROOT, 'tmp/covers/meta.json'), 'utf8')) as Record<string, { photographer: string; w: number; h: number }>;

async function putRemote(key: string, bytes: Uint8Array): Promise<void> {
  const acc = process.env.CLOUDFLARE_ACCOUNT_ID!;
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acc}/r2/buckets/${BUCKET}/objects/${key}`, {
    method: 'PUT',
    headers: { ...(process.env.CLOUDFLARE_R2_TOKEN ? { authorization: `Bearer ${process.env.CLOUDFLARE_R2_TOKEN}` } : { 'X-Auth-Email': process.env.CLOUDFLARE_EMAIL!, 'X-Auth-Key': process.env.CLOUDFLARE_API_KEY! }), 'content-type': 'image/webp', 'cache-control': 'public, max-age=31536000, immutable' },
    body: bytes as unknown as BodyInit,
  });
  if (!res.ok) throw new Error(`R2 PUT ${key}: HTTP ${res.status}`);
}

const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
for (const [slug, name] of Object.entries(CATS)) if (apply) await db.run("INSERT INTO article_categories (market, slug, name) VALUES ('pl', ?, ?) ON CONFLICT (market, slug) DO NOTHING", [slug, name]);
let i = 0;
for (const a of arts) {
  const n = picks[a.slug];
  if (n === undefined) { console.log(`skip ${a.slug}: no cover pick`); continue; }
  if (n < 0) {   // text-only update of a live article, cover stays
    console.log(`${apply ? '→' : '·'} ${a.slug} text only`);
    if (apply) await db.run("UPDATE articles SET title=?, excerpt=?, body_html=?, seo_title=?, seo_description=?, updated_at=? WHERE market='pl' AND slug=?", [a.title, a.excerpt, sanitizeHtml(a.body_html), a.seo_title, a.seo_description, now, a.slug]);
    continue;
  }
  const m = meta[`${a.slug}-${n}`]!;
  const bytes = readFileSync(join(ROOT, `tmp/covers/${a.slug}-${n}.webp`));
  const sha = createHash('sha256').update(bytes).digest('hex');
  const key = `articles/${sha.slice(0, 12)}-${a.slug}.webp`;
  console.log(`${apply ? '→' : '·'} ${a.slug} cover ${key} (${m.photographer})`);
  if (!apply) continue;
  await putRemote(key, bytes);
  await db.run("INSERT INTO media (market, r2_key, mime, bytes, width, height, alt, sha256, purpose, created_by, created_at) VALUES ('pl', ?, 'image/webp', ?, ?, ?, ?, ?, 'article', 'apply-articles', ?) ON CONFLICT (r2_key) DO NOTHING", [key, bytes.length, m.w, m.h, `${a.cover_alt} (fot. ${m.photographer}, Pexels)`, sha, now]);
  const media = await db.first<{ id: number }>('SELECT id FROM media WHERE r2_key = ?', [key]);
  const cat = await db.first<{ id: number }>("SELECT id FROM article_categories WHERE market = 'pl' AND slug = ?", [a.category]);
  const body = sanitizeHtml(a.body_html);
  const pub = now - 3600 * (Object.keys(picks).length - i++);   // new articles only: spaced one hour apart
  const row = await db.first<{ id: number }>("SELECT id FROM articles WHERE market = 'pl' AND slug = ?", [a.slug]);
  if (row) await db.run("UPDATE articles SET title=?, excerpt=?, body_html=?, cover_media_id=?, category_id=?, author='Redakcja Rabatmat.pl', seo_title=?, seo_description=?, status='published', updated_at=? WHERE id=?", [a.title, a.excerpt, body, media!.id, cat?.id ?? null, a.seo_title, a.seo_description, now, row.id]);
  else await db.run("INSERT INTO articles (market, slug, title, excerpt, body_html, cover_media_id, category_id, author, seo_title, seo_description, status, published_at, created_at, updated_at) VALUES ('pl', ?, ?, ?, ?, ?, ?, 'Redakcja Rabatmat.pl', ?, ?, 'published', ?, ?, ?)", [a.slug, a.title, a.excerpt, body, media!.id, cat?.id ?? null, a.seo_title, a.seo_description, pub, now, now]);
}
if (apply) await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
console.log(apply ? 'APPLIED' : 'DRY RUN');
