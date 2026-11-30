/**
 * Literal facts from a shop's own homepage ("Darmowa dostawa od 199 zł", "rabaty do 30 %") for published PL stores with < 2 offers.
 * Stored as manual deals in `review` (never published here): the editor checks the cited sentence, then publishes.
 * Polite: robots.txt respected, 1 page per shop, ≥ 1 s between requests, no redirect to private hosts, no bot-wall bypassing.
 *   tsx scripts/site-facts.ts --target production            dry run (prints the sentences found)
 *   tsx scripts/site-facts.ts --target production --apply    insert as review
 *   … --publish   additionally publish the site-facts offers (editor decision: every shop gets ≥ 1 real offer); shops without an
 *                 approved campaign get a plain, non-affiliate link (link_status = non_affiliate_intentional)
 */
import { normalize } from '../src/lib/core/text';
import { buildDeeplink, isSafeOutboundUrl } from '../src/lib/core/affiliate';
import { decideOffer } from '../src/lib/admin/save';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
const publish = argv.includes('--publish');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
const UA = 'Mozilla/5.0 (compatible; RabatmatPL-facts/1.0; +https://rabatmat.pl/)';

async function get(url: string, hops = 3): Promise<string | null> {
  for (let i = 0; i <= hops; i++) {
    if (!isSafeOutboundUrl(url)) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'pl', accept: 'text/html,text/plain' }, redirect: 'manual', signal: ctrl.signal });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        url = new URL(res.headers.get('location')!, url).toString();
        continue;
      }
      if (!res.ok || !/text\/(html|plain)/i.test(res.headers.get('content-type') ?? '')) return null;
      return new TextDecoder().decode((await res.arrayBuffer()).slice(0, 600_000));
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function robotsAllows(origin: string): Promise<boolean> {
  const txt = await get(`${origin}/robots.txt`);
  if (!txt) return true;
  let star = false;
  for (const line of txt.split(/\r?\n/)) {
    const l = line.replace(/#.*/, '').trim();
    if (/^user-agent:/i.test(l)) star = /:\s*\*$/.test(l);
    else if (star && /^disallow:\s*\/\s*$/i.test(l)) return false;
  }
  return true;
}

const text = (html: string) => html.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&euro;/g, '€').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

type Fact = { kind: 'shipping' | 'percent'; sentence: string; value: number; upTo?: boolean };
function facts(t: string): Fact[] {
  const out: Fact[] = [];
  const ship = /(dostaw\w*|przesy[łl]k\w*|wysy[łl]k\w*)[^.!?|]{0,30}?(darmow\w*|bezp[łl]atn\w*|gratis|za darmo)[^.!?|]{0,25}?(od|powyżej|powyzej|przy zakupach od|przy zamówieniu od)\s+(\d{1,4}(?:[.,]\d{1,2})?)\s*(zł|zl|pln)/i.exec(t) ?? /(darmow\w*|bezp[łl]atn\w*)\s+(dostaw\w*|przesy[łl]k\w*)[^.!?|]{0,40}?(od|powyżej|powyzej)\s+(\d{1,4}(?:[.,]\d{1,2})?)\s*(zł|zl|pln)/i.exec(t);
  if (ship) {
    const nums = ship.filter((p) => p && /^\d/.test(p));
    const v = Number(nums[0]!.replace(',', '.'));
    if (v >= 10 && v <= 500) out.push({ kind: 'shipping', sentence: ship[0].trim(), value: v });
  }
  const pct = /(rabat\w*|wyprzeda\w*|promocj\w*|przecen\w*)[^.!?|]{0,25}?(nawet\s+do|do|nawet)?\s*-?(\d{1,2})\s?%/i.exec(t);
  // only "do X %" banners: a bare "Rabat 5 %" is usually one product or a registration bonus
  if (pct && /nawet|do/i.test(pct[2] ?? '')) {
    const v = Number(pct[3]);
    if (v >= 10 && v <= 80) out.push({ kind: 'percent', sentence: pct[0].trim(), value: v, upTo: /nawet|do/i.test(pct[2] ?? '') });
  }
  return out;
}

