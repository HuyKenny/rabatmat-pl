/**
 * AffiliatePort approval sync + new Polish programmes (the catalog import is blocked from GitHub runners: Scaleo answers HTTP 403).
 *  1. every AP campaign already in the DB: approval_status from the live Scaleo catalog ('availability' in visible_type_selected);
 *     coupon_allowed from the programme's allowed traffic types ("Coupon website"); a programme closed to coupon sites is hidden.
 *  2. NEW approved programmes with Poland targeting (list below, reviewed by hand: Polish shops / official PL storefronts only) →
 *     brand + published store + approved campaign (tracking.affiliateport.eu/click?o={offer}&a={partner}); their coupons arrive with
 *     the daily affiliateport-sk import (decidePublish publishes them once the campaign is approved).
 *   tsx scripts/sync-ap-approvals.ts --target production [--apply]   (run from a machine whose IP Scaleo accepts)
 */
import { readFileSync } from 'node:fs';
import { isBlockedBrand } from '../src/lib/core/blocked-brands';
import { normalize, slugify } from '../src/lib/core/text';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
const env = Object.fromEntries(readFileSync('/home/kenny/ai/credentials/.affiliateport-credentials.env', 'utf8').split('\n').map((l) => /^([A-Z0-9_]+)=(.*)$/.exec(l.trim())).filter((m): m is RegExpExecArray => !!m).map((m) => [m[1]!, m[2]!.replace(/^["']|["']$/g, '')]));
const KEY = env.AFFILIATEPORT_API_KEY_FULL!;
const PARTNER = env.AFFILIATEPORT_PARTNER_ID ?? '5453';

interface Offer { id: number; title: string; image?: string; visible_type_selected?: unknown; traffic_types_selected?: unknown }
const offers: Offer[] = [];
for (let p = 1; p <= 15; p++) {
  const r = (await (await fetch(`https://affiliateport.scaletrk.com/api/v2/affiliate/offers?api-key=${encodeURIComponent(KEY)}&page=${p}&perPage=100`, { headers: { 'user-agent': 'curl/8' } })).json()) as { info?: { offers?: Offer[] } };
  const l = r.info?.offers ?? [];
  offers.push(...l);
  if (l.length < 100) break;
}
console.log(`${offers.length} Scaleo offers`);
const byId = new Map(offers.map((o) => [String(o.id), o]));
const avail = (o: Offer) => /'availability':\s*'(\w*)'|"availability":\s*"(\w*)"/.exec(typeof o.visible_type_selected === 'string' ? o.visible_type_selected : JSON.stringify(o.visible_type_selected ?? ''))?.slice(1).find(Boolean) ?? '';
const couponOk = (o: Offer) => /coupon/i.test(typeof o.traffic_types_selected === 'string' ? o.traffic_types_selected : JSON.stringify(o.traffic_types_selected ?? ''));

// [offer id, name, slug, PL homepage, category]
const NEW: Array<[number, string, string, string, string]> = [
  [1890, 'StreetStyle24', 'streetstyle24', 'https://streetstyle24.pl/', 'moda-i-obuwie'],
  [1864, 'Cocciné', 'coccine', 'https://coccine-shop.eu/pl/', 'moda-i-obuwie'],
  [1819, 'Liu Jo', 'liu-jo', 'https://www.liujo.com/pl/', 'moda-damska-i-meska'],
  [1760, 'SkyShowtime', 'skyshowtime', 'https://www.skyshowtime.com/pl', 'ksiazki-filmy-i-gry'],
  [1619, 'Autoczescionline24', 'autoczescionline24', 'https://www.autoczescionline24.pl/', 'motoryzacja'],
  [1199, 'Lacoste', 'lacoste', 'https://www.lacoste.pl/', 'moda-damska-i-meska'],
  [1196, 'Banggood', 'banggood', 'https://www.banggood.com/pl/', 'elektronika-i-agd'],
];

const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const camps = await db.all<{ id: number; external_id: string; approval_status: string; coupon_allowed: string; store_id: number | null; name: string }>(
  "SELECT id, external_id, approval_status, coupon_allowed, store_id, name FROM campaigns WHERE network_id = 'affiliateport' AND market = 'pl'");
let changed = 0;
for (const c of camps) {
  const o = byId.get(c.external_id);
  if (!o) continue;
  const a = avail(o);
  const status = a === 'approved' ? 'approved' : a === 'pending' ? 'pending' : a === 'rejected' ? 'rejected' : c.approval_status;
  const coupon = a === 'approved' ? (couponOk(o) ? 'yes' : 'no') : c.coupon_allowed;
  if (status === c.approval_status && coupon === c.coupon_allowed) continue;
  console.log(`${apply ? '~' : '·'} ${c.name}: ${c.approval_status}/${c.coupon_allowed} → ${status}/${coupon}`);
  changed++;
  if (!apply) continue;
  await db.run('UPDATE campaigns SET approval_status = ?, coupon_allowed = ?, updated_at = ? WHERE id = ?', [status, coupon, now, c.id]);
  if ((coupon === 'no' || status === 'rejected') && c.store_id) {
    const reason = status === 'rejected' ? 'program AffiliatePort odrzucił zgłoszenie' : 'program AffiliatePort bez zgody na strony kuponowe';
    await db.run("UPDATE stores SET status = 'hidden', restricted_reason = ?, updated_at = ? WHERE id = ?", [reason, now, c.store_id]);
    await db.run("UPDATE offers SET publish_status = 'hidden', updated_at = ? WHERE store_id = ? AND publish_status IN ('published','review')", [now, c.store_id]);
    console.log(`    ! ${c.name} hidden (${reason})`);
  }
}
const cats = new Map((await db.all<{ id: number; slug: string }>("SELECT id, slug FROM categories WHERE market = 'pl'")).map((c) => [c.slug, c.id]));
const account = (await db.first<{ id: number }>("SELECT id FROM network_accounts WHERE network_id = 'affiliateport' ORDER BY id LIMIT 1"))!.id;
for (const [id, name, slug, home, cat] of NEW) {
  if (isBlockedBrand(name, home)) { console.log(`- ${name}: brand opted out (blocked-brands.ts), skipped`); continue; }
  const o = byId.get(String(id));
  if (!o || avail(o) !== 'approved') { console.log(`- ${name}: not approved in AP, skipped`); continue; }
  if (!couponOk(o)) { console.log(`- ${name}: programme closed to coupon sites, skipped`); continue; }
  if (camps.some((c) => c.external_id === String(id))) continue;
  const dom = new URL(home).host.replace(/^www\./, '');
  console.log(`${apply ? '+' : '·'} NEW ${name} ← AP ${id} ${home}`);
  if (!apply) continue;
  const key = slugify(dom.replace(/\.[a-z]{2,4}$/, '').split('.').pop() ?? dom);
  await db.run('INSERT OR IGNORE INTO brands (name, slug, root_domain, created_at, updated_at) VALUES (?,?,?,?,?)', [name, key, key, now, now]);
  await db.run("INSERT INTO stores (market, brand_id, slug, name, domain, homepage_url, kind, status, search_norm, created_at, updated_at, published_at) VALUES ('pl', (SELECT id FROM brands WHERE root_domain = ?), ?, ?, ?, ?, 'eshop', 'published', ?, ?, ?, ?) ON CONFLICT (market, slug) DO NOTHING", [key, slug, name, dom, home, normalize(name), now, now, now]);
  const sid = (await db.first<{ id: number }>("SELECT id FROM stores WHERE market = 'pl' AND slug = ?", [slug]))!.id;
  const cid = cats.get(cat);
  if (cid) await db.run('INSERT OR IGNORE INTO store_categories (store_id, category_id) VALUES (?, ?)', [sid, cid]);
  const click = `https://tracking.affiliateport.eu/click?o=${id}&a=${PARTNER}`;
  await db.run(
    "INSERT INTO campaigns (network_id, account_id, market, external_id, name, web_url, country, approval_status, coupon_allowed, store_id, tracking_url, deeplink_template, priority, fetched_at, updated_at) VALUES ('affiliateport', ?, 'pl', ?, ?, ?, 'PL', 'approved', 'yes', ?, ?, NULL, 5, ?, ?) ON CONFLICT (network_id, account_id, market, external_id) DO UPDATE SET store_id = excluded.store_id, approval_status = 'approved', coupon_allowed = 'yes', updated_at = excluded.updated_at",
    [account, String(id), name, home, sid, click, now, now]);
  const camp = (await db.first<{ id: number }>("SELECT id FROM campaigns WHERE network_id = 'affiliateport' AND market = 'pl' AND external_id = ?", [String(id)]))!.id;
  await db.run('UPDATE stores SET preferred_campaign_id = ? WHERE id = ?', [camp, sid]);
  changed++;
}
if (apply) {
  // stores deliberately kept unpublished (pharmacy, Czech attraction, medical service): the import must never flip them to published
  for (const slug of ['prague-visitor-pass', 'epenta', 'tupolek']) {
    const st = await db.first<{ id: number; locked_fields: string | null }>("SELECT id, locked_fields FROM stores WHERE market = 'pl' AND slug = ?", [slug]);
    if (!st) continue;
    const lk = new Set<string>(JSON.parse(st.locked_fields || '[]') as string[]);
    if (!lk.has('status')) await db.run('UPDATE stores SET locked_fields = ? WHERE id = ?', [JSON.stringify([...lk, 'status']), st.id]);
  }
  await db.run("UPDATE import_sources SET next_run_at = 0 WHERE id = 'affiliateport-sk'"); // pick the coupons up in the next import
  if (changed) await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
}
console.log(apply ? `APPLIED ${changed} changes` : `DRY RUN ${changed} changes`);
