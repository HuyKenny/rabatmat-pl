/**
 * Dognet API (https://api.app.dognet.com/api/v1). Verified 2026-10-15 with the kuponmat.cz channel:
 *  - POST /auth/login {email,password} → {success, token, user}; then Authorization: Bearer
 *  - GET /ad-channels → our channel by code; POST /coupons/filter {ad_channel_id, from_joined_campaigns:true,
 *    filter:[{validity:{eq:'present'}}], expand:'campaign'} ?page&per-page → {data:[…], meta:{last_page,total}}
 *  - coupon: {id, campaign_id, code, countries[], description, discount_value, url (go.dognet.com/?…&url=), valid_from,
 *    valid_to, campaign:{id,name,url}}
 * The channel is registered for kuponmat.cz and joined only 7 PL campaigns → the 'dognet-sk' source stays
 * disabled until rabatmat.pl has its own channel (docs/BLOCKERS.md). Links on go.dognet.com ARE affiliate links.
 */
import { judgePl } from '../../core/market';
import { parseDiscount, parseMinOrderPln } from '../../core/money';
import { parseFeedDate } from '../../core/dates';
import { plainText } from '../../core/text';
import type { Adapter, AdapterContext, CampaignDraft, CatalogEntry, OfferDraft, PageResult } from '../types';
import { hostOf } from '../../core/text';

const BASE = 'https://api.app.dognet.com/api/v1';
const TZ = 'Europe/Bratislava';

interface DognetCoupon {
  id: number;
  campaign_id: number;
  code?: string | null;
  countries?: Array<{ code?: string } | string> | null;
  description?: string | null;
  detailed_description?: string | null;
  url?: string | null;
  valid_from?: string | null;
  valid_to?: string | null;
  campaign?: { id: number; name?: string; url?: string } | null;
}

function destOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).searchParams.get('url');
  } catch {
    return null;
  }
}

export function dognetOffer(c: DognetCoupon): OfferDraft | { skip: string } {
  const text = plainText(c.description ?? '', 1500);
  if (!text) return { skip: 'brak tekstu oferty' };
  const rawCountries = Array.isArray(c.countries) ? c.countries : c.countries && typeof c.countries === 'object' ? Object.values(c.countries as Record<string, unknown>) : typeof c.countries === 'string' ? [c.countries] : [];
  const countries = rawCountries.map((x) => (typeof x === 'string' ? x : (x as { code?: string } | null)?.code ?? '')).filter(Boolean);
  const dest = destOf(c.url) ?? c.campaign?.url ?? null;
  const market = judgePl({ targetedCountries: countries.length ? countries : null, destinationUrl: dest, campaignName: c.campaign?.name, text, currency: parseDiscount(text)?.currency ?? null });
  if (market.status === 'rejected') return { skip: `nie dla PL (pominięto): ${market.reasons.join('; ')}` };
  const camp: CampaignDraft = {
    externalId: String(c.campaign_id),
    name: plainText(c.campaign?.name ?? String(c.campaign_id), 200).replace(/\s*\(oryginaln[a-z]*[^)]*\)/i, ''),
    webUrl: c.campaign?.url ?? null,
    country: countries.join(', ') || null,
    approval: 'approved', // from_joined_campaigns = true
    couponAllowed: 'unknown',
    restrictions: null,
    trackingUrl: null,
    deeplinkTemplate: null,
  };
  const code = c.code?.trim() || null;
  const start = parseFeedDate(c.valid_from, TZ, false);
  const end = parseFeedDate(c.valid_to, TZ, true);
  return {
    externalId: String(c.id),
    campaign: camp,
    type: code ? 'code' : 'deal',
    title: text.length > 160 ? text.slice(0, 157) + '…' : text,
    description: plainText(c.detailed_description ?? '', 1500) || null,
    conditions: null,
    code,
    discount: parseDiscount(text),
    minOrderMinor: parseMinOrderPln(text),
    startsAt: start?.ts ?? null,
    endsAt: end?.ts ?? null,
    endsDateOnly: end?.dateOnly ?? false,
    sourceTz: TZ,
    targetUrl: dest,
    affiliateUrl: c.url ?? null,
    exclusive: false,
    market,
    raw: c,
  };
}

interface DognetCampaign {
  id: number;
  name?: string;
  url?: string;
  logo_url?: string | null;
  countries?: Array<{ code?: string }>;
  campaign_categories?: Array<{ name?: string }>;
}