const decodeEnt = (x: string) => x.replace(/&amp;/g, '&').replace(/&#0*38;/g, '&');
function anchors(html: string, base: string): Array<{ url: string; label: string }> {
  const host = new URL(base).host;
  const out: Array<{ url: string; label: string }> = [];
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    try {
      const u = new URL(decodeEnt(m[1]!), base);
      if (u.host === host && /^https?:$/.test(u.protocol) && u.pathname.length > 1) out.push({ url: u.toString(), label: text(m[2]!).slice(0, 60) });
    } catch {
      /* skip */
    }
  }
  return out;
}
const SHIP_PAGE = /(dostaw|wysylk|wysyłk|przesylk|przesyłk|platnos|płatnoś)/i;
const SALE_PAGE = /(promocj|wyprzeda|przecen|rabat|outlet|black-?friday|sale|clearance)/i;

const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const stores = await db.all<{ id: number; name: string; homepage_url: string | null; cid: number | null; tracking_url: string | null; deeplink_template: string | null; offers: number }>(
  `SELECT s.id, s.name, s.homepage_url, c.id AS cid, c.tracking_url, c.deeplink_template,
     (SELECT COUNT(*) FROM offers o WHERE o.store_id = s.id AND o.market = 'pl' AND o.publish_status = 'published' AND (o.ends_at IS NULL OR o.ends_at > ?)) AS offers
   FROM stores s LEFT JOIN campaigns c ON c.store_id = s.id AND c.approval_status = 'approved' AND c.coupon_allowed != 'no' AND (c.tracking_url IS NOT NULL OR c.deeplink_template IS NOT NULL)
   WHERE s.market = 'pl' AND s.status = 'published' AND s.homepage_url IS NOT NULL AND (s.restricted_reason IS NULL OR s.restricted_reason = 'treści dla dorosłych')
   GROUP BY s.id HAVING offers < 1 ORDER BY s.name`,
  [now],
);
console.log(`${stores.length} published stores without a live offer`);
let found = 0;
const stmts: Array<{ sql: string; params: Array<string | number | null> }> = [];
for (const s of stores) {
  await new Promise((r) => setTimeout(r, 1000));
  let origin: string;
  try {
    origin = new URL(s.homepage_url!).origin;
  } catch {
    continue;
  }
  if (!(await robotsAllows(origin))) {
    console.log(`- ${s.name}: robots.txt disallows`);
    continue;
  }
  const html = await get(s.homepage_url!);
  if (!html) {
    console.log(`- ${s.name}: page not readable`);
    continue;
  }
  let fs = facts(text(html));
  let saleUrl: string | null = null;
  if (!fs.length) {
    const links = anchors(html, s.homepage_url!);
    // 2nd chance: the shop's own shipping / payment page often states the free-shipping threshold
    for (const l of links.filter((l) => SHIP_PAGE.test(l.url) || SHIP_PAGE.test(l.label)).slice(0, 2)) {
      await new Promise((r) => setTimeout(r, 1000));
      const ph = await get(l.url);
      if (ph) fs = facts(text(ph));
      if (fs.length) break;
    }
    // 3rd: a real sale / outlet section exists on the site → point to it without claiming any discount value
    if (!fs.length) {
      const sale = links.find((l) => SALE_PAGE.test(l.url) || SALE_PAGE.test(l.label));
      if (sale) saleUrl = sale.url;
    }
  }
  if (!fs.length && !saleUrl) {
    console.log(`- ${s.name}: nothing literal found`);
    continue;
  }
  if (saleUrl) {
    const dest = saleUrl;
    const affSale = s.deeplink_template ? buildDeeplink(s.deeplink_template, dest) : s.tracking_url;
    const title = `Sekcja promocji ${s.name}`;
    const description = `Sklep ma na swojej stronie osobną sekcję z promocjami i wyprzedażą. Aktualne rabaty i ich wysokość znajdziesz bezpośrednio tam (${new URL(dest).host}).`;
    found++;
    console.log(`+ ${s.name}: ${title}  ←  ${dest}`);
    stmts.push({
      sql: `INSERT INTO offers (market, store_id, source, campaign_id, dedup_key, type, title, description, discount_kind, target_url, affiliate_url, link_status, publish_status, market_status, market_evidence, verify_status, verify_note, search_norm, created_at, updated_at)
            VALUES ('pl', ?, 'manual', ?, ?, 'deal', ?, ?, 'other', ?, ?, ?, 'review', 'confirmed', ?, 'unverified', 'Link do sekcji promocji sklepu', ?, ?, ?) ON CONFLICT (dedup_key) DO NOTHING`,
      params: [s.id, s.cid, `manual:site-facts:${s.id}:sale`, title, description, dest, affSale, affSale ? 'affiliate' : 'non_affiliate_intentional', JSON.stringify(['site-facts: sekcja promocji na stronie .pl sklepu']), normalize(`${title} ${s.name}`), now, now],
    });
    continue;
  }
  const aff = s.deeplink_template ? buildDeeplink(s.deeplink_template, s.homepage_url!) : s.tracking_url;
  const linkStatus = aff ? 'affiliate' : 'non_affiliate_intentional';
  for (const f of fs) {
    if (stmts.some((x) => x.params[0] === s.id)) break; // one offer per shop is enough; shipping facts come first
    const title = f.kind === 'shipping' ? `Darmowa dostawa przy zakupach od ${String(f.value).replace('.', ',')} zł` : `${f.upTo ? 'Rabaty do ' : 'Rabaty '}${f.value} % na wybrane produkty`;
    const description = `Według strony sklepu: „${f.sentence.slice(0, 160)}”. Warunki sprawdź bezpośrednio w sklepie.`;
    found++;
    console.log(`+ ${s.name}: ${title}  ←  "${f.sentence.slice(0, 120)}"`);
    stmts.push({
      sql: `INSERT INTO offers (market, store_id, source, campaign_id, dedup_key, type, title, description, discount_kind, discount_value, currency, min_order_minor, target_url, affiliate_url, link_status, publish_status, market_status, market_evidence, verify_status, verify_note, search_norm, created_at, updated_at)
            VALUES ('pl', ?, 'manual', ?, ?, 'deal', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'review', 'confirmed', ?, 'unverified', 'Informacja ze strony sklepu, czeka na kontrolę redaktora', ?, ?, ?) ON CONFLICT (dedup_key) DO NOTHING`,
      params: [s.id, s.cid, `manual:site-facts:${s.id}:${f.kind}`, title, description, f.kind === 'shipping' ? 'free_shipping' : 'percent', f.kind === 'percent' ? f.value * 100 : null, f.kind === 'shipping' ? 'PLN' : null, f.kind === 'shipping' ? Math.round(f.value * 100) : null, s.homepage_url, aff, linkStatus, JSON.stringify(['site-facts: strona .pl sklepu, tekst po polsku']), normalize(`${title} ${s.name}`), now, now],
    });
  }
}
if (apply && stmts.length) {
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
}
if (apply && publish) {
  const pend = await db.all<{ id: number }>("SELECT id FROM offers WHERE market = 'pl' AND dedup_key LIKE 'manual:site-facts:%' AND publish_status = 'review'");
  let okN = 0;
  for (const o of pend) if ((await decideOffer(db, o.id, 'publish', true, { actor: 'site-facts', market: 'pl', now })).ok) okN++;
  console.log(`published ${okN}/${pend.length} site-facts offers`);
}
console.log(`${apply ? 'APPLIED' : 'DRY RUN'} ${target}: ${found} facts for review`);
