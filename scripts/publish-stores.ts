/**
 * Publishes every PL store waiting in review that really sells to Poland, except: adult/gambling/dating (restricted_reason),
 * shops whose network campaign forbids coupon sites (coupon_allowed = 'no') and rejected campaigns. Editor-locked status is respected.
 * "Sells to PL": .pl domain, or a campaign reported for PL by the network (country PL), or PL in the store's own market evidence.
 *   tsx scripts/publish-stores.ts --target production            dry run (prints groups)
 *   tsx scripts/publish-stores.ts --target production --apply
 */
import { isBlockedBrand } from '../src/lib/core/blocked-brands';
import { locked } from '../src/lib/import/engine';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
// Editor decision (16. 10.): shops whose campaign forbids coupon sites are published too — store page + plain link only (no affiliate link,
// no coupons: storeCampaignLink and decideOffer already refuse coupon_allowed = 'no'); the editor waits for the network's reply.
const withForbidden = argv.includes('--include-forbidden');
// Editor decision (16. 10.): erotic shops are published too (restricted_reason stays as the marker that keeps them off the homepage, footer and popular lists).
// Gambling, dating and tobacco stay hidden.
const withAdult = argv.includes('--include-adult');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
// Not "eshops" or age-restricted although the name filter does not catch them: marked restricted (never public) or just skipped.
const RESTRICT = new Map<string, string>(); // domain → restricted reason, filled by hand for Polish shops that need review (tobacco/nicotine, dating, adult)
const SKIP = new Set<string>(); // non-shop domains to skip (news sites, banks)
const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const rows = await db.all<{ id: number; name: string; domain: string | null; locked_fields: string; camps: string | null; cnames: string | null }>(
  `SELECT s.id, s.name, s.domain, s.locked_fields,
     (SELECT group_concat(c.approval_status || '/' || c.coupon_allowed || '/' || COALESCE(c.country, '-') || '/' || c.network_id, '|') FROM campaigns c WHERE c.store_id = s.id) AS camps,
     (SELECT group_concat(c.name, '|') FROM campaigns c WHERE c.store_id = s.id AND c.approval_status = 'approved') AS cnames
   FROM stores s WHERE s.market = 'pl' AND s.status = 'review' AND (s.restricted_reason IS NULL ${withAdult ? "OR s.restricted_reason = 'treści dla dorosłych'" : ''}) ORDER BY s.name`,
);
const out = { publish: [] as typeof rows, forbids: [] as string[], rejected: [] as string[], notPl: [] as string[], locked: [] as string[] };
for (const s of rows) {
  const camps = (s.camps ?? '').split('|').filter(Boolean).map((c) => c.split('/'));
  if (isBlockedBrand(s.name, s.domain)) out.notPl.push(`${s.name} (brand opted out)`);
  else if ((RESTRICT.has(s.domain ?? '') && !(withAdult && RESTRICT.get(s.domain ?? '') === 'treści dla dorosłych')) || SKIP.has(s.domain ?? '')) out.notPl.push(`${s.name} (excluded)`);
  else if (locked(s.locked_fields).has('status')) out.locked.push(s.name);
  else if (camps.some((c) => c[1] === 'no') && !withForbidden) out.forbids.push(s.name);
  else if (camps.length && camps.every((c) => c[0] === 'rejected')) out.rejected.push(s.name);
  // "CZ/PL" programs (e.g. CJ "Bushman CZ PL") are sold to Poland too: an approved campaign that names PL is PL evidence even on a .cz/.com domain
  else if ((s.domain ?? '').endsWith('.pl') || camps.some((c) => (c[2] ?? '').split(/[,\s]+/).includes('PL')) || /(^|[^a-z])pl([^a-z]|$)|\.pl\b/i.test(s.cnames ?? '')) out.publish.push(s);
  else out.notPl.push(`${s.name} (${s.domain})`);
}
console.log(`review ${rows.length}: publish ${out.publish.length}, forbid coupon sites ${out.forbids.length}, rejected ${out.rejected.length}, no PL evidence ${out.notPl.length}, locked ${out.locked.length}`);
console.log('FORBID:', out.forbids.join(', '));
console.log('NOT PL:', out.notPl.join(', '));
console.log('PUBLISH:', out.publish.map((s) => s.name).join(', '));
if (apply) {
  for (const [d, r] of RESTRICT) await db.run("UPDATE stores SET restricted_reason = ?, updated_at = ? WHERE market = 'pl' AND domain = ?", [r, now, d]);
}
if (apply && out.publish.length) {
  const stmts = out.publish.flatMap((s) => [
    { sql: "UPDATE stores SET status = 'published', published_at = COALESCE(published_at, ?), updated_at = ? WHERE id = ? AND status = 'review'", params: [now, now, s.id] },
    { sql: "INSERT INTO audit_log (at, actor, action, entity, entity_id, market, diff_json) VALUES (?, 'publish-stores', 'store.publish', 'stores', ?, 'pl', ?)", params: [now, String(s.id), JSON.stringify({ status: ['review', 'published'] })] },
  ]);
  for (let i = 0; i < stmts.length; i += 60) await db.batch(stmts.slice(i, i + 60));
  await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
  console.log(`APPLIED ${out.publish.length}`);
}
