import type { APIRoute } from 'astro';
import { sitemapIndex } from '../lib/server/sitemap';
import { site } from '../lib/server/site';

export const prerender = false;

export const GET: APIRoute = async () => {
  const s = site();
  const t = await s.db.first<{ t: number | null }>("SELECT MAX(updated_at) AS t FROM offers WHERE market = ? AND publish_status = 'published'", [s.market]);
  const body = sitemapIndex(['pages', 'stores', 'content', 'letaky'].map((n) => ({ loc: `${s.siteUrl}/sitemap-${n}.xml`, lastmod: t?.t ?? null })));
  return new Response(body, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=900' } });
};
