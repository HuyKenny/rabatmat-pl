/**
 * Awin publisher API (verified 2026-11-30). Token never logged: Http error messages carry no URL/headers.
 *  - GET  api.awin.com/publishers/{id}/programmes?relationship=joined → [{id,name,displayUrl,clickThroughUrl,primaryRegion{countryCode},logoUrl,…}]
 *  - POST api.awin.com/publisher/{id}/promotions {filters:{membership:'joined',status:'active'},pagination} → {data:[…],pagination}
 *  - legacy API limit 20 calls/min → >= 3.2 s between calls, programme list cached per process
 */
import { judgePl } from '../../core/market';
import { parseDiscount, parseMinOrderPln } from '../../core/money';
import { parseFeedDate } from '../../core/dates';
import { plainText } from '../../core/text';
import type { Adapter, AdapterContext, CampaignDraft, CatalogEntry, OfferDraft, PageResult } from '../types';
import { firstSentence } from './util';

const BASE = 'https://api.awin.com';
const TZ = 'Europe/Warsaw';
const PAGE_SIZE = 200;
const MIN_GAP_MS = 3200;

/** Advertisers we never publish: licencjapro.pl (software keys), tupolek.pl (medical service, Polish ad restrictions). */
export const AWIN_EXCLUDED = new Set<string>(['125274', '132180']);

export interface AwinProgramme {
  id: number;
  name?: string;
  displayUrl?: string;
  clickThroughUrl?: string;
  primaryRegion?: { countryCode?: string };
  logoUrl?: string;
  primarySector?: string;
}
export interface AwinPromotion {
  promotionId: number;
  type?: string;
  advertiser?: { id?: number };
  title?: string;
  description?: string;
  terms?: string;
  startDate?: string;
  endDate?: string;
  url?: string;
  urlTracking?: string;
  voucher?: { code?: string } | null;
}

export function awinIsPl(p: AwinProgramme): boolean {
  return (p.primaryRegion?.countryCode ?? '').toUpperCase() === 'PL' && !AWIN_EXCLUDED.has(String(p.id));
}

export function awinCampaign(p: AwinProgramme, publisherId: string): CampaignDraft {
  const name = plainText(p.name ?? String(p.id), 200).replace(/\s+PL$/i, '').trim() || String(p.id);
  return {
    externalId: String(p.id),
    name,
    webUrl: p.displayUrl ?? null,
    country: 'PL',
    approval: 'approved',
    couponAllowed: 'yes',
    restrictions: null,
    trackingUrl: p.clickThroughUrl ?? null,
    deeplinkTemplate: `https://www.awin1.com/cread.php?awinmid=${p.id}&awinaffid=${publisherId}&ued={url}`,
  };
}

export function awinCatalogEntry(p: AwinProgramme, publisherId: string): CatalogEntry | { skip: string } {
  if (AWIN_EXCLUDED.has(String(p.id))) return { skip: 'reklamodawca wykluczony' };
  if (!awinIsPl(p) || !p.displayUrl) return { skip: 'nie jest PL' };
  const camp = awinCampaign(p, publisherId);
  const market = judgePl({ campaignCountry: 'PL', destinationUrl: p.displayUrl, campaignName: camp.name });
  if (market.status === 'rejected') return { skip: `nie dla PL (pominięto): ${market.reasons.join('; ')}` };
  return { campaign: camp, name: camp.name, homepage: p.displayUrl, logoUrl: p.logoUrl ?? null, categories: p.primarySector ? [p.primarySector] : [], market };
}