export const dognetAdapter: Adapter = {
  id: 'dognet',
  network: 'dognet',
  hosts: ['api.app.dognet.com'],
  requiredSecrets: ['DOGNET_EMAIL', 'DOGNET_PASSWORD', 'DOGNET_CHANNEL_CODE'],
  fullListing: true,
  /** Campaigns joined by our channel (ad_channel_in_campaign_status = 1) that target PL or live on a .pl domain. */
  async fetchCatalog(ctx) {
    const login = await ctx.http.json<{ token?: string }>(`${BASE}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: ctx.secrets.DOGNET_EMAIL, password: ctx.secrets.DOGNET_PASSWORD }) });
    if (!login.token) throw new Error('Dognet: login failed');
    const auth = { authorization: `Bearer ${login.token}`, 'content-type': 'application/json' };
    const ch = await ctx.http.json<{ data?: Array<{ id: number; code?: string }> }>(`${BASE}/ad-channels?page=1&per-page=50`, { headers: auth });
    const channel = (ch.data ?? []).find((c) => (c.code ?? '').toLowerCase() === (ctx.secrets.DOGNET_CHANNEL_CODE ?? '').toLowerCase());
    if (!channel) throw new Error('Dognet: channel not found');
    const camps: DognetCampaign[] = [];
    for (let page = 1; page <= 30; page++) {
      const r = await ctx.http.json<{ data?: DognetCampaign[]; meta?: { last_page?: number } }>(`${BASE}/campaigns/mine/filter?page=${page}&per-page=50`, {
        method: 'POST', headers: auth,
        body: JSON.stringify({ filter: [{ ad_channel_id: { eq: channel.id } }, { ad_channel_in_campaign_status: { eq: 1 } }], expand: 'campaignCategories,countries' }),
      });
      camps.push(...(r.data ?? []));
      if (page >= Number(r.meta?.last_page ?? page)) break;
    }
    const entries: CatalogEntry[] = [];
    const skipped: Array<{ externalId: string; reason: string }> = [];
    for (const c of camps) {
      const codes = (c.countries ?? []).map((x) => x.code ?? '');
      const host = hostOf(c.url);
      if (!c.url || !(codes.includes('PL') || host.endsWith('.pl'))) continue;
      const market = judgePl({ targetedCountries: codes.length ? codes : null, destinationUrl: c.url, campaignName: c.name });
      if (market.status === 'rejected') {
        skipped.push({ externalId: String(c.id), reason: `nie dla PL (pominięto): ${market.reasons.join('; ')}` });
        continue;
      }
      let tracking: string | null = null;
      try {
        const g = await ctx.http.json<Record<string, unknown>>(`${BASE}/campaigns/links/generate`, { method: 'POST', headers: auth, body: JSON.stringify({ ad_channel_id: channel.id, campaign_id: c.id, destination_url: c.url, url_type: 3 }) });
        tracking = /https:\/\/go\.dognet\.com\/[^"'\s<>]+/.exec(JSON.stringify(g))?.[0]?.replace(/\\u0026/g, '&') ?? null;
      } catch {
        skipped.push({ externalId: String(c.id), reason: 'nie udało się wygenerować linku' });
      }
      const name = plainText(c.name ?? host, 160).replace(/\s*\(oryginaln[a-z]*[^)]*\)/i, '');
      entries.push({
        campaign: { externalId: String(c.id), name, webUrl: c.url, country: codes.join(', ') || null, approval: 'approved', couponAllowed: 'unknown', restrictions: null, trackingUrl: tracking, deeplinkTemplate: tracking ? tracking.replace(/([?&]url=)[^&]*/, '$1{url}') : null },
        name, homepage: c.url, logoUrl: c.logo_url ?? null, categories: (c.campaign_categories ?? []).map((x) => x.name ?? '').filter(Boolean), market,
      });
    }
    return { entries, skipped };
  },
  async fetchPage(ctx: AdapterContext, cursor: string | null): Promise<PageResult> {
    const login = await ctx.http.json<{ token?: string }>(`${BASE}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: ctx.secrets.DOGNET_EMAIL, password: ctx.secrets.DOGNET_PASSWORD }),
    });
    if (!login.token) throw new Error('Dognet: login failed');
    const auth = { authorization: `Bearer ${login.token}`, 'content-type': 'application/json' };
    const ch = await ctx.http.json<{ data?: Array<{ id: number; code?: string }> }>(`${BASE}/ad-channels?page=1&per-page=50`, { headers: auth });
    const channel = (ch.data ?? []).find((c) => (c.code ?? '').toLowerCase() === (ctx.secrets.DOGNET_CHANNEL_CODE ?? '').toLowerCase());
    if (!channel) throw new Error('Dognet: channel not found');
    const page = cursor ? Number(cursor) : 1;
    const r = await ctx.http.json<{ data?: DognetCoupon[]; meta?: { last_page?: number } }>(`${BASE}/coupons/filter?page=${page}&per-page=50`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ ad_channel_id: channel.id, from_joined_campaigns: true, filter: [{ validity: { eq: 'present' } }], expand: 'campaign' }),
    });
    const offers: OfferDraft[] = [];
    const skipped: PageResult['skipped'] = [];
    for (const c of r.data ?? []) {
      const o = dognetOffer(c);
      if ('skip' in o) skipped.push({ externalId: String(c.id), reason: o.skip });
      else offers.push(o);
    }
    const last = Number(r.meta?.last_page ?? page);
    return { offers, skipped, nextCursor: page < last ? String(page + 1) : null };
  },
};
