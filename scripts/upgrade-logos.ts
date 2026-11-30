/**
 * Replaces blurry (low-resolution) brand logos with a sharper one taken from the shop's own site:
 * <img …logo…> in the page, apple-touch-icon, JSON-LD "logo", og:logo. SVG is rendered to PNG in headless Chromium.
 * A candidate is accepted only when it is clearly bigger (≥ 1.5× width of the current logo) and has a similar aspect ratio
 * (so a banner or a different picture never replaces the logo). Run trim-logos.py afterwards (idempotent).
 *   tsx scripts/upgrade-logos.ts --target production [--apply] [--only domain,domain]
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { imageDimensions, sniffImage } from '../src/lib/core/image-size';
import { isSafeOutboundUrl } from '../src/lib/core/affiliate';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
const only = argv.includes('--only') ? new Set(argv[argv.indexOf('--only') + 1]!.split(',')) : null;
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
// candidate URLs found in a real browser (tmp/logo-urls-*.json: {domainKey: [url…]}) replace the page scraping for sites that block this machine
const given = new Map<string, string[]>();
if (existsSync('tmp')) for (const f of readdirSync('tmp').filter((x) => /^logo-urls-\d+\.json$/.test(x))) for (const [k, v] of Object.entries(JSON.parse(readFileSync(join('tmp', f), 'utf8')) as Record<string, string[]>)) given.set(k, v);
// --site domainKey=https://shop.pl/  (repeatable, forces a replacement even for sharp logos): used for logos that carry a ".cz"/Czech wording —
// the logo is taken from the Polish site of the shop; size/ratio guards are relaxed because the old logo is a different picture.
const siteOverride = new Map(argv.flatMap((a, i) => (argv[i - 1] === '--site' && a.includes('=') ? [[a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] as [string, string]] : [])));
const BUCKET = target === 'production' ? 'rabatmat-pl-media' : 'rabatmat-pl-media-staging';
const UA = 'Mozilla/5.0 (compatible; RabatmatPL-logo/1.0; +https://rabatmat.pl/)';

async function get(url: string, hops = 3): Promise<{ bytes: Uint8Array; type: string; url: string } | null> {
  for (let i = 0; i <= hops; i++) {
    if (!isSafeOutboundUrl(url)) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'image/*,text/html;q=0.8,*/*;q=0.5' }, redirect: 'manual', signal: ctrl.signal });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        url = new URL(res.headers.get('location')!, url).toString();
        continue;
      }
      if (!res.ok) return null;
      const buf = new Uint8Array(await res.arrayBuffer());
      return buf.length > 3_000_000 ? null : { bytes: buf, type: res.headers.get('content-type') ?? '', url };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}
