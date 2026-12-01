/**
 * Logos for every PL brand that has none. Sources in order:
 *   1. logo_source_url from the network catalog (eHUB logoUrl, Dognet logo_url, AffiliatePort image …)
 *   2. the CZ logo backup (same shop key, already used for the migration)
 *   3. the shop's own site: <link rel=apple-touch-icon / icon>, og:image (only public https, no redirects to private hosts)
 * Image type is decided by magic bytes (PNG/JPEG/WebP/GIF only), ≤ 2 MB, ≥ 48 px. Result → R2 + brands.logo_key.
 *   tsx scripts/fetch-logos.ts --target staging            dry run
 *   tsx scripts/fetch-logos.ts --target production --apply [--only-published]
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { imageDimensions, MIME, sniffImage } from '../src/lib/core/image-size';
import { isSafeOutboundUrl } from '../src/lib/core/affiliate';
import { openTarget, parseTarget, ROOT, STATE_DIR, wrangler } from './lib/target';
import { mkdirSync } from 'node:fs';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
const onlyPublished = argv.includes('--only-published');
// --manual domainkey=/path/logo.png (repeatable): an editor-supplied file wins over every automatic source and also REPLACES an existing logo of that brand
const manual = new Map(argv.flatMap((a, i) => (argv[i - 1] === '--manual' && a.includes('=') ? [[a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] as [string, string]] : [])));
const BUCKET = target === 'local' ? 'rabatmat-pl-media-local' : target === 'staging' ? 'rabatmat-pl-media-staging' : 'rabatmat-pl-media';
const CZ_DIR = '/home/kenny/ai/backups/kuponmat-logos-pred-trim-2026-10-12';
const UA = 'Mozilla/5.0 (compatible; RabatmatPL-logo/1.0; +https://rabatmat.pl/)';
const MAX = 2 * 1024 * 1024;

async function get(url: string, hops = 3): Promise<{ bytes: Uint8Array; type: string } | null> {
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
      return buf.length > MAX * 3 ? null : { bytes: buf, type: res.headers.get('content-type') ?? '' };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

function valid(bytes: Uint8Array, strict = true): { kind: NonNullable<ReturnType<typeof sniffImage>>; w: number | null; h: number | null } | null {
  if (bytes.length > MAX) return null;
  const kind = sniffImage(bytes);
  if (!kind) return null;
  const d = imageDimensions(bytes, kind);
  if (d && (d.width < 48 || d.height < 24)) return null;
  // automatic sources often return a social banner (og:image 1200×630) instead of a logo — never store those; manual files are the editor's call
  if (strict && d && (d.width >= 900 || (d.width > 400 && d.width > 3.2 * d.height))) return null;
  return { kind, w: d?.width ?? null, h: d?.height ?? null };
}

async function fromSite(homepage: string): Promise<Uint8Array | null> {
  const page = await get(homepage);
  if (!page) return null;
  const html = new TextDecoder().decode(page.bytes.slice(0, 400_000));
  const cands: string[] = [];
  for (const m of html.matchAll(/<link[^>]+rel=["'][^"']*(apple-touch-icon[^"']*|icon)["'][^>]*>/gi)) {
    const href = /href=["']([^"']+)["']/i.exec(m[0])?.[1];
    if (href) cands.push(href);
  }
  const og = /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1] ?? /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i.exec(html)?.[1];
  const order = [...cands.filter((c) => /apple-touch/i.test(c) || /\.png|\.jpe?g|\.webp/i.test(c)), ...(og ? [og] : [])];
  for (const c of order.slice(0, 5)) {
    try {
      const r = await get(new URL(c.replace(/&amp;/g, '&'), homepage).toString());
      if (r && valid(r.bytes)) return r.bytes;
    } catch {
      /* next candidate */
    }
  }
  return null;
}

