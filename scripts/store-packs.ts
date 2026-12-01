/**
 * Input packs for the long store texts: per published PL store one JSON in tmp/store-packs/<slug>.json with
 *   store (name, domain, categories), related stores (same category, for internal links), the existing editorial text (if any),
 *   live offers with their evidence, and the path of the crawled shop facts.
 * It also merges the live offers (title + description + evidence quote) into tmp/store-facts/<slug>.json (`offers`, `verified_offers`)
 * so validate-store-texts.ts accepts figures that come from those verified offers.
 *   tsx scripts/store-packs.ts --target production
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openTarget, parseTarget, ROOT } from './lib/target';

const target = parseTarget(process.argv.slice(2));
const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const OUT = join(ROOT, 'tmp/store-packs');
const FACTS = join(ROOT, 'tmp/store-facts');
mkdirSync(OUT, { recursive: true });
mkdirSync(FACTS, { recursive: true });
const stores = await db.all<{ id: number; slug: string; name: string; domain: string | null; homepage_url: string | null; intro: string | null; description_html: string | null; faq_json: string | null; fs: number | null }>(
  "SELECT id, slug, name, domain, homepage_url, intro, description_html, faq_json, free_shipping_from_minor AS fs FROM stores WHERE market = 'pl' AND status = 'published' ORDER BY slug");
const cats = await db.all<{ store_id: number; slug: string; name: string }>("SELECT sc.store_id, c.slug, c.name FROM store_categories sc JOIN categories c ON c.id = sc.category_id WHERE c.market = 'pl'");
const catOf = new Map<number, Array<{ slug: string; name: string }>>();
for (const c of cats) catOf.set(c.store_id, [...(catOf.get(c.store_id) ?? []), { slug: c.slug, name: c.name }]);
const offers = await db.all<{ store_id: number; type: string; title: string; description: string | null; code: string | null; ends_at: number | null; verify_note: string | null }>(
  "SELECT store_id, type, title, description, code, ends_at, verify_note FROM offers WHERE market = 'pl' AND publish_status = 'published' AND (ends_at IS NULL OR ends_at > ?) ORDER BY id", [now]);
const offOf = new Map<number, typeof offers>();
for (const o of offers) offOf.set(o.store_id, [...(offOf.get(o.store_id) ?? []), o]);
let n = 0;
for (const s of stores) {
  const mine = catOf.get(s.id) ?? [];
  const related = stores.filter((x) => x.id !== s.id && (catOf.get(x.id) ?? []).some((c) => mine.some((m) => m.slug === c.slug))).slice(0, 40)
    .map((x) => ({ slug: x.slug, name: x.name })).sort((a, b) => ((a.slug + s.slug).length * 7) % 5 - ((b.slug + s.slug).length * 7) % 5).slice(0, 8);
  const live = (offOf.get(s.id) ?? []).slice(0, 12).map((o) => ({ type: o.type, title: o.title, description: o.description, code: o.code, ends: o.ends_at ? new Date(o.ends_at * 1000).toISOString().slice(0, 10) : null, source: o.verify_note }));
  const fp = join(FACTS, `${s.slug}.json`);
  const facts = existsSync(fp) ? (JSON.parse(readFileSync(fp, 'utf8')) as Record<string, unknown>) : { slug: s.slug, name: s.name, domain: s.domain, homepage: s.homepage_url, pages: [], note: 'no crawl (blocked)' };
  facts.offers = live.map((o) => o.title);
  facts.verified_offers = live;
  if (s.fs) facts.free_shipping_from = `${Math.round(s.fs / 100)} zł`;
  writeFileSync(fp, JSON.stringify(facts));
  const crawled = ((facts.pages as Array<{ text?: string }>) ?? []).reduce((a, p) => a + (p.text?.length ?? 0), 0);
  writeFileSync(join(OUT, `${s.slug}.json`), JSON.stringify({
    slug: s.slug, name: s.name, domain: s.domain, homepage: s.homepage_url, categories: mine, related_stores: related,
    free_shipping_from: s.fs ? `${Math.round(s.fs / 100)} zł` : null, live_offers: live, crawled_chars: crawled, facts_file: `tmp/store-facts/${s.slug}.json`,
    existing: s.description_html ? { intro: s.intro, description_html: s.description_html, faq: s.faq_json ? JSON.parse(s.faq_json) : [] } : null,
  }, null, 1));
  n++;
}
console.log(`${n} packs → ${OUT}`);
