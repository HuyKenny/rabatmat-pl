/**
 * Health check of every published store's homepage: flags expired/hijacked domains (slot/casino spam, "domain for sale" parking,
 * redirect to a foreign host). Read-only; one GET per store, 4 at a time.
 *   tsx scripts/check-store-domains.ts --target production   → tmp/store-domains.json + list of suspicious stores
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openTarget, parseTarget, ROOT } from './lib/target';

const target = parseTarget(process.argv.slice(2));
const db = openTarget(target);
const rows = await db.all<{ slug: string; homepage_url: string | null; kind: string }>("SELECT slug, homepage_url, kind FROM stores WHERE market = 'pl' AND status = 'published' AND homepage_url IS NOT NULL");
const SPAM = /สล็อต|slot\s*gacor|judi\s*online|situs\s*slot|togel|bandar|domain (is|may be) for sale|this domain is for sale|kúpte si túto doménu|doména je na predaj|parkingcrew|sedoparking|hugedomains|dan\.com/i;
const root = (h: string) => h.replace(/^www\./, '').split('.').slice(-2).join('.');
const out: Array<{ slug: string; url: string; status: number | string; final: string; flag: string }> = [];
async function check(r: (typeof rows)[number]) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const res = await fetch(r.homepage_url!, { headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/126 Safari/537.36', 'accept-language': 'pl' }, redirect: 'follow', signal: ctrl.signal });
    const body = (await res.text()).slice(0, 300_000);
    const final = new URL(res.url).host;
    let flag = '';
    if (SPAM.test(body)) flag = 'spam/parking text';
    else if (root(final) !== root(new URL(r.homepage_url!).host) && !/(affiliate|go\.|click|track)/.test(final)) flag = `redirects to ${final}`;
    out.push({ slug: r.slug, url: r.homepage_url!, status: res.status, final, flag });
  } catch (e) {
    out.push({ slug: r.slug, url: r.homepage_url!, status: e instanceof Error ? e.name : 'error', final: '', flag: 'unreachable' });
  } finally {
    clearTimeout(timer);
  }
}
for (let i = 0; i < rows.length; i += 4) await Promise.all(rows.slice(i, i + 4).map(check));
writeFileSync(join(ROOT, 'tmp/store-domains.json'), JSON.stringify(out, null, 1));
const bad = out.filter((x) => x.flag);
console.log(`${rows.length} stores checked, ${bad.length} flagged`);
for (const b of bad) console.log(`  ${b.slug.padEnd(24)} ${String(b.status).padEnd(10)} ${b.flag}  (${b.url} → ${b.final})`);