/** Remote R2 upload through the Cloudflare REST API (≈ 0.3 s) instead of one wrangler process per file (≈ 5 s). */
async function putRemote(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
  const acc = process.env.CLOUDFLARE_ACCOUNT_ID!;
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acc}/r2/buckets/${BUCKET}/objects/${key}`, {
    method: 'PUT',
    headers: { ...(process.env.CLOUDFLARE_R2_TOKEN ? { authorization: `Bearer ${process.env.CLOUDFLARE_R2_TOKEN}` } : { 'X-Auth-Email': process.env.CLOUDFLARE_EMAIL!, 'X-Auth-Key': process.env.CLOUDFLARE_API_KEY! }), 'content-type': contentType, 'cache-control': 'public, max-age=31536000, immutable' },
    body: bytes as unknown as BodyInit,
  });
  if (!res.ok) throw new Error(`R2 PUT ${key}: HTTP ${res.status} ${(await res.text()).slice(0, 120)}`);
}

/** Last resorts: icon services (Google s2 favicons, DuckDuckGo). Only ≥ 64 px — a blurry 16 px icon is worse than an initial. */
async function fromIconServices(domain: string): Promise<Uint8Array | null> {
  const urls = [`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`, `https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`];
  for (const u of urls) {
    const r = await get(u);
    if (!r) continue;
    const kind = sniffImage(r.bytes);
    const d = kind ? imageDimensions(r.bytes, kind) : null;
    if (kind && d && d.width >= 64 && d.height >= 64 && r.bytes.length <= MAX) return r.bytes;
  }
  return null;
}

async function main() {
  const db = openTarget(target);
  const now = Math.floor(Date.now() / 1000);
  const rows = await db.all<{ id: number; root_domain: string; name: string; logo_source_url: string | null; homepage: string | null }>(
    `SELECT b.id, b.root_domain, b.name, b.logo_source_url,
      (SELECT s.homepage_url FROM stores s WHERE s.brand_id = b.id AND s.market = 'pl' ${onlyPublished ? "AND s.status = 'published'" : ''} ORDER BY s.status = 'published' DESC LIMIT 1) AS homepage
     FROM brands b WHERE (b.logo_key IS NULL ${manual.size ? `OR b.root_domain IN (${[...manual.keys()].map(() => '?').join(',')})` : ''}) AND EXISTS (SELECT 1 FROM stores s WHERE s.brand_id = b.id AND s.market = 'pl' ${onlyPublished ? "AND s.status = 'published'" : ''})`,
    [...manual.keys()],
  );
  const czFiles = existsSync(CZ_DIR) ? readdirSync(CZ_DIR) : [];
  const czByKey = new Map<string, string>();
  for (const f of czFiles) {
    const m = /^(.+?)-(cz|com|eu|sk|net|de|at)\.(png|jpe?g|webp|gif)$/i.exec(f);
    if (m && !czByKey.has(m[1]!)) czByKey.set(m[1]!, f);
  }
  const report = { target, apply, brands: rows.length, bySource: { network: 0, cz: 0, site: 0, icon: 0 }, missing: [] as string[] };
  const tmp = mkdtempSync(join(tmpdir(), 'ksk-logo-'));
  const stmts: Array<{ sql: string; params: Array<string | number | null> }> = [];
  for (const b of rows) {
    let bytes: Uint8Array | null = null;
    let source: 'network' | 'cz' | 'site' | 'icon' | null = null;
    if (manual.has(b.root_domain)) {
      const buf = new Uint8Array(readFileSync(manual.get(b.root_domain)!));
      if (valid(buf, false)) {
        bytes = buf;
        source = 'cz'; // reported as a pre-supplied file
      }
    }
    if (!bytes && b.logo_source_url) {
      const r = await get(b.logo_source_url);
      if (r && valid(r.bytes)) {
        bytes = r.bytes;
        source = 'network';
      }
    }
    if (!bytes && czByKey.has(b.root_domain)) {
      const buf = new Uint8Array(readFileSync(join(CZ_DIR, czByKey.get(b.root_domain)!)));
      if (valid(buf)) {
        bytes = buf;
        source = 'cz';
      }
    }
    if (!bytes && b.homepage) {
      bytes = await fromSite(b.homepage);
      if (bytes) source = 'site';
    }
    if (!bytes) {
      const dom = (b.homepage ? new URL(b.homepage).hostname : b.root_domain).replace(/^www\./, '');
      bytes = await fromIconServices(dom);
      if (bytes) source = 'icon';
    }
    if (!bytes || !source) {
      report.missing.push(b.root_domain);
      continue;
    }
    const v = valid(bytes, false)!;
    report.bySource[source]++;
    const sha = createHash('sha256').update(bytes).digest('hex');
    const key = `logos/${sha.slice(0, 12)}-${b.root_domain}.${v.kind}`;
    console.log(`${apply ? '↑' : '·'} ${b.root_domain} ← ${source} (${v.kind} ${v.w}×${v.h})`);
    if (apply) {
      if (target === 'local') {
        const f = join(tmp, `${sha.slice(0, 12)}.${v.kind}`);
        writeFileSync(f, bytes);
        wrangler(['r2', 'object', 'put', `${BUCKET}/${key}`, '--file', f, '--content-type', MIME[v.kind], '--local', '--persist-to', STATE_DIR]);
      } else await putRemote(key, bytes, MIME[v.kind]);
      stmts.push(
        { sql: 'UPDATE brands SET logo_key = ?, logo_w = ?, logo_h = ?, updated_at = ? WHERE id = ?', params: [key, v.w, v.h, now, b.id] },
        { sql: "INSERT INTO media (market, r2_key, mime, bytes, width, height, alt, sha256, purpose, created_by, created_at) VALUES ('pl', ?, ?, ?, ?, ?, ?, ?, 'logo', ?, ?) ON CONFLICT (r2_key) DO NOTHING", params: [key, MIME[v.kind], bytes.length, v.w, v.h, `${b.name} logo`, sha, `fetch-logos:${source}`, now] },
      );
    }
  }
  if (apply && stmts.length) {
    for (let i = 0; i < stmts.length; i += 60) await db.batch(stmts.slice(i, i + 60));
    await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
  }
  mkdirSync(join(ROOT, 'tmp'), { recursive: true });
  writeFileSync(join(ROOT, `tmp/logos-report-${target}.json`), JSON.stringify(report, null, 2));
  console.log(`${apply ? 'APPLIED' : 'DRY RUN'} ${target}: ${report.brands} brands without logo → network ${report.bySource.network}, CZ backup ${report.bySource.cz}, shop site ${report.bySource.site}, icon services ${report.bySource.icon}, still missing ${report.missing.length}`);
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