const dec = (s: string) => s.replace(/&amp;/g, '&').replace(/&#0*38;/g, '&');
function candidates(html: string, base: string): string[] {
  const out: string[] = [];
  const add = (u: string | undefined) => {
    if (!u) return;
    try {
      out.push(new URL(dec(u.trim()), base).toString());
    } catch {
      /* skip */
    }
  };
  for (const m of html.slice(0, 250_000).matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/logo/i.test(tag)) continue;
    const srcset = /srcset=["']([^"']+)["']/i.exec(tag)?.[1];
    if (srcset) {
      const best = srcset.split(',').map((x) => x.trim().split(/\s+/)).sort((a, b) => parseFloat(b[1] ?? '1') - parseFloat(a[1] ?? '1'))[0];
      add(best?.[0]);
    }
    add(/(?:data-src|src)=["']([^"']+)["']/i.exec(tag)?.[1]);
  }
  for (const m of html.matchAll(/<link[^>]+rel=["'][^"']*apple-touch-icon[^"']*["'][^>]*>/gi)) add(/href=["']([^"']+)["']/i.exec(m[0])?.[1]);
  for (const m of html.matchAll(/"logo"\s*:\s*(?:\{[^}]*?"url"\s*:\s*)?"([^"]+)"/gi)) add(m[1]!.replace(/\\\//g, '/'));
  add(/<meta[^>]+property=["']og:logo["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1]);
  return [...new Set(out)].filter((u) => /\.(png|jpe?g|webp|svg)(\?|$)/i.test(u) || /logo/i.test(u)).slice(0, 8);
}

async function putRemote(key: string, bytes: Uint8Array): Promise<void> {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/r2/buckets/${BUCKET}/objects/${key}`, {
    method: 'PUT',
    headers: { 'X-Auth-Email': process.env.CLOUDFLARE_EMAIL!, 'X-Auth-Key': process.env.CLOUDFLARE_API_KEY!, 'content-type': 'image/png', 'cache-control': 'public, max-age=31536000, immutable' },
    body: bytes as unknown as BodyInit,
  });
  if (!res.ok) throw new Error(`R2 PUT ${key}: HTTP ${res.status}`);
}
async function getR2(key: string): Promise<Uint8Array | null> {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/r2/buckets/${BUCKET}/objects/${key}`, { headers: { 'X-Auth-Email': process.env.CLOUDFLARE_EMAIL!, 'X-Auth-Key': process.env.CLOUDFLARE_API_KEY! } });
  return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
}

const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const rows = await db.all<{ id: number; root_domain: string; logo_key: string; w: number; h: number; homepage: string | null }>(
  `SELECT b.id, b.root_domain, b.logo_key, b.logo_w AS w, b.logo_h AS h,
     (SELECT s.homepage_url FROM stores s WHERE s.brand_id = b.id AND s.market = 'pl' AND s.status = 'published' LIMIT 1) AS homepage
   FROM brands b WHERE b.logo_key IS NOT NULL AND (${siteOverride.size ? 'b.root_domain IN (' + [...siteOverride.keys()].map((k) => `'${k.replace(/[^a-z0-9.-]/gi, '')}'`).join(',') + ') OR ' : ''}(b.logo_w < 140 AND b.logo_h < 70) OR b.logo_w < 90 OR b.logo_h < 40) AND EXISTS (SELECT 1 FROM stores s WHERE s.brand_id = b.id AND s.market = 'pl' AND s.status = 'published')`,
);
const browser = await chromium.launch();
let better = 0;
const candidatesOut: Record<string, string> = {};
const stmts: Array<{ sql: string; params: Array<string | number | null> }> = [];
for (const b of rows) {
  if (only && !only.has(b.root_domain)) continue;
  if (siteOverride.has(b.root_domain)) b.homepage = siteOverride.get(b.root_domain)!;
  if (!b.homepage) continue;
  const forced = siteOverride.has(b.root_domain);
  const page = given.has(b.root_domain) ? null : await get(b.homepage);
  if (!page && !given.has(b.root_domain)) {
    console.log(`- ${b.root_domain}: site not readable`);
    continue;
  }
  const html = page ? new TextDecoder().decode(page.bytes.slice(0, 600_000)) : '';
  let best: { png: Uint8Array; w: number; h: number; src: string } | null = null;
  for (const c of given.get(b.root_domain) ?? candidates(html, page!.url)) {
    const r = await get(c);
    if (!r) continue;
    let png: Uint8Array | null = null;
    let w = 0;
    let h = 0;
    const kind = sniffImage(r.bytes);
    if (kind === 'png' || kind === 'jpg' || kind === 'webp') {
      const d = imageDimensions(r.bytes, kind);
      if (!d) continue;
      [png, w, h] = [r.bytes, d.width, d.height];
    } else if (/svg/i.test(r.type) || /^\s*(<\?xml|<svg)/i.test(new TextDecoder().decode(r.bytes.slice(0, 200)))) {
      const svg = new TextDecoder().decode(r.bytes);
      const pg = await browser.newPage({ viewport: { width: 900, height: 400 }, deviceScaleFactor: 2 });
      try {
        await pg.setContent(`<body style="margin:0;background:transparent"><img id=i style="height:160px;max-width:800px" src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}"></body>`);
        const el = await pg.$('#i');
        const box = await el?.boundingBox();
        if (!el || !box || box.width < 10) continue;
        png = new Uint8Array(await el.screenshot({ omitBackground: true, type: 'png' }));
        [w, h] = [Math.round(box.width * 2), Math.round(box.height * 2)];
      } catch {
        continue;
      } finally {
        await pg.close();
      }
    } else continue;
    if (!png || h < 30 || w < 120 || (!forced && w < b.w * 1.5)) continue;
    const ratio = w / h / (b.w / b.h);
    if (forced ? ratio < 0.3 || ratio > 3 : ratio < 0.6 || ratio > 1.7) continue; // not the same kind of picture as the current logo
    if (!best || w * h > best.w * best.h) best = { png, w, h, src: c };
  }
  if (!best) {
    console.log(`- ${b.root_domain}: no sharper candidate (current ${b.w}×${b.h})`);
    continue;
  }
  better++;
  candidatesOut[b.root_domain] = best.src;
  console.log(`${apply ? '↑' : '·'} ${b.root_domain}: ${b.w}×${b.h} → ${best.w}×${best.h}  ${best.src.slice(0, 80)}`);
  if (apply) {
    const key = `logos/u${createHash('sha256').update(best.png).digest('hex').slice(0, 12)}-${b.root_domain}.${sniffImage(best.png) === 'jpg' ? 'jpg' : sniffImage(best.png) === 'webp' ? 'webp' : 'png'}`;
    await putRemote(key, best.png);
    stmts.push({ sql: 'UPDATE brands SET logo_key = ?, logo_w = ?, logo_h = ?, updated_at = ? WHERE id = ?', params: [key, best.w, best.h, now, b.id] });
  }
}
await browser.close();
if (apply && stmts.length) {
  await db.batch(stmts);
  await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
}
void getR2;
if (!apply) writeFileSync('tmp/logo-candidates.json', JSON.stringify(candidatesOut, null, 1));
console.log(`${apply ? 'APPLIED' : 'DRY RUN'} ${target}: ${rows.length} low-res brands, sharper logo for ${better}`);
