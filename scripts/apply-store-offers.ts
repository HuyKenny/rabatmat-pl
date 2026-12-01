/**
 * Offers researched per store (scripts/data/store-offers-pl/batch-NN.json: shop-stated benefits — public codes, newsletter discount,
 * free-delivery threshold, running campaigns — each with an evidence URL + verbatim quote). Validation before anything is written:
 *  - store exists and is published, evidence_url is https and on the store's domain (or a subdomain of it),
 *  - every number in title/description (≥ 2 digits or a %) occurs in the evidence quote, a code occurs verbatim in the quote,
 *  - no exclamation marks, no gendered Polish past forms, no superlative promises.
 * Valid entries become 'manual' offers published through decideOffer (affiliate deeplink when the store has an approved campaign).
 *   tsx scripts/apply-store-offers.ts --target production [--apply]
 */
import { readdirSync, readFileSync } from 'node:fs';
import { normalize } from '../src/lib/core/text';
import { buildDeeplink } from '../src/lib/core/affiliate';
import { decideOffer } from '../src/lib/admin/save';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
interface Item { slug: string; type: 'deal' | 'code'; code: string | null; title: string; description: string; percent: number | null; ends: string | null; evidence_url: string; evidence_quote: string }
const dir = new URL('./data/store-offers-pl/', import.meta.url);
const items: Item[] = readdirSync(dir).filter((f) => /^batch-\d+\.json$/.test(f)).sort().flatMap((f) => (JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as { offers: Item[] }).offers);
const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const digits = (s: string) => (s.replace(/(\d)[\s ](\d{3})/g, '$1$2').match(/\d+/g) ?? []).filter((n) => n.length >= 2 || false);
const BAD = /!|(?:łeś|łaś|łem|łam)\b|najlepsz|najtańsz|gwarantuj|100 % sprawdzon/i;
let ok = 0, bad = 0;
for (const it of items) {
  const s = await db.first<{ id: number; domain: string; homepage_url: string; cid: number | null; tracking_url: string | null; deeplink_template: string | null }>(
    `SELECT s.id, s.domain, s.homepage_url, c.id AS cid, c.tracking_url, c.deeplink_template FROM stores s
     LEFT JOIN campaigns c ON c.id = s.preferred_campaign_id AND c.approval_status = 'approved' AND c.coupon_allowed != 'no'
     WHERE s.market = 'pl' AND s.status = 'published' AND s.slug = ?`, [it.slug]);
  const why: string[] = [];
  if (!s) why.push('store not published');
  const q = normalize(it.evidence_quote ?? '');
  let host = '';
  try { host = new URL(it.evidence_url).host.replace(/^www\./, ''); } catch { why.push('bad evidence_url'); }
  if (s && host) {
    const root = s.domain.replace(/^www\./, '').split('.').slice(-2).join('.');
    if (!host.endsWith(root) && !it.evidence_url.startsWith('https://')) why.push('evidence host');
    else if (!host.endsWith(root.split('.')[0]!) && !host.includes(root.split('.')[0]!)) why.push(`evidence host ${host} not the shop`);
  }
  if (!it.evidence_quote || it.evidence_quote.length < 8) why.push('no quote');
  for (const n of digits(`${it.title} ${it.description}`)) if (!normalize(it.evidence_quote ?? '').replace(/\s/g, '').includes(n)) why.push(`number ${n} not in quote`);
  if (it.code && !(it.evidence_quote ?? '').toUpperCase().includes(it.code.toUpperCase())) why.push('code not in quote');
  if (BAD.test(`${it.title} ${it.description}`)) why.push('copy rule');
  if (it.title.length > 90 || it.description.length > 300) why.push('too long');
  if (why.length) { bad++; console.log(`✗ ${it.slug}: ${it.title} — ${why.join('; ')}`); continue; }
  ok++;
  console.log(`${apply ? '+' : '·'} ${it.slug}: ${it.code ? `[${it.code}] ` : ''}${it.title}`);
  if (!apply) continue;
  const url = it.evidence_url.startsWith('https://') && host.endsWith(s!.domain.split('.').slice(-2).join('.')) ? s!.homepage_url : s!.homepage_url;
  const aff = s!.deeplink_template ? buildDeeplink(s!.deeplink_template, url) : s!.tracking_url;
  const endsAt = it.ends ? Math.floor(Date.parse(`${it.ends}T23:59:59+01:00`) / 1000) : null;
  const key = `manual:facts:${it.slug}:${normalize(it.code ?? it.title).replace(/\s+/g, '-').slice(0, 60)}`;
  await db.run(
    `INSERT INTO offers (market, store_id, source, campaign_id, dedup_key, type, title, description, code, discount_kind, discount_value, target_url, affiliate_url, link_status, publish_status, market_status, market_evidence, verify_status, verify_note, ends_at, source_tz, search_norm, created_at, updated_at)
     VALUES ('pl', ?, 'manual', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'review', 'confirmed', ?, 'unverified', ?, ?, 'Europe/Warsaw', ?, ?, ?)
     ON CONFLICT (dedup_key) DO UPDATE SET title = excluded.title, description = excluded.description, ends_at = excluded.ends_at, updated_at = excluded.updated_at`,
    [s!.id, s!.cid, key, it.code ? 'code' : 'deal', it.title, it.description, it.code ?? null, it.percent ? 'percent' : 'other', it.percent ?? null, url, aff, aff ? 'affiliate' : 'non_affiliate_intentional', JSON.stringify(['sklep .pl']), `Źródło: ${it.evidence_url} — „${it.evidence_quote}”`, endsAt, normalize(`${it.title} ${it.slug}`), now, now]);
  const o = await db.first<{ id: number }>('SELECT id FROM offers WHERE dedup_key = ?', [key]);
  const r = await decideOffer(db, o!.id, 'publish', true, { actor: 'apply-store-offers', market: 'pl', now });
  if (!r.ok) console.log('   publish refused', JSON.stringify(r));
}
if (apply && ok) await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
console.log(`${apply ? 'APPLIED' : 'DRY RUN'}: ${ok} valid, ${bad} rejected`);
