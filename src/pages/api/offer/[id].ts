/** Code modal data. The code is only delivered here (not in page HTML), for visible offers only. */
import type { APIRoute } from 'astro';
import { error, json } from '../../../lib/server/http';
import { logoUrl, site } from '../../../lib/server/site';
import { formatPln } from '../../../lib/core/money';
import { dmy } from '../../../lib/core/dates';
import { cleanTitle } from '../../../lib/core/offer-view';

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return error(404, 'not found');
  const s = site();
  const o = await s.repo.offerById(id);
  if (!o) return error(404, 'Oferta nie istnieje lub już się zakończyła.');
  const validity = o.ends_at ? `do ${dmy(o.ends_at)}` : o.verify_status === 'verified' && o.verified_at ? `sprawdzono ${dmy(o.verified_at)}` : null;
  return json(
    {
      id: o.id,
      store: { name: o.store_name, slug: o.store_slug, logo: logoUrl(o.logo_key) },
      type: o.type,
      title: cleanTitle(o.title),
      code: o.code && o.code.trim() ? o.code.trim() : null,
      conditions: o.conditions,
      minOrder: o.min_order_minor ? formatPln(o.min_order_minor) : null,
      validity,
      goUrl: `/go/${o.id}/`,
    },
    { headers: { 'cache-control': 'public, max-age=60', 'x-robots-tag': 'noindex' } },
  );
};