export function awinOffer(v: AwinPromotion, camp: CampaignDraft, now: number): OfferDraft | { skip: string } {
  const title0 = plainText(v.title ?? '', 300);
  const desc = plainText([v.description, v.terms].filter(Boolean).join(' '), 1500);
  const text = [title0, desc].filter(Boolean).join('. ');
  if (!title0 && !desc) return { skip: 'brak tekstu oferty' };
  const start = parseFeedDate(v.startDate, TZ, false);
  const end = parseFeedDate(v.endDate, TZ, true);
  if (end && end.ts < now) return { skip: 'wygasła' };
  const market = judgePl({ campaignCountry: 'PL', destinationUrl: v.url || camp.webUrl, campaignName: camp.name, text, currency: parseDiscount(text)?.currency ?? null });
  if (market.status === 'rejected') return { skip: `nie dla PL (pominięto): ${market.reasons.join('; ')}` };
  const code = v.voucher?.code?.trim() || null;
  const title = title0 ? firstSentence(title0, 140) : firstSentence(desc, 140);
  const description = [title0, desc].filter(Boolean).join(' ').length > title.length + 5 ? (desc || title0) : null;
  return {
    externalId: String(v.promotionId),
    campaign: camp,
    type: code ? 'code' : 'deal',
    title,
    description: description && description !== title ? description : null,
    conditions: null,
    code,
    discount: parseDiscount(text),
    minOrderMinor: parseMinOrderPln(text),
    startsAt: start?.ts ?? null,
    endsAt: end?.ts ?? null,
    endsDateOnly: end?.dateOnly ?? false,
    sourceTz: TZ,
    targetUrl: v.url || camp.webUrl,
    affiliateUrl: v.urlTracking ?? null,
    exclusive: false,
    market,
    raw: v,
  };
}

let lastCall = 0;
async function throttle(): Promise<void> {
  const wait = lastCall + MIN_GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
}
const auth = (ctx: AdapterContext) => ({ authorization: `Bearer ${ctx.secrets.AWIN_API_TOKEN ?? ''}` });
const pid = (ctx: AdapterContext) => encodeURIComponent(ctx.secrets.AWIN_PUBLISHER_ID ?? '');

let progCache: { key: string; at: number; list: AwinProgramme[] } | null = null;
async function programmes(ctx: AdapterContext): Promise<AwinProgramme[]> {
  const key = ctx.secrets.AWIN_PUBLISHER_ID ?? '';
  if (progCache && progCache.key === key && Date.now() - progCache.at < 10 * 60_000) return progCache.list;
  await throttle();
  const list = await ctx.http.json<AwinProgramme[]>(`${BASE}/publishers/${pid(ctx)}/programmes?relationship=joined`, { headers: auth(ctx) });
  progCache = { key, at: Date.now(), list: Array.isArray(list) ? list : [] };
  return progCache.list;
}

export const awinAdapter: Adapter = {
  id: 'awin',
  network: 'awin',
  hosts: ['api.awin.com'],
  requiredSecrets: ['AWIN_API_TOKEN', 'AWIN_PUBLISHER_ID'],
  fullListing: true,
  async fetchCatalog(ctx) {
    const entries: CatalogEntry[] = [];
    const skipped: Array<{ externalId: string; reason: string }> = [];
    for (const p of await programmes(ctx)) {
      if ((p.primaryRegion?.countryCode ?? '').toUpperCase() !== 'PL') continue;
      const e = awinCatalogEntry(p, ctx.secrets.AWIN_PUBLISHER_ID ?? '');
      if ('skip' in e) skipped.push({ externalId: String(p.id), reason: e.skip });
      else entries.push(e);
    }
    return { entries, skipped };
  },
  async fetchPage(ctx, cursor): Promise<PageResult> {
    const publisherId = ctx.secrets.AWIN_PUBLISHER_ID ?? '';
    const campaigns = new Map<string, CampaignDraft>();
    for (const p of await programmes(ctx)) if (awinIsPl(p)) campaigns.set(String(p.id), awinCampaign(p, publisherId));
    const page = cursor ? Number(cursor) : 1;
    await throttle();
    const r = await ctx.http.json<{ data?: AwinPromotion[] }>(`${BASE}/publisher/${pid(ctx)}/promotions`, {
      method: 'POST',
      headers: { ...auth(ctx), 'content-type': 'application/json' },
      body: JSON.stringify({ filters: { membership: 'joined', status: 'active' }, pagination: { page, pageSize: PAGE_SIZE } }),
    });
    const list = r.data ?? [];
    const offers: OfferDraft[] = [];
    const skipped: PageResult['skipped'] = [];
    for (const v of list) {
      const camp = campaigns.get(String(v.advertiser?.id ?? ''));
      if (!camp) continue; // not a PL programme / excluded advertiser: silently out of scope
      const o = awinOffer(v, camp, ctx.now);
      if ('skip' in o) skipped.push({ externalId: String(v.promotionId), reason: o.skip });
      else offers.push(o);
    }
    return { offers, skipped, campaigns: page === 1 ? [...campaigns.values()] : [], nextCursor: list.length >= PAGE_SIZE ? String(page + 1) : null };
  },
};
