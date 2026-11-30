/**
 * Search index for the static site (Cloudflare Free plan, 2026-11): published stores + visible offers in one small JSON.
 * The site is served as static files, so autocomplete and /szukaj/ match in the browser (src/scripts/km-ux.ts).
 * Rendered once per build by scripts/static/freeze.py; never called by visitors as a live endpoint.
 */
import type { APIRoute } from 'astro';
import { json } from '../../lib/server/http';
import { logoUrl, site, storeIndex } from '../../lib/server/site';
import { dedupeOffers } from '../../lib/server/repo';
import { cleanTitle } from '../../lib/core/offer-view';

export const prerender = false;

export const GET: APIRoute = async () => {
  const s = site();
  const stores = (await storeIndex(s)).map((x) => ({ n: x.name, s: x.slug, l: logoUrl(x.logo_key), c: x.active, d: x.domain ?? '' }));
  const offers = dedupeOffers(await s.repo.offers('', [], 5000)).map((o) => ({ i: o.id, t: cleanTitle(o.title), s: o.store_slug, n: o.store_name }));
  return json({ stores, offers }, { headers: { 'cache-control': 'public, max-age=600', 'x-robots-tag': 'noindex' } });
};
