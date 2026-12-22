/**
 * Sitemaps from published data only. lastmod = last real content change (store/offer/article edit),
 * never the request time. Noindex pages (search, filters, pages > 1, expired flyers, thin hubs) are left out.
 */
import { escapeHtml } from '../core/text';
import { letterOf, type Site } from './site';

export interface UrlEntry { loc: string; lastmod?: number | null; /** verified kuponmat.cz twin (hreflang cs-CZ) */ cz?: string | undefined; /** další členy clusteru (sk-SK / pl-PL) */ alts?: Array<{ lang: string; href: string }> | undefined }

export function urlset(entries: UrlEntry[]): string {
  const body = entries
    .map((e) => `<url><loc>${escapeHtml(e.loc)}</loc>${e.lastmod ? `<lastmod>${new Date(e.lastmod * 1000).toISOString().slice(0, 10)}</lastmod>` : ''}${e.cz ? `<xhtml:link rel="alternate" hreflang="pl-PL" href="${escapeHtml(e.loc)}"/><xhtml:link rel="alternate" hreflang="cs-CZ" href="${escapeHtml(e.cz)}"/>${(e.alts ?? []).map((a) => `<xhtml:link rel="alternate" hreflang="${a.lang}" href="${escapeHtml(a.href)}"/>`).join('')}<xhtml:link rel="alternate" hreflang="x-default" href="${escapeHtml(e.cz)}"/>` : ''}</url>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${body}</urlset>\n`;
}

export function sitemapIndex(locs: Array<{ loc: string; lastmod: number | null }>): string {
  const body = locs.map((l) => `<sitemap><loc>${escapeHtml(l.loc)}</loc>${l.lastmod ? `<lastmod>${new Date(l.lastmod * 1000).toISOString().slice(0, 10)}</lastmod>` : ''}</sitemap>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</sitemapindex>\n`;
}

/** Verified (both sides) hreflang clusters: path → { CZ URL (x-default), other members }. */
async function czTwins(s: Site): Promise<Map<string, { cz: string; alts: Array<{ lang: string; href: string }> }>> {
  try {
    const rows = await s.db.all<{ sk_path: string; cz_url: string; alts: string | null }>("SELECT sk_path, cz_url, alts FROM hreflang_pairs WHERE market = ? AND status = 'verified_both'", [s.market]);
    return new Map(rows.map((r) => {
      let alts: Array<{ lang: string; href: string }> = [];
      try { alts = r.alts ? (JSON.parse(r.alts) as Array<{ lang: string; href: string }>) : []; } catch { alts = []; }
      return [r.sk_path, { cz: r.cz_url, alts }];
    }));
  } catch {
    return new Map();
  }
}
const twx = (tw: Map<string, { cz: string; alts: Array<{ lang: string; href: string }> }>, path: string) => { const v = tw.get(path); return v ? { cz: v.cz, alts: v.alts } : {}; };

export async function storeEntries(s: Site): Promise<UrlEntry[]> {
  const rows = await s.db.all<{ slug: string; t: number }>(
    `SELECT s.slug, MAX(s.updated_at, COALESCE((SELECT MAX(o.updated_at) FROM offers o WHERE o.store_id = s.id AND o.publish_status = 'published'), 0)) AS t
     FROM stores s WHERE s.market = ? AND s.status = 'published' AND s.kind != 'casino'
       AND (LENGTH(COALESCE(s.description_html, '')) >= 1200 OR EXISTS (SELECT 1 FROM offers o WHERE o.store_id = s.id AND o.publish_status = 'published' AND (o.starts_at IS NULL OR o.starts_at <= ?) AND (o.ends_at IS NULL OR o.ends_at > ?)))
     ORDER BY s.slug`,
    [s.market, s.now, s.now],
  );
  const tw = await czTwins(s);
  return rows.map((r) => ({ loc: `${s.siteUrl}/sklep/${r.slug}/`, lastmod: r.t, ...twx(tw, `/sklep/${r.slug}/`) }));
}

export async function pageEntries(s: Site): Promise<UrlEntry[]> {
  const latest = await s.db.first<{ t: number | null }>("SELECT MAX(updated_at) AS t FROM offers WHERE market = ? AND publish_status = 'published'", [s.market]);
  const t = latest?.t ?? null;
  const tw = await czTwins(s);
  const out: UrlEntry[] = [
    { loc: `${s.siteUrl}/`, lastmod: t, ...twx(tw, '/') },
    { loc: `${s.siteUrl}/kody-rabatowe/`, lastmod: t },
    { loc: `${s.siteUrl}/sklepy/`, lastmod: t },
    { loc: `${s.siteUrl}/kategorie/`, lastmod: t },
    { loc: `${s.siteUrl}/black-friday/`, lastmod: t },
  ];
  const cats = await s.db.all<{ slug: string; t: number }>("SELECT slug, updated_at AS t FROM categories c WHERE market = ? AND status = 'published' AND hidden = 0 AND EXISTS (SELECT 1 FROM offers o JOIN store_categories sc ON sc.store_id = o.store_id WHERE sc.category_id = c.id AND o.publish_status = 'published' AND (o.ends_at IS NULL OR o.ends_at > ?))", [s.market, s.now]);
  for (const c of cats) out.push({ loc: `${s.siteUrl}/kategoria/${c.slug}/`, lastmod: Math.max(c.t, t ?? 0), ...twx(tw, `/kategoria/${c.slug}/`) });
  const names = await s.db.all<{ name: string }>("SELECT name FROM stores WHERE market = ? AND status = 'published'", [s.market]);
  const perLetter = new Map<string, number>();
  for (const n of names) perLetter.set(letterOf(n.name), (perLetter.get(letterOf(n.name)) ?? 0) + 1);
  // letters with < 6 shops are noindex (thin) → not in the sitemap either
  for (const l of [...perLetter.keys()].filter((k) => (perLetter.get(k) ?? 0) >= 6).sort()) out.push({ loc: `${s.siteUrl}/sklepy/litera/${l === '#' ? '0-9' : l.toLowerCase()}/` });
  const sale = await s.db.first<{ n: number }>("SELECT COUNT(DISTINCT store_id) n FROM offers WHERE market = ? AND publish_status = 'published' AND (starts_at IS NULL OR starts_at <= ?) AND (ends_at IS NULL OR ends_at > ?) AND (title LIKE 'Sekcja promocji%' OR search_norm LIKE '%wyprzedaz%' OR search_norm LIKE '%outlet%')", [s.market, s.now, s.now]);
  if ((sale?.n ?? 0) >= 5) out.push({ loc: `${s.siteUrl}/wyprzedaz/`, lastmod: t });
  const ship = await s.db.first<{ n: number }>("SELECT COUNT(DISTINCT store_id) n FROM offers WHERE market = ? AND publish_status = 'published' AND (starts_at IS NULL OR starts_at <= ?) AND (ends_at IS NULL OR ends_at > ?) AND (discount_kind = 'free_shipping' OR search_norm LIKE '%darmowa dostawa%')", [s.market, s.now, s.now]);
  if ((ship?.n ?? 0) >= 3) out.push({ loc: `${s.siteUrl}/darmowa-dostawa/`, lastmod: t });
  const best = await s.db.first<{ n: number }>("SELECT COUNT(*) n FROM offers WHERE market = ? AND publish_status = 'published' AND (starts_at IS NULL OR starts_at <= ?) AND (ends_at IS NULL OR ends_at > ?) AND discount_kind = 'percent' AND discount_value BETWEEN 1000 AND 9000", [s.market, s.now, s.now]);
  if ((best?.n ?? 0) >= 3) out.push({ loc: `${s.siteUrl}/najlepsze-rabaty/`, lastmod: t });
  const cyber = await s.db.first<{ n: number }>("SELECT COUNT(*) n FROM offers o JOIN stores st ON st.id = o.store_id WHERE o.market = ? AND o.publish_status = 'published' AND st.kind != 'casino' AND (o.starts_at IS NULL OR o.starts_at <= ?) AND (o.ends_at IS NULL OR o.ends_at > ?) AND (o.title LIKE '%cyber monday%' OR o.title LIKE '%cyber week%' OR o.title LIKE '%cyber days%')", [s.market, s.now, s.now]);
  if ((cyber?.n ?? 0) >= 3) out.push({ loc: `${s.siteUrl}/cyber-monday/`, lastmod: t });
  const xmas = await s.db.first<{ n: number }>("SELECT COUNT(*) n FROM offers o JOIN stores st ON st.id = o.store_id WHERE o.market = ? AND o.publish_status = 'published' AND st.kind != 'casino' AND (o.starts_at IS NULL OR o.starts_at <= ?) AND (o.ends_at IS NULL OR o.ends_at > ?) AND (o.search_norm LIKE '%swiat%' OR o.search_norm LIKE '%bozonarodzen%' OR o.search_norm LIKE '%mikolaj%' OR o.search_norm LIKE '%adwent%' OR o.search_norm LIKE '%christmas%' OR o.search_norm LIKE '%xmas%')", [s.market, s.now, s.now]);
  if ((xmas?.n ?? 0) >= 3) out.push({ loc: `${s.siteUrl}/swiateczne-promocje/`, lastmod: t });
  const pages = await s.db.all<{ slug: string; t: number }>("SELECT slug, updated_at AS t FROM pages WHERE market = ? AND status = 'published' AND noindex = 0", [s.market]);
  for (const p of pages) out.push({ loc: `${s.siteUrl}/${p.slug}/`, lastmod: p.t });
  return out;
}

export async function contentEntries(s: Site): Promise<UrlEntry[]> {
  const today = s.repo.today();
  const out: UrlEntry[] = [];
  const arts = await s.db.all<{ slug: string; t: number }>("SELECT slug, updated_at AS t FROM articles WHERE market = ? AND status = 'published' AND published_at <= ?", [s.market, s.now]);
  if (arts.length) out.push({ loc: `${s.siteUrl}/blog/`, lastmod: Math.max(...arts.map((a) => a.t)) });
  for (const a of arts) out.push({ loc: `${s.siteUrl}/${a.slug}/`, lastmod: a.t });
  const flyers = await s.db.all<{ slug: string; t: number }>("SELECT f.slug, f.updated_at AS t FROM flyers f JOIN flyer_chains c ON c.id = f.chain_id AND c.disabled = 0 WHERE f.market = ? AND f.status = 'published' AND f.valid_to >= ?", [s.market, today]);
  if (flyers.length) out.push({ loc: `${s.siteUrl}/gazetki/`, lastmod: Math.max(...flyers.map((f) => f.t)) });
  for (const f of flyers) out.push({ loc: `${s.siteUrl}/gazetka/${f.slug}/`, lastmod: f.t });
  const chains = await s.db.all<{ slug: string; t: number }>('SELECT slug, updated_at AS t FROM flyer_chains WHERE market = ? AND disabled = 0', [s.market]);
  for (const c of chains) out.push({ loc: `${s.siteUrl}/gazetki/${c.slug}/`, lastmod: c.t });
  const products = await s.db.all<{ product_slug: string; n: number; t: number }>("SELECT product_slug, COUNT(*) n, MAX(updated_at) t FROM product_deals WHERE market = ? AND status = 'published' AND valid_to >= ? GROUP BY product_slug HAVING n >= 3", [s.market, today]);
  if (products.length >= 3) out.push({ loc: `${s.siteUrl}/promocje/` });
  for (const p of products) out.push({ loc: `${s.siteUrl}/promocje/${p.product_slug}/`, lastmod: p.t });
  return out;
}
