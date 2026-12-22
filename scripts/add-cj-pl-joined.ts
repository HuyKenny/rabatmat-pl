/**
 * CJ advertisers we are JOINED with (rabatmat.pl PID) whose link-search returns links to a Polish storefront (7. 11. 2026 audit:
 * tmp/cj-joined-pl-links.json). The CJ catalog import only picks advertisers with ".pl"/"PL" in the name, so these were missing or
 * stuck in review with their .cz homepage. For each: pick a joined text link to the PL host (deep linking allowed → deeplink template),
 * upsert the campaign (external_id = advertiser id, approved), attach to the existing PL store (by domain/slug) or create it,
 * switch homepage to the PL storefront, lock homepage/domain against the catalog import and publish.
 *   tsx scripts/add-cj-pl-joined.ts --target production [--apply] [--only 7174533]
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

// [advertiser id, store name, PL homepage, category slug for new stores (scripts/data/categories.ts), existing slug]
// Audit 30. 11. 2026 (tmp/cj-audit.py, 286 joined programs, link-search with the rabatmat.pl PID): programs with a Polish storefront.
const Z = 'zdrowa-zywnosc-i-suplementy', U = 'zdrowie-i-uroda', M = 'moda-damska-i-meska', O = 'obuwie', S = 'sport-i-turystyka', T = 'podroze-i-noclegi', D = 'dom-i-ogrod', K = 'dziecko';
const LIST: Array<[string, string, string, string | null, string | null]> = [
  ['5554901', "Nature's Finest", 'https://www.naturesfinest.pl/', Z, null],
  ['5823422', 'Dedra', 'https://www.mojadedra.pl/', U, 'dedra-cz'],
  ['5402439', 'Factcool', 'https://pl.factcool.com/', M, 'factcool'],
  ['5177969', 'Sportisimo', 'https://www.sportisimo.pl/', S, null],
  ['5421525', 'Libristo', 'https://www.libristo.pl/', 'ksiazki-filmy-i-gry', null],
  ['5320945', 'Expondo', 'https://www.expondo.pl/', 'narzedzia-i-budownictwo', 'expondo-gmbh'],
  ['5938081', 'Nedeto', 'https://www.nedeto.pl/', 'moda-i-obuwie', null],
  ['6294181', 'Pomoce rehabilitacyjne', 'https://www.pomocerehabilitacyjne.pl/', U, 'rehabilitacnipomucky'],
  ['6404612', 'Swimaholic', 'https://www.swimaholic.pl/', S, null],
  ['6298382', 'Picasee', 'https://www.picasee.pl/', 'telefony-tablety-i-foto', 'picasee'],
  ['6223563', 'goNET', 'https://www.gonet.tv/pl/', 'pozostale', 'lepsi'],
  ['7474250', 'Brainmarket', 'https://www.brainmarket.pl/', Z, 'brainmarket'],
  ['7414835', 'Worldee', 'https://www.worldee.com/pl', T, null],
  ['6848834', 'Lucky2Go', 'https://pl.lucky2go.com/', T, null],
  ['6256015', 'Lelosi', 'https://lelosi.pl/', M, 'lelosi'],
  ['6358042', 'Sanitino', 'https://www.sanitino.pl/', D, null],
  ['6260137', 'The Streets', 'https://thestreets.pl/', O, null],
  ['7424533', 'Bruderland', 'https://www.bruderland.pl/', K, null],
  ['6511227', 'Vitapur', 'https://vitapur-home.pl/', D, null],
  ['6896932', 'Golden Tree', 'https://www.goldentree.pl/', Z, null],
  ['6659563', 'Shape n Barefoot', 'https://www.shapenbarefoot.com/pl', O, null],
  ['7787127', 'Muscle Supplements', 'https://musclesupplements.eu/pl', Z, null],
  ['7692699', 'Ecosupplements', 'https://ecosupplements.pl/', Z, 'ecosupplements'],
  ['7643241', 'Puella', 'https://www.puellazapachy.pl/', D, null],
  ['7702047', 'Dermacol', 'https://www.dermacol.pl/', U, 'dermacol'],
  ['7129976', 'TOUS', 'https://www.tous.com/pl-pl/', 'dodatki-zegarki-i-bizuteria', 'tous-es'],
  ['7133039', 'Byrokko', 'https://www.byrokko.com/poland', U, 'byrokko-world'],
  ['7138001', 'Heliumking', 'https://www.heliumking.pl/', 'kwiaty-i-prezenty', null],
  ['6100840', 'eSky', 'https://www.esky.pl/', T, null],
  ['7149746', 'Diablochairs', 'https://diablochairs.com/', 'meble-i-wyposazenie-wnetrz', null],
  ['4851178', 'Kytary', 'https://kytary.pl/', 'pozostale', 'kytary'],
  ['7174533', 'Dedoles', 'https://www.dedoles.pl/', M, null],
  ['6130482', 'Leo Express', 'https://www.leoexpress.com/pl', T, 'leo-express'],
  ['7195567', 'lastminute.com', 'https://pl.lastminute.com/', T, 'lastminute-com-int'],
  ['5096493', 'Booking.com', 'https://www.booking.com/index.pl.html', T, null],
  ['8046993', 'Lubiwood', 'https://lubiwood.com/pl/', K, 'lubiwood-world'],
  // joined 1. 12. 2026 (new vs. the 30. 11. audit); Petkarma CJ 5166171 is skipped — the store already runs on its approved AffiliatePort campaign
  ['4902089', 'Bonami', 'https://www.bonami.pl/', D, 'bonami'],
  ['4496922', 'Footshop', 'https://www.footshop.pl/pl/', O, 'footshop'],
];
const host = (u: string) => new URL(u).host.replace(/^www[0-9]?\./, '');

async function plLink(adv: string, plHost: string): Promise<{ click: string; deep: boolean; dest: string } | null> {
  const p = new URLSearchParams({ 'website-id': env.CJ_WEBSITE_ID_PL!, 'advertiser-ids': adv, 'records-per-page': '100' });
  const x = await (await fetch(`https://link-search.api.cj.com/v2/link-search?${p}`, { headers: { authorization: `Bearer ${env.CJ_API_KEY}` } })).text();
  const links = [...x.matchAll(/<link>([\s\S]*?)<\/link>/g)].map((m) => {
    const g = (t: string) => new RegExp(`<${t}>([\\s\\S]*?)</${t}>`).exec(m[1]!)?.[1]?.trim() ?? '';
    return { click: g('clickUrl').replace(/&amp;/g, '&'), deep: g('allow-deep-linking') === 'true', dest: g('destination').replace(/&amp;/g, '&'), type: g('link-type'), rel: g('relationship-status') };
  });
  const ok = links.filter((l) => l.rel === 'joined' && l.click && l.dest && (() => { try { return host(l.dest) === plHost; } catch { return false; } })());
  ok.sort((a, b) => Number(b.deep) - Number(a.deep) || Number(b.type === 'Text Link') - Number(a.type === 'Text Link') || a.dest.length - b.dest.length);
  return ok[0] ?? null;
}

const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const cats = new Map((await db.all<{ id: number; slug: string }>("SELECT id, slug FROM categories WHERE market = 'pl'")).map((c) => [c.slug, c.id]));
let done = 0;
// --only <advertiserId>[,<id>…]: handle just those advertisers (new joins) instead of re-upserting the whole list
const only = argv.includes('--only') ? new Set((argv[argv.indexOf('--only') + 1] ?? '').split(',')) : null;
for (const [adv, name, home, cat, slug] of LIST) {
  if (only && !only.has(adv)) continue;
  if (isBlockedBrand(name, home)) { console.log(`- ${name}: brand opted out (blocked-brands.ts), skipped`); continue; }
  const plHost = host(home);
  const link = await plLink(adv, plHost);
  await new Promise((r) => setTimeout(r, 500));
  if (!link) { console.log(`! ${name}: no joined link to ${plHost} — skipped`); continue; }
  let st = await db.first<{ id: number; slug: string; status: string; locked_fields: string | null }>(
    `SELECT id, slug, status, locked_fields FROM stores WHERE market = 'pl' AND (slug = ? OR domain = ? OR domain = ?) ORDER BY slug = ? DESC LIMIT 1`, [slug ?? slugify(name), plHost, `www.${plHost}`, slug ?? slugify(name)]);
  console.log(`${apply ? '+' : '·'} ${name.padEnd(22)} ${st ? `${st.slug} (${st.status})` : 'NEW'} → ${home} | ${link.deep ? 'deeplink' : 'fixed link'} ${link.dest.slice(0, 50)}`);
  if (!apply) continue;
  if (!st) {
    const key = plHost.replace(/\.[a-z]{2,4}$/, '').split('.').pop() ?? plHost;
    await db.run('INSERT OR IGNORE INTO brands (name, slug, root_domain, created_at, updated_at) VALUES (?,?,?,?,?)', [name, slugify(key), key, now, now]);
    await db.run("INSERT INTO stores (market, brand_id, slug, name, domain, homepage_url, kind, status, search_norm, created_at, updated_at, published_at) VALUES ('pl', (SELECT id FROM brands WHERE root_domain = ?), ?, ?, ?, ?, 'eshop', 'review', ?, ?, ?, NULL) ON CONFLICT (market, slug) DO NOTHING", [key, slugify(name), name, plHost, home, normalize(name), now, now]);
    st = (await db.first<{ id: number; slug: string; status: string; locked_fields: string | null }>("SELECT id, slug, status, locked_fields FROM stores WHERE market = 'pl' AND slug = ?", [slugify(name)]))!;
    if (cat && cats.has(cat)) await db.run('INSERT OR IGNORE INTO store_categories (store_id, category_id) VALUES (?, ?)', [st.id, cats.get(cat)!]);
  }
  const tpl = link.deep ? `${link.click.split('?')[0]}?url={url}` : null;
  const track = link.deep ? `${link.click.split('?')[0]}?url=${encodeURIComponent(home)}` : link.click;
  await db.run(
    "INSERT INTO campaigns (network_id, account_id, market, external_id, name, web_url, country, approval_status, coupon_allowed, store_id, tracking_url, deeplink_template, priority, fetched_at, updated_at) VALUES ('cj', 2, 'pl', ?, ?, ?, 'PL', 'approved', 'unknown', ?, ?, ?, 5, ?, ?) ON CONFLICT (network_id, account_id, market, external_id) DO UPDATE SET store_id = excluded.store_id, tracking_url = excluded.tracking_url, deeplink_template = excluded.deeplink_template, web_url = excluded.web_url, country = 'PL', approval_status = 'approved', updated_at = excluded.updated_at",
    [adv, name, home, st.id, track, tpl, now, now],
  );
  const camp = (await db.first<{ id: number }>("SELECT id FROM campaigns WHERE network_id = 'cj' AND market = 'pl' AND external_id = ?", [adv]))!.id;
  const locked = new Set<string>(JSON.parse(st.locked_fields || '[]') as string[]);
  for (const f of ['homepage_url', 'domain', 'status', 'name']) locked.add(f);
  await db.run("UPDATE stores SET name = ?, homepage_url = ?, domain = ?, preferred_campaign_id = ?, status = 'published', published_at = COALESCE(published_at, ?), locked_fields = ?, search_norm = ?, updated_at = ? WHERE id = ?",
    [name, home, plHost, camp, now, JSON.stringify([...locked]), normalize(name), now, st.id]);
  await db.run("INSERT INTO audit_log (at, actor, action, entity, entity_id, market, diff_json) VALUES (?, 'add-cj-pl-joined', 'store.publish', 'stores', ?, 'pl', ?)", [now, String(st.id), JSON.stringify({ status: [st.status, 'published'], cj_advertiser: adv, sk_link: link.dest })]);
  done++;
}
if (apply && done) await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
console.log(`${apply ? 'APPLIED' : 'DRY RUN'} ${apply ? done : LIST.length}`);
