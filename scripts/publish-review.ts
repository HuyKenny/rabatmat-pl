/**
 * Review-queue triage (30. 11. 2026, decision of the editor): publish the AffiliatePort PL shops that are still in `review`
 * (approval pending in AP — links work, commission starts once AP approves) together with their Polish offers, plus a handful of
 * Polish-language CJ offers that the market judge left 'unclear'. Never published here: pharmacies, Czech attractions, programmes
 * that forbid coupon sites, CJ programmes without Polish targeting.
 *   tsx scripts/publish-review.ts --target production [--apply]
 */
import { decideOffer } from '../src/lib/admin/save';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);

const SKIP_STORES = ['epenta', 'prague-visitor-pass']; // pharmacy (ad restrictions) / Czech attraction
const EXTRA_OFFERS = [44, 39, 46, 60, 61, 81]; // Polish text on CJ campaigns: Leo Express LEO10, Factcool BW20/STOCK50, Byrokko Black Friday, Expondo outlet

const stores = await db.all<{ id: number; slug: string }>(
  `SELECT DISTINCT s.id, s.slug FROM stores s JOIN campaigns c ON c.store_id = s.id
   WHERE s.market = 'pl' AND s.status = 'review' AND c.network_id = 'affiliateport' AND s.slug NOT IN (${SKIP_STORES.map(() => '?').join(',')})`, SKIP_STORES);
console.log(`stores to publish: ${stores.map((s) => s.slug).join(', ')}`);
if (apply) {
  for (const s of stores) await db.run("UPDATE stores SET status = 'published', published_at = COALESCE(published_at, ?), restricted_reason = NULL, updated_at = ? WHERE id = ?", [now, now, s.id]);
}
const offers = await db.all<{ id: number; slug: string; title: string }>(
  `SELECT o.id, s.slug, o.title FROM offers o JOIN stores s ON s.id = o.store_id
   WHERE o.market = 'pl' AND o.publish_status = 'review' AND o.market_status = 'confirmed' AND s.id IN (${stores.map(() => '?').join(',') || '0'})
   UNION SELECT o.id, s.slug, o.title FROM offers o JOIN stores s ON s.id = o.store_id WHERE o.id IN (${EXTRA_OFFERS.join(',')}) AND o.publish_status = 'review'`, stores.map((s) => s.id));
let ok = 0;
for (const o of offers) {
  if (!apply) { console.log(`· ${o.slug}: ${o.title.slice(0, 60)}`); continue; }
  const r = await decideOffer(db, o.id, 'publish', true, { actor: 'publish-review', market: 'pl', now });
  console.log(`${r.ok ? '+' : '!'} ${o.slug}: ${o.title.slice(0, 50)}${r.ok ? '' : ` — ${JSON.stringify(r).slice(0, 90)}`}`);
  if (r.ok) ok++;
}
if (apply) await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
console.log(apply ? `APPLIED ${stores.length} stores, ${ok}/${offers.length} offers` : `DRY RUN ${stores.length} stores, ${offers.length} offers`);
