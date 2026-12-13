/**
 * Nightly freshness check of the evidence-backed manual offers (scripts/data/store-offers-pl/batch-*.json → offers with dedup_key
 * manual:facts:<slug>:<…>). Re-fetches every evidence_url; when the page loads (HTTP 200, real content) but neither the stored quote nor all of its numbers/codes are on it,
 * the miss is counted in settings.evidence_miss. After 2 consecutive misses the offer is hidden (decideOffer 'hide', audit-logged).
 * Blocked / failed / tiny responses never count (GitHub runners get challenged by some shops) and reset nothing.
 * A quote that is found again clears its counter. Offers with an end date are left to expire on their own.
 *   tsx scripts/recheck-evidence-offers.ts --target production [--apply]
 */
import { readdirSync, readFileSync } from 'node:fs';
import { normalize } from '../src/lib/core/text';
import { decideOffer } from '../src/lib/admin/save';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
interface Item { slug: string; code: string | null; title: string; ends: string | null; evidence_url: string; evidence_quote: string }
const dir = new URL('./data/store-offers-pl/', import.meta.url);
const items: Item[] = readdirSync(dir).filter((f) => /^batch-\d+\.json$/.test(f)).sort().flatMap((f) => (JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as { offers: Item[] }).offers);
const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const UA = 'Mozilla/5.0 (compatible; RabatmatPL-audit/1.0; +https://rabatmat.pl/)';
const flat = (s: string) => s.replace(/<[^>]+>/g, ' ').toLowerCase().replace(/&[a-z#0-9]+;/g, ' ').replace(/[^0-9a-ząćęłńóśźż%]+/g, ' ').trim();

type Verdict = 'ok' | 'gone' | 'unknown';
async function check(it: Item): Promise<Verdict> {
  try {
    const r = await fetch(it.evidence_url, { headers: { 'user-agent': UA, 'accept-language': 'pl' }, signal: AbortSignal.timeout(25_000), redirect: 'follow' });
    if (r.status !== 200) return 'unknown';
    const body = (await r.text()).slice(0, 2_500_000);
    if (body.length < 3000 || /just a moment|attention required|access denied|captcha/i.test(body.slice(0, 4000))) return 'unknown';
    const page = flat(body);
    if (page.includes(flat(it.evidence_quote))) return 'ok';
    // shops reword: the offer still stands while every number and code of the quote is on the page
    const tokens = (it.evidence_quote.match(/\d+(?:[.,]\d+)?|\b[A-Z0-9]{4,}\b/g) ?? []).map((x) => flat(x));
    if (tokens.length === 0) return 'unknown'; // wording only: cannot tell a reworded page from a gone offer
    return tokens.every((x) => page.includes(x)) ? 'ok' : 'gone';
  } catch { return 'unknown'; }
}

const row = await db.first<{ value: string }>("SELECT value FROM settings WHERE market = 'pl' AND key = 'evidence_miss'");
const misses: Record<string, number> = row ? (JSON.parse(row.value) as Record<string, number>) : {};
const next: Record<string, number> = {};
let ok = 0, gone = 0, unknown = 0, hidden = 0;
const okKeys: string[] = [];
const queue = items.filter((i) => !i.ends);
for (let i = 0; i < queue.length; i += 6) {
  await Promise.all(queue.slice(i, i + 6).map(async (it) => {
    const key = `manual:facts:${it.slug}:${normalize(it.code ?? it.title).replace(/\s+/g, '-').slice(0, 60)}`;
    const v = await check(it);
    if (v === 'ok') { ok++; okKeys.push(key); return; }
    if (v === 'unknown') { unknown++; if (misses[key]) next[key] = misses[key]!; return; }
    gone++;
    const n = (misses[key] ?? 0) + 1;
    console.log(`quote gone (${n}x): ${it.slug} — ${it.title} — ${it.evidence_url}`);
    if (n < 2) { next[key] = n; return; }
    const o = await db.first<{ id: number; publish_status: string }>("SELECT id, publish_status FROM offers WHERE market = 'pl' AND dedup_key = ?", [key]);
    if (!o || o.publish_status !== 'published') return;
    hidden++;
    console.log(`  -> hide ${it.slug}: ${it.title}`);
    if (apply) await decideOffer(db, o.id, 'hide', true, { actor: 'recheck-evidence-offers', market: 'pl', now });
  }));
}
if (apply) {
  // the quote was found on the shop page just now → show "Sprawdzono <date>" on the offer
  for (const k of okKeys) await db.run("UPDATE offers SET verify_status = 'verified', verified_at = ? WHERE market = 'pl' AND dedup_key = ? AND publish_status = 'published'", [now, k]);
  await db.run("INSERT INTO settings (market, key, value, updated_at) VALUES ('pl', 'evidence_miss', ?, ?) ON CONFLICT (market, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", [JSON.stringify(next), now]);
}
console.log(`${apply ? 'APPLIED' : 'DRY RUN'}: ${queue.length} checked — ok ${ok}, quote gone ${gone}, unverifiable ${unknown}, hidden ${hidden}`);
