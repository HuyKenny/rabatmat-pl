/**
 * eSpolupráce (HasOffers/TUNE, https://api.hasoffers.com/Apiv3/json). Verified 2026-10-15: Affiliate_Offer.findAll → 74 offers
 * ({id, name, preview_url, approval_status, status, is_expired}), only 2 on .pl domains (dating sites → restricted, review).
 * The network has no coupon feed (fetchPage is empty); tracking links come from Affiliate_Offer.generateTrackingLink
 * ({"data":{"click_url":…}}). Egress to the API only.
 */
import { judgePl } from '../../core/market';
import { hostOf, plainText } from '../../core/text';
import type { Adapter, AdapterContext, Approval, CatalogEntry, PageResult } from '../types';

const API = 'https://api.hasoffers.com/Apiv3/json';

interface HoOffer { id: string; name?: string; preview_url?: string; approval_status?: string; status?: string; is_expired?: string | number }

function url(ctx: AdapterContext, target: string, method: string, params: Record<string, string | number> = {}): string {
  const q = new URLSearchParams({ NetworkId: ctx.secrets.ESPOLUPRACE_NETWORK_ID ?? '', Target: target, Method: method, api_key: ctx.secrets.ESPOLUPRACE_API_KEY ?? '', Format: 'json', ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });
  return `${API}?${q}`;
}

export function hoEntry(o: HoOffer, tracking: string | null): CatalogEntry | { skip: string } {
  const host = hostOf(o.preview_url);
  if (!o.preview_url || !host.endsWith('.pl')) return { skip: 'nie jest PL' };
  if (o.status !== 'active' || String(o.is_expired) === '1') return { skip: 'nieaktywna oferta' };
  const name = plainText(o.name ?? host, 160).replace(/\s*\|\s*(PL|CZ)\s*$/i, '');
  const market = judgePl({ destinationUrl: o.preview_url, campaignName: o.name });
  const approval: Approval = o.approval_status === 'approved' ? 'approved' : o.approval_status === 'pending' ? 'pending' : o.approval_status === 'rejected' ? 'rejected' : 'not_joined';
  return { campaign: { externalId: String(o.id), name, webUrl: o.preview_url, country: 'PL', approval, couponAllowed: 'unknown', restrictions: null, trackingUrl: tracking, deeplinkTemplate: null }, name, homepage: o.preview_url, logoUrl: null, categories: [], market };
}

export const espolupraceAdapter: Adapter = {
  id: 'espoluprace',
  network: 'espoluprace',
  hosts: ['api.hasoffers.com'],
  requiredSecrets: ['ESPOLUPRACE_NETWORK_ID', 'ESPOLUPRACE_API_KEY'],
  fullListing: false,
  async fetchCatalog(ctx) {
    const r = await ctx.http.json<{ response?: { status?: number; data?: { data?: Record<string, { Offer?: HoOffer }> | Array<{ Offer?: HoOffer }> } } }>(url(ctx, 'Affiliate_Offer', 'findAll', { limit: 1000, page: 1 }));
    if (r.response?.status !== 1) throw new Error('eSpolupráce: API error');
    const rows = Object.values(r.response.data?.data ?? {}).map((v) => v.Offer).filter((o): o is HoOffer => !!o);
    const entries: CatalogEntry[] = [];
    const skipped: Array<{ externalId: string; reason: string }> = [];
    for (const o of rows) {
      const probe = hoEntry(o, null);
      if ('skip' in probe) {
        if (!probe.skip.startsWith('nie jest PL')) skipped.push({ externalId: o.id, reason: probe.skip });
        continue;
      }
      let tracking: string | null = null;
      if (probe.campaign.approval === 'approved') {
        const t = await ctx.http.json<{ response?: { status?: number; data?: { click_url?: string } } }>(url(ctx, 'Affiliate_Offer', 'generateTrackingLink', { offer_id: o.id }));
        tracking = t.response?.status === 1 ? t.response.data?.click_url ?? null : null;
      }
      const e = hoEntry(o, tracking);
      if (!('skip' in e)) entries.push(e);
    }
    return { entries, skipped };
  },
  async fetchPage(): Promise<PageResult> {
    return { offers: [], skipped: [], nextCursor: null }; // no coupon feed
  },
};
