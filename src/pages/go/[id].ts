/**
 * /go/{offerId}/ — server-side affiliate exit. The target comes ONLY from our DB (no ?url=), the offer must be
 * visible in this market right now, and the link must be a tracked affiliate link or an intentional
 * non-affiliate link. 302, never shared-cached, noindex. Ended/unknown offers fall back to the store page / 404.
 */
import type { APIRoute } from 'astro';
import { resolveOutbound } from '../../lib/core/affiliate';
import { recordClick } from '../../lib/server/clicks';
import { site } from '../../lib/server/site';

export const prerender = false;

const NO_STORE = { 'cache-control': 'private, no-store, max-age=0', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'strict-origin-when-cross-origin' };

export const GET: APIRoute = async ({ params, request, locals }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0 || String(id) !== params.id) return new Response('Not found', { status: 404, headers: NO_STORE });
  const s = site();
  const row = await s.db.first<{ id: number; store_id: number | null; store_slug: string | null; store_status: string | null; network_id: string | null; affiliate_url: string | null; target_url: string | null; link_status: string; publish_status: string; market: string; starts_at: number | null; ends_at: number | null; subid_param: string | null }>(
    `SELECT o.id, o.store_id, s.slug AS store_slug, s.status AS store_status, o.network_id, o.affiliate_url, o.target_url, o.link_status, o.publish_status, o.market, o.starts_at, o.ends_at, n.subid_param
     FROM offers o LEFT JOIN stores s ON s.id = o.store_id LEFT JOIN networks n ON n.id = o.network_id WHERE o.id = ?`,
    [id],
  );
  const visible = row && row.market === s.market && row.publish_status === 'published' && row.store_status === 'published' && (row.starts_at === null || row.starts_at <= s.now) && (row.ends_at === null || row.ends_at > s.now);
  if (!row || !visible) {
    if (row?.store_slug && row.store_status === 'published' && row.market === s.market) return new Response(null, { status: 302, headers: { ...NO_STORE, location: `/sklep/${row.store_slug}/` } });
    return new Response('Oferta nie istnieje lub już się zakończyła.', { status: 404, headers: { ...NO_STORE, 'content-type': 'text/plain; charset=utf-8' } });
  }
  const target = resolveOutbound(row, { param: row.subid_param, value: `ksk-${row.id}` });
  if (!target) return new Response('Link do sklepu jest niedostępny.', { status: 404, headers: { ...NO_STORE, 'content-type': 'text/plain; charset=utf-8' } });
  locals.cfContext?.waitUntil?.(recordClick(s.db, request, { market: s.market, event: 'out', offerId: row.id, storeId: row.store_id ?? 0, network: target.network }).catch(() => false));
  return new Response(null, { status: 302, headers: { ...NO_STORE, location: target.url } });
};
