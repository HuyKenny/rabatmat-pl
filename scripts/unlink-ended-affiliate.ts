/**
 * Mirror of relink-affiliate.ts: a published PL store with NO approved campaign (programme ended, rejected, not joined, pending or never confirmed)
 * must not send visitors through a dead/untracked affiliate link. Its live/review offers get the shop's own target_url instead
 * (link_status = 'non_affiliate_intentional', affiliate_url = NULL) and the link fields are locked so the importer cannot flip them back.
 * relink-affiliate.ts turns them into affiliate links again once a campaign is approved (it does not look at locks, only at link_status).
 * KEEP = stores confirmed as joined outside the campaigns table (Affial: only Vimax, BreastExtra, Kloubus are in the editor's PAP link list).
 *   tsx scripts/unlink-ended-affiliate.ts --target production [--apply]
 */
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
const KEEP = ['vimax', 'breastextra', 'kloubus'];
const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const where = `link_status = 'affiliate' AND publish_status IN ('published', 'review') AND target_url IS NOT NULL
  AND store_id IN (SELECT s.id FROM stores s WHERE s.market = 'pl' AND s.status = 'published' AND s.slug NOT IN (${KEEP.map(() => '?').join(',')})
    AND NOT EXISTS (SELECT 1 FROM campaigns c WHERE c.store_id = s.id AND c.approval_status = 'approved'))`;
const rows = await db.all<{ slug: string; n: number }>(`SELECT (SELECT slug FROM stores WHERE id = offers.store_id) AS slug, COUNT(*) n FROM offers WHERE ${where} GROUP BY store_id`, KEEP);
if (apply && rows.length) {
  await db.run(`UPDATE offers SET affiliate_url = NULL, link_status = 'non_affiliate_intentional', locked_fields = '["affiliate_url","link_status","publish_status"]', updated_at = ? WHERE ${where}`, [now, ...KEEP]);
  await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
}
console.log(`${apply ? 'UNLINKED' : 'DRY RUN'}: ${rows.reduce((a, r) => a + r.n, 0)} offers in ${rows.length} stores${rows.length ? ` (${rows.map((r) => r.slug).join(', ')})` : ''}`);
