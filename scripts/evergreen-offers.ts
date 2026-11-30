/**
 * Last-resort offer for every published PL store that still has no live offer after site-facts: one general entry
 * "Aktualne promocje w {Sklep}" pointing at the shop (affiliate link when an approved campaign allows coupon sites, otherwise
 * a plain link). It states NO discount value and invents no code — it only says where the shop's current promotions live.
 *   tsx scripts/evergreen-offers.ts --target production [--apply]      (apply publishes it)
 */
import { normalize } from '../src/lib/core/text';
import { buildDeeplink } from '../src/lib/core/affiliate';
import { decideOffer } from '../src/lib/admin/save';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const stores = await db.all<{ id: number; name: string; homepage_url: string; cid: number | null; tracking_url: string | null; deeplink_template: string | null; blocked: number }>(
  `SELECT s.id, s.name, s.homepage_url, c.id AS cid, c.tracking_url, c.deeplink_template,
     EXISTS (SELECT 1 FROM campaigns x WHERE x.store_id = s.id AND x.coupon_allowed = 'no') AS blocked
   FROM stores s LEFT JOIN campaigns c ON c.store_id = s.id AND c.approval_status = 'approved' AND c.coupon_allowed != 'no' AND (c.tracking_url IS NOT NULL OR c.deeplink_template IS NOT NULL)
   WHERE s.market = 'pl' AND s.status = 'published' AND s.homepage_url IS NOT NULL AND s.restricted_reason IS NULL
     AND NOT EXISTS (SELECT 1 FROM offers o WHERE o.store_id = s.id AND o.market = 'pl' AND o.publish_status = 'published' AND (o.ends_at IS NULL OR o.ends_at > ?))
   GROUP BY s.id ORDER BY s.name`,
  [now],
);
console.log(`${stores.length} published stores without a live offer`);
let n = 0;
for (const s of stores) {
  if (s.blocked) { console.log(`- ${s.name}: campaign forbids coupon sites, skipped`); continue; }
  const aff = s.cid ? (s.deeplink_template ? buildDeeplink(s.deeplink_template, s.homepage_url) : s.tracking_url) : null;
  const title = `Aktualne promocje i wyprzedaże w ${s.name}`;
  const description = `Sklep ${s.name} regularnie publikuje promocje, wyprzedaże i okazje sezonowe. Aktualne ceny i rabaty sprawdzisz bezpośrednio w sklepie; warunki promocji ustala sprzedawca.`;
  console.log(`${apply ? '+' : '·'} ${s.name} ${aff ? '(affiliate)' : '(plain link)'}`);
  if (!apply) continue;
  await db.run(
    `INSERT INTO offers (market, store_id, source, campaign_id, dedup_key, type, title, description, discount_kind, target_url, affiliate_url, link_status, publish_status, market_status, market_evidence, verify_status, verify_note, search_norm, created_at, updated_at)
     VALUES ('pl', ?, 'manual', ?, ?, 'deal', ?, ?, 'other', ?, ?, ?, 'review', 'confirmed', ?, 'unverified', 'Ogólna oferta bez deklarowanej wysokości rabatu', ?, ?, ?) ON CONFLICT (dedup_key) DO NOTHING`,
    [s.id, s.cid, `manual:evergreen:${s.id}:deal`, title, description, s.homepage_url, aff, aff ? 'affiliate' : 'non_affiliate_intentional', JSON.stringify(['evergreen: ogólna pozycja bez wartości rabatu, sklep .pl']), normalize(`${title} ${s.name}`), now, now],
  );
  n++;
}
if (apply && n) {
  const pend = await db.all<{ id: number }>("SELECT id FROM offers WHERE market = 'pl' AND dedup_key LIKE 'manual:evergreen:%' AND publish_status = 'review'");
  let ok = 0;
  for (const o of pend) if ((await decideOffer(db, o.id, 'publish', true, { actor: 'evergreen', market: 'pl', now })).ok) ok++;
  await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
  console.log(`published ${ok}/${pend.length}`);
}
console.log(apply ? `APPLIED ${n}` : 'DRY RUN');
