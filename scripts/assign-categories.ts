/**
 * Suggests store categories from network data (CJ program category in offers.raw_json, store/campaign names) for
 * stores that have NO category yet. Editors can change them in the admin; existing assignments are never touched.
 *
 *   tsx scripts/assign-categories.ts --target staging            dry run (prints the plan)
 *   tsx scripts/assign-categories.ts --target staging --apply
 */
import { openTarget, parseTarget } from './lib/target';
import { normalize } from '../src/lib/core/text';

const target = parseTarget(process.argv.slice(2));
const apply = process.argv.includes('--apply');
// keyword (normalised, no diacritics) → PL category slug; first match wins
const RULES: Array<[RegExp, string]> = [
  [/apteka|pharm|drug|zdrowi|witamin|vitamin|supplement|suplement/, 'apteka-i-zdrowie'],
  [/obuwi|buty|shoe|footwear|tenisk|sneaker/, 'obuwie'],
  [/kwiat|flower|roses|prezent|gift/, 'kwiaty-i-prezenty'],
  [/kosmet|cosmetic|beauty|perfum|\bskin\b|wlos|hair|uroda/, 'zdrowie-i-uroda'],
  [/zywnosc|nutri|bialko|protein|fitness|superfood|organic|bio\b/, 'zdrowa-zywnosc-i-suplementy'],
  [/jeans|apparel|clothing|fashion|moda|odziez|ubrani|wrangler/, 'moda-damska-i-meska'],
  [/bielizn|lingerie|dessous/, 'bielizna'],
  [/zegar|bizuter|jewel|watch|bags|torebk|accessor|dodatk/, 'dodatki-zegarki-i-bizuteria'],
  [/opony|tire|tyre|auto|moto|car\b|motoryz/, 'motoryzacja'],
  [/travel|vacation|podroz|wczasy|hotel|nocleg|tour|flight|loty|bilety lot/, 'podroze-i-noclegi'],
  [/ksiazk|book|film|gry|game/, 'ksiazki-filmy-i-gry'],
  [/elektro|electronic|komputer|computer|phone|telefon|smartfon|agd|tech/, 'elektronika-i-agd'],
  [/home|garden|dom\b|ogrod|furniture|mebl|wnetrz|kuchn|kitchen/, 'dom-i-ogrod'],
  [/kawa|coffee|gourmet|herbat|tea\b|wino|wine|delikates/, 'wina-kawa-i-delikatesy'],
  [/spozyw|food|grocery|jedzeni/, 'jedzenie-i-napoje'],
  [/opakowan|packag|office|biuro|papier/, 'biuro-i-papiernicze'],
  [/sport|outdoor|bike|rower|run|turyst/, 'sport-i-turystyka'],
  [/dzieci|kid|child|zabawk|toy|baby/, 'dziecko'],
  [/zwierz|pet\b|pets/, 'zwierzeta'],
  [/erot|sex|vimax|erecta/, 'towary-erotyczne'],
  [/course|kurs|language|jezyk|council|uslug|service|bank|pozyczk|kredyt/, 'finanse-i-uslugi'],
];

async function main() {
  const db = openTarget(target);
  const stores = await db.all<{ id: number; name: string; slug: string; domain: string | null; cj: string | null }>(
    `SELECT s.id, s.name, s.slug, s.domain,
      (SELECT GROUP_CONCAT(DISTINCT json_extract(o.raw_json, '$.category')) FROM offers o WHERE o.store_id = s.id AND o.network_id = 'cj') AS cj
     FROM stores s WHERE s.market = 'pl' AND NOT EXISTS (SELECT 1 FROM store_categories sc WHERE sc.store_id = s.id)
       AND (s.status = 'published' OR EXISTS (SELECT 1 FROM offers o WHERE o.store_id = s.id AND o.publish_status IN ('published', 'review')))`,
  );
  const cats = new Map((await db.all<{ id: number; slug: string }>("SELECT id, slug FROM categories WHERE market = 'pl'")).map((c) => [c.slug, c.id]));
  const stmts: Array<{ sql: string; params: Array<number | string> }> = [];
  let unmatched = 0;
  for (const st of stores) {
    const hay = normalize(`${st.cj ?? ''} ${st.name} ${st.domain ?? ''} ${st.slug}`);
    const rule = RULES.find(([re]) => re.test(hay));
    if (!rule || !cats.has(rule[1])) {
      unmatched++;
      console.log(`  ?  ${st.name} (${st.cj ?? 'no network category'}) → editor`);
      continue;
    }
    console.log(`  ✓  ${st.name} → ${rule[1]}`);
    stmts.push({ sql: 'INSERT OR IGNORE INTO store_categories (store_id, category_id) VALUES (?, ?)', params: [st.id, cats.get(rule[1])!] });
  }
  if (apply && stmts.length) {
    stmts.push({ sql: "INSERT INTO audit_log (at, actor, action, entity, entity_id, market, diff_json) VALUES (?, 'assign-categories', 'bulk', 'store_categories', '', 'pl', ?)", params: [Math.floor(Date.now() / 1000), JSON.stringify({ assigned: stmts.length })] });
    stmts.push({ sql: "UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE market = 'pl' AND key = 'data_version'", params: [] });
    await db.batch(stmts);
  }
  console.log(`${apply ? 'APPLIED' : 'DRY RUN'}: ${stmts.length} stores assigned, ${unmatched} left for the editor`);
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
