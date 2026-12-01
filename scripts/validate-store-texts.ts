/**
 * Checks editorial store texts (scripts/data/store-texts-pl/*.json) before they are written to the DB.
 * Rules: lengths, Polish (no Czech/Slovak-only letters/words), allowed HTML only, no invented claims (every zł / % figure must occur in the
 * shop's source text tmp/store-facts/<slug>.json), no "100 % overené"-style promises, no coupon codes, and cross-store 5-gram repetition.
 *   tsx scripts/validate-store-texts.ts [file.json …]   (default: all files)  — exit 1 on any error
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib/target';

export type StoreText = { slug: string; intro: string; seo_title: string; seo_description: string; description_html: string; faq: Array<{ q: string; a: string }> };
const DIR = join(ROOT, 'scripts/data/store-texts-pl');
const files = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => join(DIR, f));
const texts: StoreText[] = files.flatMap((f) => JSON.parse(readFileSync(f, 'utf8')) as StoreText[]);
const words = (s: string) => s.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean);
const plain = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ');
const CZ_LETTERS = /[řěůŘĚŮďťňľĺŕäôĎŤŇĽĹŔÄÔ]/;
const CZ_WORDS = /\b(není|jsou|nebo|které|který|když|zdarma|zadarmo|slevový|sleva|slevy|zľava|zľavy|nákup|objednávk|doručení|doručenie|vrácení|obchodě|obchod|kupón(?:ů|y)?|pouze|len|viac|více|však|jejich|môžete|můžete|zboží|tovar|kč)\b/i;
const errors: string[] = [];
const err = (slug: string, m: string) => errors.push(`${slug}: ${m}`);
const seen = new Set<string>();

for (const t of texts) {
  const s = t.slug;
  if (seen.has(s)) err(s, 'duplicate slug in files');
  seen.add(s);
  const all = [t.intro, t.seo_title, t.seo_description, t.description_html, ...t.faq.flatMap((f) => [f.q, f.a])].join(' ');
  const w = words(t.description_html).length;
  if (words(t.intro).length < 30 || words(t.intro).length > 75) err(s, `intro ${words(t.intro).length} words (30–75)`);
  if (w < 800 || w > 1400) err(s, `description_html ${w} words (800–1400)`);
  if ((t.description_html.match(/<h2\b/gi) ?? []).length < 5) err(s, 'fewer than 5 h2 sections');
  if ((t.description_html.match(/<a\b[^>]*href=["']\//gi) ?? []).length < 3) err(s, 'fewer than 3 internal links');
  if (t.seo_title.length < 25 || t.seo_title.length > 62) err(s, `seo_title ${t.seo_title.length} chars (25–62)`);
  if (t.seo_description.length < 100 || t.seo_description.length > 158) err(s, `seo_description ${t.seo_description.length} chars (100–158)`);
  if (t.faq.length < 6 || t.faq.length > 8) err(s, `faq ${t.faq.length} items (6–8)`);
  if (CZ_LETTERS.test(all)) err(s, `Czech letters: ${all.match(CZ_LETTERS)![0]}`);
  const cw = CZ_WORDS.exec(plain(all));
  if (cw) err(s, `Czech word "${cw[0]}"`);
  if (/<(?!\/?(p|h2|h3|ul|ol|li|strong|em|a|br)\b)[a-z]/i.test(t.description_html)) err(s, 'disallowed HTML tag');
  for (const a of t.description_html.matchAll(/<a\b[^>]*href=["']([^"']+)["']/gi)) if (!/^\/|^https:\/\/rabatmat\.pl\//.test(a[1]!)) err(s, `external link ${a[1]}`);
  if (/\b(100\s?%\s*(sprawdzon|działając|gwarant)|gwarantujemy|najtańsz|najlepszy sklep|nr\s?1)/i.test(plain(all))) err(s, 'promise / superlative claim');
  if (/\b(kod|kupon)\s*[:=]?\s*[A-Z0-9]{5,}\b/.test(plain(all))) err(s, 'looks like a coupon code');
  if (/<h1/i.test(t.description_html)) err(s, 'h1 not allowed');
  // every figure must come from the shop's own pages
  const LEGAL = /\b(14\s?dni|2\s?lata|24\s?miesi\w+)\b/gi; // statutory: withdrawal period, rękojmia
  const fp = join(ROOT, 'tmp/store-facts', `${s}.json`);
  if (!existsSync(fp)) {
    // no facts file (shop blocks bots / unreadable): general knowledge only — no zł / % / time figures at all
    const m = /(\d+(?:[.,]\d+)?)\s?(zł|pln\b|%|dni|dzień|godzin\w*|miesi\w*|rok\w*|lat\w*)/i.exec(plain(all).replace(LEGAL, ' '));
    if (m) err(s, `no tmp/store-facts file, so no figures allowed (found "${m[0]}")`);
  } else {
    const src = readFileSync(fp, 'utf8').replace(/\s+/g, ' ');
    const norm = (x: string) => x.replace(/\s|&nbsp;/g, '').replace(/,/g, '.').toLowerCase();
    const srcN = norm(src);
    for (const m of plain(all).replace(LEGAL, ' ').matchAll(/(\d+(?:[.,]\d+)?)\s?(zł|pln\b|%|dni|dzień|godzin\w*|miesi\w*|rok\w*|lat\w*)/gi)) {
      const fig = norm(m[0]);
      const alt = fig.replace('pln', 'zł');
      if (!srcN.includes(fig) && !srcN.includes(alt) && !srcN.includes(norm(m[1]!) + (m[2]!.startsWith('d') ? 'd' : m[2]![0]!.toLowerCase()))) err(s, `figure "${m[0]}" not found in source`);
    }
  }
}
// cross-store repetition of 5-word runs (text only)
const grams = new Map<string, Set<string>>();
const grm = (t: StoreText) => {
  const wd = words(plain(`${t.intro} ${t.description_html} ${t.faq.map((f) => f.a).join(' ')}`)).map((x) => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean);
  const set = new Set<string>();
  for (let i = 0; i + 5 <= wd.length; i++) set.add(wd.slice(i, i + 5).join(' '));
  return set;
};
for (const t of texts) for (const g of grm(t)) grams.set(g, (grams.get(g) ?? new Set()).add(t.slug));
let rep = 0;
let tot = 0;
for (const t of texts) {
  const g = grm(t);
  const dup = [...g].filter((x) => grams.get(x)!.size >= 3).length;
  rep += dup;
  tot += g.size;
  if (g.size && dup / g.size > 0.12) err(t.slug, `${Math.round((dup / g.size) * 100)} % of 5-grams shared with ≥ 2 other stores (max 12 %)`);
}
console.log(`${texts.length} texts, 5-gram sharing ${tot ? ((rep / tot) * 100).toFixed(1) : 0} %`);
if (errors.length) {
  console.log(errors.join('\n'));
  process.exit(1);
}
console.log('OK');
