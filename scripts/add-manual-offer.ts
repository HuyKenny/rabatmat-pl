/**
 * One manual offer for a published PL store (e.g. a code from a network's publisher newsletter), published through decideOffer.
 * The store's approved campaign gives the affiliate deeplink; the offer points at --url (default: store homepage).
 *   tsx scripts/add-manual-offer.ts --target production --store converse --code GIVE30 --percent 30 --ends 2026-12-07 \
 *     --title "Klasyczne Chucki -30% z kodem GIVE30" [--url https://www.converse.pl/] [--apply]
 */
import { normalize } from '../src/lib/core/text';
import { buildDeeplink } from '../src/lib/core/affiliate';
import { decideOffer } from '../src/lib/admin/save';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
const arg = (n: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : undefined);
const slug = arg('store'), code = arg('code'), title = arg('title'), ends = arg('ends'), percent = Number(arg('percent') ?? 0);
if (!slug || !title || !/^\d{4}-\d\d-\d\d$/.test(ends ?? '')) throw new Error('--store, --title and --ends YYYY-MM-DD are required');
const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const s = await db.first<{ id: number; homepage_url: string; cid: number | null; tracking_url: string | null; deeplink_template: string | null }>(
  `SELECT s.id, s.homepage_url, c.id AS cid, c.tracking_url, c.deeplink_template FROM stores s
   LEFT JOIN campaigns c ON c.id = s.preferred_campaign_id AND c.approval_status = 'approved' AND c.coupon_allowed != 'no'
   WHERE s.market = 'pl' AND s.slug = ?`, [slug]);
if (!s) throw new Error(`store ${slug} not found`);
const url = arg('url') ?? s.homepage_url;
const aff = s.deeplink_template ? buildDeeplink(s.deeplink_template, url) : s.tracking_url;
// end of the given day, Europe/Warsaw (CET, UTC+1 in winter)
const endsAt = Math.floor(Date.parse(`${ends}T23:59:59+01:00`) / 1000);
console.log(`${apply ? '+' : '·'} ${slug}: ${code ? `[${code}] ` : ''}${title} until ${ends} → ${aff ?? url}`);
if (apply) {
  await db.run(
    `INSERT INTO offers (market, store_id, source, campaign_id, dedup_key, type, title, code, discount_kind, discount_value, target_url, affiliate_url, link_status, publish_status, market_status, market_evidence, verify_status, verify_note, ends_at, source_tz, search_norm, created_at, updated_at)
     VALUES ('pl', ?, 'manual', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'review', 'confirmed', ?, 'unverified', 'Kod z newslettera programu partnerskiego', ?, 'Europe/Warsaw', ?, ?, ?)
     ON CONFLICT (dedup_key) DO UPDATE SET title = excluded.title, ends_at = excluded.ends_at, updated_at = excluded.updated_at`,
    [s.id, s.cid, `manual:${slug}:${code ?? title}`.toLowerCase(), code ? 'code' : 'deal', title, code ?? null, percent ? 'percent' : 'other', percent || null, url, aff, aff ? 'affiliate' : 'non_affiliate_intentional', JSON.stringify(['komunikat wydawcy programu partnerskiego, sklep .pl']), endsAt, normalize(`${title} ${slug}`), now, now],
  );
  const o = await db.first<{ id: number }>('SELECT id FROM offers WHERE dedup_key = ?', [`manual:${slug}:${code ?? title}`.toLowerCase()]);
  const r = await decideOffer(db, o!.id, 'publish', true, { actor: 'add-manual-offer', market: 'pl', now });
  console.log('publish', r.ok ? 'ok' : JSON.stringify(r));
  await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
}
