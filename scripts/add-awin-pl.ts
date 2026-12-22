/**
 * Awin programmes we are JOINED with (publisher API, relationship=joined) that have a Polish storefront → published stores + approved
 * campaigns (deeplink via awclick/cread) + the current PL promotions / vouchers from the Awin Offers API.
 * Credentials: credentials/.awin-credentials.env (AWIN_PUBLISHER_ID, AWIN_API_TOKEN). Nothing secret is printed or stored in the DB.
 *   tsx scripts/add-awin-pl.ts --target production [--apply]
 */
import { readFileSync } from 'node:fs';
import { isBlockedBrand } from '../src/lib/core/blocked-brands';
import { normalize, slugify } from '../src/lib/core/text';
import { parseDiscount } from '../src/lib/core/money';
import { decideOffer } from '../src/lib/admin/save';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
const env = Object.fromEntries(readFileSync('/home/kenny/ai/credentials/.awin-credentials.env', 'utf8').split('\n').map((l) => /^([A-Z0-9_]+)=(.*)$/.exec(l.trim())).filter((m): m is RegExpExecArray => !!m).map((m) => [m[1]!, m[2]!]));
const PID = env.AWIN_PUBLISHER_ID!;
const H = { authorization: `Bearer ${env.AWIN_API_TOKEN}`, 'user-agent': 'curl/8', 'content-type': 'application/json' };

// mid → [name shown, category slug, existing store slug]. licencjapro.pl (software keys) is deliberately left out.
const WANT: Record<number, [string, string, string | null]> = {
  12044: ['AliExpress', 'elektronika-i-agd', 'aliexpress'],
  21652: ['Converse', 'obuwie', null],
  28731: ['Faretti', 'obuwie', null],
  122380: ['Omara', 'dodatki-zegarki-i-bizuteria', null],
  82555: ['Tanie-Opony', 'motoryzacja', null],
  98677: ['Neonail', 'zdrowie-i-uroda', null],
  // 132180 Tupolek (health service) is deliberately kept unpublished — do not re-add
};
interface Prog { id: number; name: string; displayUrl: string; clickThroughUrl: string; primaryRegion: { countryCode: string }; logoUrl?: string }
interface Promo { promotionId: number; type: string; advertiser: { id: number }; title: string; description?: string; terms?: string; startDate?: string; endDate?: string; url?: string; urlTracking?: string; voucher?: { code?: string } | null }
const progs = (await (await fetch(`https://api.awin.com/publishers/${PID}/programmes?relationship=joined`, { headers: H })).json()) as Prog[];
const promos = ((await (await fetch(`https://api.awin.com/publisher/${PID}/promotions`, { method: 'POST', headers: H, body: JSON.stringify({ filters: { membership: 'joined', status: 'active' }, pagination: { page: 1, pageSize: 200 } }) })).json()) as { data: Promo[] }).data;
console.log(`${progs.length} joined programmes, ${promos.length} active promotions`);

