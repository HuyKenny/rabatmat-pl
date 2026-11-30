/** Autocomplete: published stores from the per-isolate index (no D1 query per keystroke). */
import type { APIRoute } from 'astro';
import { json } from '../../lib/server/http';
import { logoUrl, site, storeIndex } from '../../lib/server/site';
import { matchStores } from '../../lib/server/search';

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const q = (url.searchParams.get('q') ?? '').slice(0, 80);
  if (q.trim().length < 2) return json({ items: [] }, { cache: 'public' });
  const s = site();
  const items = matchStores(await storeIndex(s), q).map((x) => ({ name: x.name, url: `/sklep/${x.slug}/`, logo: logoUrl(x.logo_key), count: x.active }));
  return json({ items }, { headers: { 'cache-control': 'public, max-age=300', 'x-robots-tag': 'noindex' } });
};
