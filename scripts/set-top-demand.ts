/**
 * Homepage block "Najczęściej szukane sklepy" (settings.top_demand_store_ids): PL brands with the largest search demand
 * (Marketing Miner, reports/rabatmat-pl/seo-baseline-2026-10-16.md) in this order. Linked from the homepage so Google crawls them.
 *   tsx scripts/set-top-demand.ts --target production [--apply]
 */
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
const SLUGS = 'media-expert zalando zalando-lounge eobuwie notino reserved empik inpost aliexpress zooplus kuchnia-vikinga pyszne-pl douglas temu ikea glovo sephora maczfit eneba adidas sinsay hebe answear carvertical amazon allegro decathlon'.split(' ');
const db = openTarget(target);
const rows = await db.all<{ id: number; slug: string }>(`SELECT id, slug FROM stores WHERE market = 'pl' AND status = 'published' AND slug IN (${SLUGS.map(() => '?').join(',')})`, SLUGS);
const ids = SLUGS.map((s) => rows.find((r) => r.slug === s)?.id).filter((x): x is number => !!x);
console.log(`${ids.length}/${SLUGS.length} stores`, SLUGS.filter((s) => !rows.find((r) => r.slug === s)).join(' ') || '');
if (apply) {
  const now = Math.floor(Date.now() / 1000);
  await db.run("INSERT INTO settings (market, key, value, updated_at) VALUES ('pl', 'top_demand_store_ids', ?, ?) ON CONFLICT (market, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", [JSON.stringify(ids), now]);
  await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
  console.log('APPLIED');
}
