/**
 * /go/s/{storeSlug}/ — store-level exit ("Przejdź do sklepu"): the store's approved campaign tracking link,
 * or its deeplink template pointed at the store homepage. Same guarantees as /go/{offerId}/.
 */
import type { APIRoute } from 'astro';
import { buildDeeplink, isSafeOutboundUrl } from '../../../lib/core/affiliate';
import { recordClick } from '../../../lib/server/clicks';
import { site } from '../../../lib/server/site';

export const prerender = false;
const NO_STORE = { 'cache-control': 'private, no-store, max-age=0', 'x-robots-tag': 'noindex, nofollow' };

export const GET: APIRoute = async ({ params, request, locals }) => {
  const slug = params.slug ?? '';
  if (!/^[a-z0-9-]{1,90}$/.test(slug)) return new Response('Not found', { status: 404, headers: NO_STORE });
  const s = site();
  const store = await s.db.first<{ id: number; homepage_url: string | null; preferred_campaign_id: number | null }>("SELECT id, homepage_url, preferred_campaign_id FROM stores WHERE market = ? AND slug = ? AND status = 'published'", [s.market, slug]);
  if (!store) return new Response('Not found', { status: 404, headers: NO_STORE });
  const c = await s.repo.storeCampaignLink(store.id, store.preferred_campaign_id);
  let url: string | null = null;
  if (c?.deeplink_template && store.homepage_url) url = buildDeeplink(c.deeplink_template, store.homepage_url);
  if (!url && c?.tracking_url && isSafeOutboundUrl(c.tracking_url)) url = c.tracking_url;
  if (!url) return new Response(null, { status: 302, headers: { ...NO_STORE, location: `/sklep/${slug}/` } });
  locals.cfContext?.waitUntil?.(recordClick(s.db, request, { market: s.market, event: 'out', offerId: 0, storeId: store.id, network: c?.network_id ?? null }).catch(() => false));
  return new Response(null, { status: 302, headers: { ...NO_STORE, location: url } });
};
