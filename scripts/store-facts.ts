/**
 * Collects readable source text per published PL store for the editorial text pass: homepage + shipping/returns/about/contact pages
 * linked from it (same host only). Read-only, robots.txt respected, ≥ 1 s between requests, no redirects to private hosts.
 *   tsx scripts/store-facts.ts --target production [--only slug,slug]  →  tmp/store-facts/<slug>.json
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isSafeOutboundUrl } from '../src/lib/core/affiliate';
import { openTarget, parseTarget, ROOT } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const only = argv.includes('--only') ? new Set(argv[argv.indexOf('--only') + 1]!.split(',')) : null;
const UA = 'Mozilla/5.0 (compatible; RabatmatPL-facts/1.0; +https://rabatmat.pl/)';
const OUT = join(ROOT, 'tmp/store-facts');
mkdirSync(OUT, { recursive: true });

async function get(url: string, hops = 3): Promise<{ html: string; url: string } | null> {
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
      return { html: new TextDecoder().decode((await res.arrayBuffer()).slice(0, 700_000)), url };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}
const decode = (s: string) => s.replace(/&nbsp;|&#160;/g, ' ').replace(/&euro;/g, '€').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'").replace(/&ndash;/g, '–').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
const strip = (html: string) => decode(html.replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const meta = (html: string, name: string) => decode(new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]+content=["']([^"']*)["']`, 'i').exec(html)?.[1] ?? new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:name|property)=["']${name}["']`, 'i').exec(html)?.[1] ?? '');
const WANT = /(dostaw|wysylk|wysyłk|platnos|płatnoś|zwrot|reklamac|o-nas|o-firmie|kontakt|regulamin|warunki|faq|pytania|pomoc|gwarancj)/i;

async function robotsAllows(origin: string): Promise<boolean> {
  const r = await get(`${origin}/robots.txt`);
  if (!r) return true;
  let star = false;
  for (const line of r.html.split(/\r?\n/)) {
    const l = line.replace(/#.*/, '').trim();
    if (/^user-agent:/i.test(l)) star = /:\s*\*$/.test(l);
    else if (star && /^disallow:\s*\/\s*$/i.test(l)) return false;
  }
  return true;
}

const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const stores = await db.all<{ id: number; slug: string; name: string; domain: string | null; homepage_url: string | null; bucket: string | null }>("SELECT id, slug, name, domain, homepage_url, bucket FROM stores WHERE market = 'pl' AND status = 'published' ORDER BY slug");
let done = 0;
for (const s of stores) {
  if (only && !only.has(s.slug)) continue;
  const rec: Record<string, unknown> = { slug: s.slug, name: s.name, domain: s.domain, homepage: s.homepage_url, bucket: s.bucket, fetchedAt: new Date().toISOString(), pages: [] as unknown[], note: '' };
  const offers = await db.all<{ title: string }>("SELECT title FROM offers WHERE store_id = ? AND market = 'pl' AND publish_status = 'published' AND (ends_at IS NULL OR ends_at > ?) LIMIT 8", [s.id, now]);
  rec.offers = offers.map((o) => o.title);
  try {
    const origin = new URL(s.homepage_url!).origin;
    if (!(await robotsAllows(origin))) rec.note = 'robots.txt disallows';
    else {
      await new Promise((r) => setTimeout(r, 1000));
      const home = await get(s.homepage_url!);
      if (!home) rec.note = 'homepage not readable';
      else {
        const pages = rec.pages as Array<Record<string, string>>;
        pages.push({ url: home.url, title: decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(home.html)?.[1] ?? '').trim(), description: meta(home.html, 'description') || meta(home.html, 'og:description'), text: strip(home.html).slice(0, 5000) });
        const host = new URL(home.url).host;
        const seen = new Set<string>([home.url]);
        const cand: string[] = [];
        for (const m of home.html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
          try {
            const u = new URL(decode(m[1]!), home.url);
            if (u.host !== host || !/^https?:$/.test(u.protocol)) continue;
            u.hash = '';
            if (!WANT.test(u.pathname) && !WANT.test(strip(m[2]!).slice(0, 40))) continue;
            if (!seen.has(u.toString()) && u.pathname.length > 1) {
              seen.add(u.toString());
              cand.push(u.toString());
            }
          } catch {
            /* skip */
          }
        }
        for (const u of cand.slice(0, 4)) {
          await new Promise((r) => setTimeout(r, 1000));
          const p = await get(u);
          if (p) pages.push({ url: p.url, title: decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(p.html)?.[1] ?? '').trim(), description: meta(p.html, 'description'), text: strip(p.html).slice(0, 4000) });
        }
      }
    }
  } catch (e) {
    rec.note = `error: ${e instanceof Error ? e.message : e}`;
  }
  writeFileSync(join(OUT, `${s.slug}.json`), JSON.stringify(rec, null, 1));
  done++;
  console.log(`${s.slug}: ${(rec.pages as unknown[]).length} pages${rec.note ? ` (${rec.note})` : ''}`);
}
console.log(`${done} stores → ${OUT}`);