const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const plain = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const ts = (s?: string) => (s ? Math.floor(Date.parse(s) / 1000) : null);
const cats = new Map((await db.all<{ id: number; slug: string }>("SELECT id, slug FROM categories WHERE market = 'pl'")).map((c) => [c.slug, c.id]));
let account: number | null = null;
if (apply) {
  await db.run("INSERT OR IGNORE INTO networks (id, name, status, link_hosts, subid_param, docs_url, notes) VALUES ('awin', 'Awin', 'active', '[\"awin1.com\",\"zenaps.com\"]', 'clickref', 'https://developer.awin.com/', 'publisher API: programmes + promotions; deeplink cread.php?awinmid=&awinaffid=&ued=')");
  await db.run("INSERT OR IGNORE INTO network_accounts (network_id, label, publisher_ref, secret_names, site_registered_sk, status, notes) VALUES ('awin', 'rabatmat-pl', ?, '[\"AWIN_API_TOKEN\",\"AWIN_PUBLISHER_ID\"]', 0, 'active', 'publisher account 3125034')", [PID]);
  account = (await db.first<{ id: number }>("SELECT id FROM network_accounts WHERE network_id = 'awin' ORDER BY id LIMIT 1"))!.id;
}
let nOffers = 0;
for (const p of progs) {
  const want = WANT[p.id];
  if (!want || p.primaryRegion.countryCode !== 'PL') continue;
  const [name, cat, exSlug] = want;
  const home = p.displayUrl.replace(/\/?$/, '/');
  if (isBlockedBrand(name, home)) continue; // brand opted out (blocked-brands.ts)
  const dom = new URL(home).host.replace(/^www\./, '');
  const slug = exSlug ?? slugify(name);
  const tpl = `https://www.awin1.com/cread.php?awinmid=${p.id}&awinaffid=${PID}&ued={url}`;
  const st = await db.first<{ id: number }>("SELECT id FROM stores WHERE market = 'pl' AND (slug = ? OR domain = ?) LIMIT 1", [slug, dom]);
  console.log(`${apply ? '+' : '·'} ${name.padEnd(12)} ${st ? `store #${st.id}` : 'NEW'} ← Awin ${p.id}`);
  if (!apply) continue;
  let sid = st?.id;
  if (!sid) {
    const key = slugify(dom.replace(/\.[a-z]{2,4}$/, '').split('.').pop() ?? dom);
    await db.run('INSERT OR IGNORE INTO brands (name, slug, root_domain, created_at, updated_at) VALUES (?,?,?,?,?)', [name, key, key, now, now]);
    await db.run("INSERT INTO stores (market, brand_id, slug, name, domain, homepage_url, kind, status, search_norm, created_at, updated_at, published_at) VALUES ('pl', (SELECT id FROM brands WHERE root_domain = ?), ?, ?, ?, ?, 'eshop', 'published', ?, ?, ?, ?) ON CONFLICT (market, slug) DO NOTHING", [key, slug, name, dom, home, normalize(name), now, now, now]);
    sid = (await db.first<{ id: number }>("SELECT id FROM stores WHERE market = 'pl' AND slug = ?", [slug]))!.id;
    const cid = cats.get(cat);
    if (cid) await db.run('INSERT OR IGNORE INTO store_categories (store_id, category_id) VALUES (?, ?)', [sid, cid]);
  }
  await db.run(
    "INSERT INTO campaigns (network_id, account_id, market, external_id, name, web_url, country, approval_status, coupon_allowed, store_id, tracking_url, deeplink_template, priority, fetched_at, updated_at) VALUES ('awin', ?, 'pl', ?, ?, ?, 'PL', 'approved', 'yes', ?, ?, ?, 8, ?, ?) ON CONFLICT (network_id, account_id, market, external_id) DO UPDATE SET store_id = excluded.store_id, tracking_url = excluded.tracking_url, deeplink_template = excluded.deeplink_template, approval_status = 'approved', coupon_allowed = 'yes', updated_at = excluded.updated_at",
    [account!, String(p.id), p.name, home, sid, p.clickThroughUrl, tpl, now, now],
  );
  const camp = (await db.first<{ id: number }>("SELECT id FROM campaigns WHERE network_id = 'awin' AND market = 'pl' AND external_id = ?", [String(p.id)]))!.id;
  await db.run("UPDATE stores SET preferred_campaign_id = ?, status = 'published', published_at = COALESCE(published_at, ?), updated_at = ? WHERE id = ?", [camp, now, now, sid]);
  for (const o of promos.filter((x) => x.advertiser.id === p.id)) {
    const end = ts(o.endDate);
    if (end && end < now) continue;
    const title = plain(o.title).slice(0, 200);
    const code = o.voucher?.code?.trim() || null;
    const d = parseDiscount(title);
    const desc = plain(o.description ?? '').slice(0, 600) || null;
    const aff = o.urlTracking ?? null;
    await db.run(
      `INSERT INTO offers (market, store_id, source, network_id, account_id, campaign_id, external_id, dedup_key, type, title, description, conditions, code, discount_kind, discount_value, currency, starts_at, ends_at, source_tz, target_url, affiliate_url, link_status, publish_status, market_status, market_evidence, verify_status, search_norm, fetched_at, created_at, updated_at)
       VALUES ('pl', ?, 'feed', 'awin', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Europe/Warsaw', ?, ?, 'affiliate', 'review', 'confirmed', ?, 'unverified', ?, ?, ?, ?)
       ON CONFLICT (dedup_key) DO UPDATE SET title = excluded.title, description = excluded.description, code = excluded.code, ends_at = excluded.ends_at, affiliate_url = excluded.affiliate_url, updated_at = excluded.updated_at`,
      [sid, account!, camp, String(o.promotionId), `awin:pl:${o.promotionId}`, code ? 'code' : 'deal', title, desc, plain(o.terms ?? '').slice(0, 800) || null, code, d?.kind ?? 'other', d?.value ?? null, d?.currency ?? null, ts(o.startDate), end, o.url ?? home, aff, JSON.stringify(['Awin API: program PL, region Poland, polski tekst']), normalize(`${title} ${name}`), now, now, now],
    );
    nOffers++;
    console.log(`    + ${code ? `[${code}] ` : ''}${title.slice(0, 70)}`);
  }
}
if (apply) {
  const pend = await db.all<{ id: number }>("SELECT id FROM offers WHERE market = 'pl' AND dedup_key LIKE 'awin:pl:%' AND publish_status = 'review'");
  let ok = 0;
  for (const o of pend) if ((await decideOffer(db, o.id, 'publish', true, { actor: 'add-awin-pl', market: 'pl', now })).ok) ok++;
  await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
  console.log(`published ${ok}/${pend.length}`);
}
console.log(apply ? `APPLIED, ${nOffers} offers` : 'DRY RUN');
