/**
 * CJ advertisers we are JOINED with (rabatmat.pl PID) whose link-search returns links to a Polish storefront (7. 11. 2026 audit:
 * tmp/cj-joined-pl-links.json). The CJ catalog import only picks advertisers with ".pl"/"PL" in the name, so these were missing or
 * stuck in review with their .cz homepage. For each: pick a joined text link to the PL host (deep linking allowed → deeplink template),
 * upsert the campaign (external_id = advertiser id, approved), attach to the existing PL store (by domain/slug) or create it,
 * switch homepage to the PL storefront, lock homepage/domain against the catalog import and publish.
 *   tsx scripts/add-cj-pl-joined.ts --target production [--apply] [--only 7174533]
 */
import { readFileSync } from 'node:fs';
import { normalize, slugify } from '../src/lib/core/text';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
const env = Object.fromEntries(['.kuponmat-credentials.env', '.rabatmat-pl-credentials.env'].flatMap((f) => readFileSync(`/home/kenny/ai/credentials/${f}`, 'utf8').split('\n')).map((l) => /^([A-Z0-9_]+)=(.*)$/.exec(l.trim())).filter((m): m is RegExpExecArray => !!m).map((m) => [m[1]!, m[2]!.replace(/^["']|["']$/g, '')]));

// [advertiser id, store name, PL homepage, category slug for new stores (scripts/data/categories.ts), existing slug]
// TODO: fill with CJ joined advertisers that have a Polish storefront (audit with CJ advertiser-lookup, joined, once the rabatmat.pl PID exists).
const LIST: Array<[string, string, string, string | null, string | null]> = [];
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
