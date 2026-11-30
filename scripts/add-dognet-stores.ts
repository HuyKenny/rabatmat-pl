/**
 * (16. 10. 2026, v2: the editor says these three have their OWN referral links, the same as on kuponmat.cz — those are used now (network 'own',
 * links in credentials: KSK_REFERRAL_*); the Dognet base stays unused for them.)
 * Bolt, DEGIRO and Revolut (kuponmat.cz has them as stores) → rabatmat.pl with the Dognet deeplink base supplied by the editor
 * (credentials/.rabatmat-pl-credentials.env: DOGNET_DEEPLINK_BASE_BOLT_DEGIRO_REVOLUT = https://go.dognet.com/?chid=…&url={url}).
 * Creates brand + published store + an approved manual Dognet campaign (deeplink_template) so the store CTA is our affiliate link.
 * No CZ coupons are copied (they are CZ-specific); offers come from the Dognet import or site-facts.
 *   tsx scripts/add-dognet-stores.ts --target production [--apply]
 */
import { readFileSync } from 'node:fs';
import { buildDeeplink } from '../src/lib/core/affiliate';
import { normalize, slugify } from '../src/lib/core/text';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
const base = /^DOGNET_DEEPLINK_BASE_BOLT_DEGIRO_REVOLUT=(.+)$/m.exec(readFileSync('/home/kenny/ai/credentials/.rabatmat-pl-credentials.env', 'utf8'))?.[1]?.trim().replace(/^["']|["']$/g, '');
if (!base || !base.includes('{url}')) throw new Error('DOGNET_DEEPLINK_BASE_BOLT_DEGIRO_REVOLUT missing in credentials');
const SHOPS = [
  { name: 'Bolt', domain: 'bolt.eu', home: 'https://bolt.eu/sk-sk/', kind: 'service' },
  { name: 'DEGIRO', domain: 'degiro.com', home: 'https://www.degiro.com/', kind: 'finance' },
  { name: 'Revolut', domain: 'revolut.com', home: 'https://www.revolut.com/pl-PL/', kind: 'finance' },
  { name: 'Wolt', domain: 'wolt.com', home: 'https://wolt.com/sk/svk', kind: 'service' },
];
const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const account = (await db.first<{ id: number }>("SELECT id FROM network_accounts WHERE network_id = 'dognet' LIMIT 1"))!.id;
const cat = (await db.first<{ id: number }>("SELECT id FROM categories WHERE market = 'pl' AND slug = 'sluzby'"))?.id;
for (const x of SHOPS) {
  const slug = slugify(x.name);
  const key = x.domain.replace(/\.[a-z]{2,4}$/, '').split('.').pop()!;
  console.log(`${apply ? '+' : '·'} ${x.name} → ${buildDeeplink(base, x.home)}`);
  if (!apply) continue;
  await db.run('INSERT OR IGNORE INTO brands (name, slug, root_domain, created_at, updated_at) VALUES (?,?,?,?,?)', [x.name, slugify(key), key, now, now]);
  await db.run("INSERT INTO stores (market, brand_id, slug, name, domain, homepage_url, kind, status, search_norm, created_at, updated_at, published_at) VALUES ('pl', (SELECT id FROM brands WHERE root_domain = ?), ?, ?, ?, ?, ?, 'published', ?, ?, ?, ?) ON CONFLICT (market, slug) DO UPDATE SET homepage_url = excluded.homepage_url, status = 'published', kind = excluded.kind, published_at = COALESCE(stores.published_at, excluded.published_at)", [key, slug, x.name, x.domain, x.home, x.kind, normalize(x.name), now, now, now]);
  const sid = (await db.first<{ id: number }>("SELECT id FROM stores WHERE market = 'pl' AND slug = ?", [slug]))!.id;
  if (cat) await db.run('INSERT OR IGNORE INTO store_categories (store_id, category_id) VALUES (?, ?)', [sid, cat]);
  await db.run(
    "INSERT INTO campaigns (network_id, account_id, market, external_id, name, web_url, country, approval_status, coupon_allowed, store_id, tracking_url, deeplink_template, fetched_at, updated_at) VALUES ('dognet', ?, 'pl', ?, ?, ?, 'PL', 'approved', 'yes', ?, ?, ?, ?, ?) ON CONFLICT (network_id, account_id, market, external_id) DO UPDATE SET store_id = excluded.store_id, approval_status = 'approved', coupon_allowed = 'yes', tracking_url = excluded.tracking_url, deeplink_template = excluded.deeplink_template, updated_at = excluded.updated_at",
    [account, `manual-${slug}`, x.name, x.home, sid, buildDeeplink(base, x.home), base, now, now],
  );
}
if (apply) await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
console.log(apply ? 'APPLIED' : 'DRY RUN');
