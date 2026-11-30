/**
 * Directory entries for the brands people search most with "kod rabatowy" (Ahrefs PL gap, reports/rabatmat-pl/kw-gap-2026-12-01.md)
 * that no connected network carries yet. Brand + published store with the plain shop URL, NO affiliate campaign
 * (the CTA goes to the shop, no tracking claimed). When a network adds one of them, the import attaches its campaign to the
 * store by domain, so nothing here needs to change.
 *   tsx scripts/add-gap-stores.ts --target production [--apply]
 */
import { normalize, slugify } from '../src/lib/core/text';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');


const C = {
  moda: 'moda-i-obuwie', obuwie: 'obuwie', uroda: 'zdrowie-i-uroda', apteka: 'apteka-i-zdrowie', el: 'elektronika-i-agd',
  dom: 'dom-i-ogrod', mat: 'materace-i-sen', dz: 'dziecko', sport: 'sport-i-turystyka', moto: 'motoryzacja',
  jedz: 'jedzenie-i-napoje', pod: 'podroze-i-noclegi', gry: 'ksiazki-filmy-i-gry', prez: 'kwiaty-i-prezenty', dod: 'dodatki-zegarki-i-bizuteria',
  mebl: 'meble-i-wyposazenie-wnetrz', fin: 'finanse-i-uslugi', poz: 'pozostale',
};
// [name, root key, domain, homepage, category]
const SHOPS: Array<[string, string, string, string, string]> = [
  ['Zalando', 'zalando', 'zalando.pl', 'https://www.zalando.pl/', C.moda],
  ['Zalando Lounge', 'zalando-lounge', 'zalando-lounge.pl', 'https://www.zalando-lounge.pl/', C.moda],
  ['Notino', 'notino', 'notino.pl', 'https://www.notino.pl/', C.uroda],
  ['Amazon', 'amazon', 'amazon.pl', 'https://www.amazon.pl/', C.el],
  ['Reserved', 'reserved', 'reserved.com', 'https://www.reserved.com/pl/pl/', C.moda],
  ['Douglas', 'douglas', 'douglas.pl', 'https://www.douglas.pl/', C.uroda],
  ['Kuchnia Vikinga', 'kuchniavikinga', 'kuchniavikinga.pl', 'https://www.kuchniavikinga.pl/', C.jedz],
  ['Pyszne.pl', 'pyszne', 'pyszne.pl', 'https://www.pyszne.pl/', C.jedz],
  ['KFC', 'kfc', 'kfc.pl', 'https://kfc.pl/', C.jedz],
  ['Glovo', 'glovo', 'glovoapp.com', 'https://glovoapp.com/pl/', C.jedz],
  ['InPost', 'inpost', 'inpost.pl', 'https://inpost.pl/', C.poz],
  ['IKEA', 'ikea', 'ikea.com', 'https://www.ikea.com/pl/pl/', C.mebl],
  ['Sinsay', 'sinsay', 'sinsay.com', 'https://www.sinsay.com/pl/pl/', C.moda],
  ['Shein', 'shein', 'shein.com', 'https://pl.shein.com/', C.moda],
  ['Uber Eats', 'ubereats', 'ubereats.com', 'https://www.ubereats.com/pl', C.jedz],
  ['Maczfit', 'maczfit', 'maczfit.pl', 'https://www.maczfit.pl/', C.jedz],
  ['Super Prezenty', 'superprezenty', 'superprezenty.pl', 'https://superprezenty.pl/', C.prez],
  ['Pan Materac', 'panmaterac', 'panmaterac.pl', 'https://www.panmaterac.pl/', C.mat],
  ['Eneba', 'eneba', 'eneba.com', 'https://www.eneba.com/', C.gry],
  ['CCC', 'ccc', 'ccc.eu', 'https://ccc.eu/pl/', C.obuwie],
  ['Sportroom', 'sportroom', 'sportroom.pl', 'https://sportroom.pl/', C.sport],
  ['Smyk', 'smyk', 'smyk.com', 'https://www.smyk.com/', C.dz],
  ['Hebe', 'hebe', 'hebe.pl', 'https://www.hebe.pl/', C.uroda],
  ['Homla', 'homla', 'homla.pl', 'https://homla.pl/', C.dom],
  ['Adidas', 'adidas', 'adidas.pl', 'https://www.adidas.pl/', C.sport],
  ['H&M', 'hm', 'hm.com', 'https://www2.hm.com/pl_pl/', C.moda],
  ['Agoda', 'agoda', 'agoda.com', 'https://www.agoda.com/pl-pl/', C.pod],
  ['Erli', 'erli', 'erli.pl', 'https://erli.pl/', C.poz],
  ['Ochnik', 'ochnik', 'ochnik.com', 'https://ochnik.com/', C.dod],
  ['Oponeo', 'oponeo', 'oponeo.pl', 'https://www.oponeo.pl/', C.moto],
  ['Cocolita', 'cocolita', 'cocolita.pl', 'https://cocolita.pl/', C.moda],
  ['eZebra', 'ezebra', 'ezebra.pl', 'https://www.ezebra.pl/', C.dz],
  ['Wittchen', 'wittchen', 'wittchen.com', 'https://wittchen.com/', C.dod],
  ['Decathlon', 'decathlon', 'decathlon.pl', 'https://www.decathlon.pl/', C.sport],
  ['Temu', 'temu', 'temu.com', 'https://www.temu.com/pl', C.poz],
  ['Pandora', 'pandora', 'pandora.net', 'https://pl.pandora.net/', C.dod],
  ['Super-Pharm', 'superpharm', 'superpharm.pl', 'https://www.superpharm.pl/', C.apteka],
  ['Flaconi', 'flaconi', 'flaconi.pl', 'https://www.flaconi.pl/', C.uroda],
  ['Kinguin', 'kinguin', 'kinguin.net', 'https://www.kinguin.net/pl/', C.gry],
  ['SFD', 'sfd', 'sfd.pl', 'https://www.sfd.pl/', C.sport],
  ['G2A', 'g2a', 'g2a.com', 'https://www.g2a.com/pl/', C.gry],
  ['Helios', 'helios', 'helios.pl', 'https://www.helios.pl/', C.poz],
  ['Suntago', 'suntago', 'suntago.com', 'https://suntago.com/', C.pod],
  ['Lidl', 'lidl', 'lidl.pl', 'https://www.lidl.pl/', C.jedz],
  ['Ceneo', 'ceneo', 'ceneo.pl', 'https://www.ceneo.pl/', C.poz],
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
