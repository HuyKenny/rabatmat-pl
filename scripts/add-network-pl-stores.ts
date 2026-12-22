/**
 * eHUB + AffiliatePort programs that sell / deliver to Poland (audit 30. 11. 2026):
 *  - eHUB: approved, NOT restricted for coupon sites, and the shop itself runs a Polish storefront (/pl/ or a pl subdomain);
 *    tracking = defaultLink (+ desturl deeplink).
 *  - AffiliatePort: approved ('availability' = approved), Poland in the offer's geo targeting, coupon sites allowed;
 *    tracking = https://tracking.affiliateport.eu/click?o={offer}&a={partner} (no deeplink).
 * Creates / updates brand + published store + approved campaign bound to it. Existing stores are matched by slug or domain.
 *   tsx scripts/add-network-pl-stores.ts --target production [--apply]
 */
import { readFileSync } from 'node:fs';
import { isBlockedBrand } from '../src/lib/core/blocked-brands';
import { normalize, slugify } from '../src/lib/core/text';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
const env = Object.fromEntries(['.kuponmat-credentials.env', '.rabatmat-pl-credentials.env'].flatMap((f) => readFileSync(`/home/kenny/ai/credentials/${f}`, 'utf8').split('\n')).map((l) => /^([A-Z0-9_]+)=(.*)$/.exec(l.trim())).filter((m): m is RegExpExecArray => !!m).map((m) => [m[1]!, m[2]!.replace(/^["']|["']$/g, '')]));

const EL = 'elektronika-i-agd', M = 'moda-damska-i-meska', U = 'zdrowie-i-uroda', T = 'podroze-i-noclegi', S = 'sport-i-turystyka', D = 'dom-i-ogrod', Z = 'zdrowa-zywnosc-i-suplementy';
// [network, external id, name, PL homepage, category, existing slug]
type Row = ['ehub' | 'affiliateport', string, string, string, string, string | null];
const ROWS: Row[] = [
  ['ehub', '314e35f8', '001shop', 'https://www.001shop.cz/pl/', Z, null],
  ['ehub', 'ab4ad640', 'Ampul', 'https://ampul.eu/pl/', EL, null],
  ['ehub', '46a93314', 'Apollostore', 'https://www.apollostore.com/pl/', D, null],
  ['ehub', '60d63657', 'Grenze', 'https://www.grenze.cz/pl/', 'moda-i-obuwie', null],
  ['ehub', '35e312df', 'Kompresory Vzduchotechnika', 'https://www.kompresory-vzduchotechnika.cz/pl/', 'narzedzia-i-budownictwo', null],
  ['ehub', '1dfe0a73', 'Motúčko', 'https://motucko.cz/pl/', 'dziecko', null],
  ['ehub', 'a43767c1', 'Zvířecí potřeby', 'https://www.zvireci-potreby.cz/pl/', 'zwierzeta', null],
  ['ehub', '3c3ff454', 'AliExpress', 'https://pl.aliexpress.com/', EL, 'aliexpress'],
  ['ehub', '314972a2', 'Banggood', 'https://pl.banggood.com/', EL, null],
  ['ehub', '21829e4f', 'Zalando Lounge', 'https://www.zalando-lounge.pl/', M, null],
  ['ehub', '0d4242ed', 'Myprotein', 'https://www.myprotein.pl/', Z, null],
  ['affiliateport', '1997', 'SikSilk', 'https://siksilk.com/', M, null],
  ['affiliateport', '1995', 'Ekster', 'https://www.ekster.com/en-eu', 'dodatki-zegarki-i-bizuteria', null],
  ['affiliateport', '1985', 'Airpaz', 'https://www.airpaz.com/', T, null],
  ['affiliateport', '1948', 'OnePlus', 'https://www.oneplus.com/pl', 'telefony-tablety-i-foto', null],
  ['affiliateport', '1928', 'Voghion', 'https://www.voghion.com/', M, null],
  ['affiliateport', '1917', 'Trotec', 'https://pl.trotec.com/shop/', 'narzedzia-i-budownictwo', null],
  ['affiliateport', '1916', 'Noble Panacea', 'https://noblepanacea.com/en-eu', U, null],
  ['affiliateport', '1912', 'Govee', 'https://eu.govee.com/', EL, null],
  ['affiliateport', '1827', 'carVertical', 'https://www.carvertical.com/pl', 'motoryzacja', null],
  ['affiliateport', '1826', 'Joom', 'https://www.joom.com/pl', 'pozostale', null],
  ['affiliateport', '1785', '4stamp', 'https://www.4stamp.eu/', 'biuro-i-papiernicze', null],
  ['affiliateport', '1740', 'Diesel', 'https://diesel.com/', M, null],
  ['affiliateport', '1736', 'LEGO', 'https://www.lego.com/pl-pl/', 'dziecko', null],
  ['affiliateport', '1610', 'Travelking', 'https://travelking.pl/', T, null],
  ['affiliateport', '1490', 'Suunto', 'https://www.suunto.com/pl-pl/', S, null],
  ['affiliateport', '2002', 'EKOUAER', 'https://ekouaer.com/', 'bielizna', null],
];
const ehub = new Map((JSON.parse(readFileSync(new URL('../tmp/ehub-all.json', import.meta.url), 'utf8')) as Array<{ id: string; defaultLink: string }>).map((c) => [c.id, c.defaultLink]));
const partner = env.AFFILIATEPORT_PARTNER_ID ?? '5453';
const host = (u: string) => new URL(u).host.replace(/^www[0-9]?\./, '');

const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const cats = new Map((await db.all<{ id: number; slug: string }>("SELECT id, slug FROM categories WHERE market = 'pl'")).map((c) => [c.slug, c.id]));
const accounts = new Map<string, number>();
for (const n of ['ehub', 'affiliateport']) {
  const a = await db.first<{ id: number }>('SELECT id FROM network_accounts WHERE network_id = ? ORDER BY id LIMIT 1', [n]);
  if (!a) throw new Error(`no network account for ${n}`);
  accounts.set(n, a.id);
}
let done = 0;
for (const [net, ext, name, home, cat, exSlug] of ROWS) {
  if (isBlockedBrand(name, home)) { console.log(`- ${name}: brand opted out (blocked-brands.ts), skipped`); continue; }
  const click = net === 'ehub' ? ehub.get(ext) : `https://tracking.affiliateport.eu/click?o=${ext}&a=${partner}`;
  if (!click) { console.log(`! ${name}: no tracking link`); continue; }
  const deep = net === 'ehub' && /click\.php\?/.test(click) ? `${click}&desturl={url}` : null;
  const slug = exSlug ?? slugify(name);
  const dom = host(home);
  const st = await db.first<{ id: number; slug: string; status: string; locked_fields: string | null }>(
    "SELECT id, slug, status, locked_fields FROM stores WHERE market = 'pl' AND (slug = ? OR domain = ? OR domain = ?) ORDER BY slug = ? DESC LIMIT 1", [slug, dom, `www.${dom}`, slug]);
  console.log(`${apply ? '+' : '·'} ${net.padEnd(13)} ${name.padEnd(26)} ${st ? `${st.slug} (${st.status})` : 'NEW'} → ${home}${deep ? ' | deeplink' : ''}`);
  if (!apply) continue;
  let id = st?.id;
  if (!st) {
    const key = slugify(dom.replace(/\.[a-z]{2,4}$/, '').split('.').pop() ?? dom);
    await db.run('INSERT OR IGNORE INTO brands (name, slug, root_domain, created_at, updated_at) VALUES (?,?,?,?,?)', [name, key, key, now, now]);
    await db.run("INSERT INTO stores (market, brand_id, slug, name, domain, homepage_url, kind, status, search_norm, created_at, updated_at, published_at) VALUES ('pl', (SELECT id FROM brands WHERE root_domain = ?), ?, ?, ?, ?, 'eshop', 'published', ?, ?, ?, ?) ON CONFLICT (market, slug) DO NOTHING", [key, slug, name, dom, home, normalize(name), now, now, now]);
    id = (await db.first<{ id: number }>("SELECT id FROM stores WHERE market = 'pl' AND slug = ?", [slug]))!.id;
    const cid = cats.get(cat);
    if (cid) await db.run('INSERT OR IGNORE INTO store_categories (store_id, category_id) VALUES (?, ?)', [id, cid]);
  }
  await db.run(
    "INSERT INTO campaigns (network_id, account_id, market, external_id, name, web_url, country, approval_status, coupon_allowed, store_id, tracking_url, deeplink_template, priority, fetched_at, updated_at) VALUES (?, ?, 'pl', ?, ?, ?, 'PL', 'approved', 'unknown', ?, ?, ?, 5, ?, ?) ON CONFLICT (network_id, account_id, market, external_id) DO UPDATE SET store_id = excluded.store_id, tracking_url = excluded.tracking_url, deeplink_template = excluded.deeplink_template, web_url = excluded.web_url, country = 'PL', approval_status = 'approved', updated_at = excluded.updated_at",
    [net, accounts.get(net)!, ext, name, home, id!, click, deep, now, now],
  );
  const camp = (await db.first<{ id: number }>("SELECT id FROM campaigns WHERE network_id = ? AND market = 'pl' AND external_id = ?", [net, ext]))!.id;
  // keep an existing store's own homepage/name; only bind the campaign and publish
  await db.run("UPDATE stores SET preferred_campaign_id = ?, status = 'published', published_at = COALESCE(published_at, ?), updated_at = ? WHERE id = ?", [camp, now, now, id!]);
  await db.run("INSERT INTO audit_log (at, actor, action, entity, entity_id, market, diff_json) VALUES (?, 'add-network-pl-stores', 'store.publish', 'stores', ?, 'pl', ?)", [now, String(id), JSON.stringify({ network: net, external_id: ext })]);
  done++;
}
if (apply && done) await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
console.log(apply ? `APPLIED ${done}` : `DRY RUN ${ROWS.length}`);
