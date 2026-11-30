/**
 * Directory entries for the big Polish electronics / tech e-shops that no connected network carries yet
 * (Awin / Tradedoubler / Ceneo not connected). Brand + published store with the plain shop URL, NO affiliate campaign
 * (the CTA goes to the shop, no tracking claimed). When a network adds one of them, the import attaches its campaign to the
 * store by domain, so nothing here needs to change.
 *   tsx scripts/add-pl-tech-stores.ts --target production [--apply]
 */
import { normalize, slugify } from '../src/lib/core/text';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');

const EL = 'elektronika-i-agd';
const PH = 'telefony-tablety-i-foto';
// [name, root key, domain, homepage, category]
const SHOPS: Array<[string, string, string, string, string]> = [
  ['x-kom', 'x-kom', 'x-kom.pl', 'https://www.x-kom.pl/', EL],
  ['Morele.net', 'morele', 'morele.net', 'https://www.morele.net/', EL],
  ['Komputronik', 'komputronik', 'komputronik.pl', 'https://www.komputronik.pl/', EL],
  ['RTV Euro AGD', 'euro', 'euro.com.pl', 'https://www.euro.com.pl/', EL],
  ['Media Expert', 'mediaexpert', 'mediaexpert.pl', 'https://www.mediaexpert.pl/', EL],
  ['MediaMarkt', 'mediamarkt', 'mediamarkt.pl', 'https://mediamarkt.pl/', EL],
  ['Neonet', 'neonet', 'neonet.pl', 'https://www.neonet.pl/', EL],
  ['OleOle!', 'oleole', 'oleole.pl', 'https://www.oleole.pl/', EL],
  ['Avans', 'avans', 'avans.pl', 'https://avans.pl/', EL],
  ['Electro.pl', 'electro', 'electro.pl', 'https://www.electro.pl/', EL],
  ['Vobis', 'vobis', 'vobis.pl', 'https://vobis.pl/', EL],
  ['Proline', 'proline', 'proline.pl', 'https://proline.pl/', EL],
  ['Cyfrowe.pl', 'cyfrowe', 'cyfrowe.pl', 'https://www.cyfrowe.pl/', PH],
  ['Allegro', 'allegro', 'allegro.pl', 'https://allegro.pl/', EL],
  ['Empik', 'empik', 'empik.com', 'https://www.empik.com/', 'ksiazki-filmy-i-gry'],
  ['AliExpress', 'aliexpress', 'aliexpress.com', 'https://pl.aliexpress.com/', EL],
  ['Samsung', 'samsung', 'samsung.com', 'https://www.samsung.com/pl/', PH],
  ['Xiaomi', 'xiaomi', 'mi.com', 'https://www.mi.com/pl/', PH],
  ['Huawei', 'huawei', 'huawei.com', 'https://consumer.huawei.com/pl/', PH],
  ['Apple', 'apple', 'apple.com', 'https://www.apple.com/pl/', PH],
  ['Lenovo', 'lenovo', 'lenovo.com', 'https://www.lenovo.com/pl/pl/', EL],
  ['HP', 'hp', 'hp.com', 'https://www.hp.com/pl-pl/', EL],
  ['Dell', 'dell', 'dell.com', 'https://www.dell.com/pl-pl', EL],
  ['Sferis', 'sferis', 'sferis.pl', 'https://www.sferis.pl/', EL],
];

const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const cats = new Map((await db.all<{ id: number; slug: string }>("SELECT id, slug FROM categories WHERE market = 'pl'")).map((c) => [c.slug, c.id]));
let n = 0;
for (const [name, key, domain, home, cat] of SHOPS) {
  const slug = slugify(name);
  const exists = await db.first<{ id: number }>("SELECT s.id FROM stores s LEFT JOIN brands b ON b.id = s.brand_id WHERE s.market = 'pl' AND (s.slug = ? OR s.domain = ? OR b.root_domain = ?)", [slug, domain, key]);
  if (exists) { console.log(`= ${name} exists (#${exists.id})`); continue; }
  console.log(`${apply ? '+' : '·'} ${name} ${home}`);
  if (!apply) continue;
  await db.run('INSERT OR IGNORE INTO brands (name, slug, root_domain, created_at, updated_at) VALUES (?,?,?,?,?)', [name, slugify(key), key, now, now]);
  await db.run("INSERT INTO stores (market, brand_id, slug, name, domain, homepage_url, kind, status, search_norm, created_at, updated_at, published_at) VALUES ('pl', (SELECT id FROM brands WHERE root_domain = ?), ?, ?, ?, ?, 'eshop', 'published', ?, ?, ?, ?)", [key, slug, name, domain, home, normalize(name), now, now, now]);
  const sid = (await db.first<{ id: number }>("SELECT id FROM stores WHERE market = 'pl' AND slug = ?", [slug]))!.id;
  const cid = cats.get(cat);
  if (cid) await db.run('INSERT OR IGNORE INTO store_categories (store_id, category_id) VALUES (?, ?)', [sid, cid]);
  n++;
}
if (apply && n) await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
console.log(apply ? `APPLIED ${n}` : 'DRY RUN');
