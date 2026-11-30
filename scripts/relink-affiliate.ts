/**
 * Swaps plain shop URLs for our affiliate link once the network has approved the shop (campaign approved + usable tracking link):
 * offers with link_status = 'non_affiliate_intentional' whose store has an approved, coupon-allowed campaign get affiliate_url = deeplink(target_url)
 * and link_status = 'affiliate'. The per-click sub-id (CJ sid=ksk-{offer}) is added at click time by /go/{id}/. Idempotent; the original target_url stays.
 *   tsx scripts/relink-affiliate.ts --target production [--apply]
 */
import { buildDeeplink, isSafeOutboundUrl } from '../src/lib/core/affiliate';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const rows = await db.all<{ id: number; store: string; target_url: string; tracking_url: string | null; deeplink_template: string | null }>(
  `SELECT o.id, s.name AS store, o.target_url, c.tracking_url, c.deeplink_template
   FROM offers o JOIN stores s ON s.id = o.store_id
   JOIN campaigns c ON c.id = (SELECT c2.id FROM campaigns c2 WHERE c2.store_id = s.id AND c2.market = 'pl' AND c2.approval_status = 'approved' AND (c2.tracking_url IS NOT NULL OR c2.deeplink_template IS NOT NULL) ORDER BY c2.priority DESC, c2.id LIMIT 1)
   WHERE o.market = 'pl' AND o.link_status = 'non_affiliate_intentional' AND o.target_url IS NOT NULL AND o.publish_status IN ('published', 'review')`,
);
const stmts: Array<{ sql: string; params: Array<string | number> }> = [];
const stores = new Set<string>();
for (const r of rows) {
  const url = r.deeplink_template ? buildDeeplink(r.deeplink_template, r.target_url) : r.tracking_url;
  if (!url || !isSafeOutboundUrl(url)) continue;
  stores.add(r.store);
  stmts.push(
    { sql: "UPDATE offers SET affiliate_url = ?, link_status = 'affiliate', updated_at = ? WHERE id = ?", params: [url, now, r.id] },
    { sql: "INSERT INTO audit_log (at, actor, action, entity, entity_id, market, diff_json) VALUES (?, 'relink-affiliate', 'offer.relink', 'offers', ?, 'pl', ?)", params: [now, String(r.id), JSON.stringify({ link_status: ['non_affiliate_intentional', 'affiliate'] })] },
  );
}
if (apply && stmts.length) {
  for (let i = 0; i < stmts.length; i += 60) await db.batch(stmts.slice(i, i + 60));
  await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
}
console.log(`${apply ? 'RELINKED' : 'DRY RUN'}: ${stmts.length / 2} offers in ${stores.size} stores${stores.size ? ` (${[...stores].slice(0, 12).join(', ')})` : ''}`);
