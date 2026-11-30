/** Image sitemap of the running flyers (first 3 pages each): Google image search is a real source of "{chain} gazetka" traffic. */
import type { APIRoute } from 'astro';
import { escapeHtml } from '../lib/core/text';
import { site } from '../lib/server/site';

export const prerender = false;

export const GET: APIRoute = async () => {
  const s = site();
  const today = s.repo.today();
  const flyers = await s.db.all<{ id: number; slug: string; title: string; chain_name: string; valid_from: string; updated_at: number }>(
    "SELECT f.id, f.slug, f.title, c.name AS chain_name, f.valid_from, f.updated_at FROM flyers f JOIN flyer_chains c ON c.id = f.chain_id AND c.disabled = 0 WHERE f.market = ? AND f.status = 'published' AND f.valid_to >= ? ORDER BY f.valid_from DESC",
    [s.market, today],
  );
  const rows: string[] = [];
  for (const f of flyers) {
    const pages = await s.db.all<{ page_no: number; r2_key: string }>('SELECT p.page_no, m.r2_key FROM flyer_pages p JOIN media m ON m.id = p.media_id WHERE p.flyer_id = ? ORDER BY p.page_no LIMIT 3', [f.id]);
    const images = pages.map((p) => `<image:image><image:loc>${escapeHtml(`${s.siteUrl}/media/${p.r2_key.split('/').map(encodeURIComponent).join('/')}`)}</image:loc><image:title>${escapeHtml(`${f.chain_name} gazetka – strona ${p.page_no}`)}</image:title></image:image>`).join('');
    rows.push(`<url><loc>${escapeHtml(`${s.siteUrl}/gazetka/${f.slug}/`)}</loc><lastmod>${new Date(f.updated_at * 1000).toISOString().slice(0, 10)}</lastmod>${images}</url>`);
  }
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">${rows.join('')}</urlset>\n`;
  return new Response(body, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=900' } });
};
