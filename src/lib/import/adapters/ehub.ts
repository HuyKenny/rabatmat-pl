/**
 * eHUB API v3 (https://api.ehub.cz/v3/publishers/{id}/…). Verified 2026-10-15:
 *  - auth: ?apiKey= query parameter; pagination page + perPage (max 100); offset/limit are ignored
 *  - vouchers?isValid=true → {vouchers:[{id,campaignId,campaignName,code,type,rules,url,destinationUrl,validFrom,validTill,isValid}], totalItems}
 *  - campaigns → {campaigns:[{id,name,web,country,defaultLink,commissionGroups[{status}],restrictions[{name,description}]…}], totalItems}
 *  - membership lives only in commissionGroups[].status === 'approved'
 *  - validFrom/validTill are dates without time (Czech network → Europe/Warsaw, same offset as Bratislava)
 */
import { judgePl } from '../../core/market';
import { parseDiscount, parseMinOrderPln } from '../../core/money';
import { parseFeedDate } from '../../core/dates';
import { normalize, plainText } from '../../core/text';
import type { Adapter, AdapterContext, Approval, CampaignDraft, CatalogEntry, OfferDraft, PageResult } from '../types';
import { hostOf } from '../../core/text';
import { firstSentence } from './util';

const BASE = 'https://api.ehub.cz/v3';
const TZ = 'Europe/Warsaw';

interface EhubCampaign {
  id: string | number;
  logoUrl?: string;
  categories?: Array<{ name?: string }>;
  name?: string;
  web?: string;
  country?: string;
  defaultLink?: string;
  commissionGroups?: Array<{ status?: string }>;
  restrictions?: Array<{ name?: string; description?: string; note?: string | null }>;
}
interface EhubVoucher {
  id: number;
  campaignId: string;
  campaignName?: string;
  code?: string | null;
  type?: string;
  rules?: string | null;
  url?: string | null;
  destinationUrl?: string | null;
  validFrom?: string | null;
  validTill?: string | null;
  isValid?: boolean;
}

function approval(c: EhubCampaign): Approval {
  const st = (c.commissionGroups ?? []).map((g) => g.status);
  if (st.includes('approved')) return 'approved';
  if (st.includes('pending') || st.includes('waiting')) return 'pending';
  if (st.includes('rejected') || st.includes('declined')) return 'rejected';
  return 'not_joined';
}

/** "Propagace na kupónových webech" style restriction = coupon sites not allowed (CZ trap 25. 8. 2026). */
function couponAllowed(c: EhubCampaign): 'yes' | 'no' | 'unknown' {
  for (const r of c.restrictions ?? []) {
    const n = normalize(`${r.name ?? ''} ${r.note ?? ''}`);
    if (/kuponov\w* (web|stran|portal)|propagace na kupon|zakaz kupon|kuponow\w*|portale kuponow|serwis\w* kuponow|zakaz\w* promocj\w* kupon/.test(n)) return 'no';
  }
  return 'unknown';
}

export function ehubCampaign(c: EhubCampaign): CampaignDraft {
  const restrictions = (c.restrictions ?? []).map((r) => [r.name, r.note].filter(Boolean).join(': ')).filter(Boolean).join(' | ') || null;
  return {
    externalId: String(c.id),
    name: plainText(c.name ?? String(c.id), 200),
    webUrl: c.web ?? null,
    country: c.country ?? null,
    approval: approval(c),
    couponAllowed: couponAllowed(c),
    restrictions,
    trackingUrl: c.defaultLink ?? null,
    deeplinkTemplate: c.defaultLink && /click\.php\?/.test(c.defaultLink) ? `${c.defaultLink}&desturl={url}` : null,
  };
}

export function ehubOffer(v: EhubVoucher, camp: CampaignDraft): OfferDraft | { skip: string } {
  const rules = plainText(v.rules ?? '', 1500);
  if (!rules) return { skip: 'brak tekstu oferty' };
  const market = judgePl({ campaignCountry: camp.country, destinationUrl: v.destinationUrl || camp.webUrl, campaignName: camp.name, text: rules, currency: parseDiscount(rules)?.currency ?? null });
  if (market.status === 'rejected') return { skip: `nie dla PL (pominięto): ${market.reasons.join('; ')}` };
  const start = parseFeedDate(v.validFrom, TZ, false);
  const end = parseFeedDate(v.validTill, TZ, true);
  const title = firstSentence(rules, 140);
  const code = v.code?.trim() || null;
  return {
    externalId: String(v.id),
    campaign: camp,
    type: code ? 'code' : 'deal',
    title,
    description: rules.length > title.length + 5 ? rules : null,
    conditions: null,
    code,
    discount: parseDiscount(rules),
    minOrderMinor: parseMinOrderPln(rules),
    startsAt: start?.ts ?? null,
    endsAt: end?.ts ?? null,
    endsDateOnly: end?.dateOnly ?? false,
    sourceTz: TZ,
    targetUrl: v.destinationUrl ?? camp.webUrl,
    affiliateUrl: v.url ?? null,
    exclusive: false,
    market,
    raw: v,
  };
}

async function allCampaigns(ctx: AdapterContext): Promise<EhubCampaign[]> {
  const pid = encodeURIComponent(ctx.secrets.EHUB_PUBLISHER_ID ?? '');
  const key = encodeURIComponent(ctx.secrets.EHUB_API_KEY ?? '');
  const out: EhubCampaign[] = [];
  for (let page = 1; page <= 30; page++) {
    const r = await ctx.http.json<{ campaigns?: EhubCampaign[] }>(`${BASE}/publishers/${pid}/campaigns?apiKey=${key}&perPage=100&page=${page}`);
    out.push(...(r.campaigns ?? []));
    if ((r.campaigns ?? []).length < 100) break;
  }
  return out;
}

export function ehubCatalogEntry(c: EhubCampaign): CatalogEntry | { skip: string } {
  const camp = ehubCampaign(c);
  const host = hostOf(c.web);
  const pl = (c.country ?? '').toUpperCase() === 'PL' || host.endsWith('.pl');
  if (!pl || !c.web) return { skip: 'nie jest PL' };
  const market = judgePl({ campaignCountry: c.country, destinationUrl: c.web, campaignName: camp.name });
  if (market.status === 'rejected') return { skip: `nie dla PL (pominięto): ${market.reasons.join('; ')}` };
  return { campaign: camp, name: camp.name, homepage: c.web, logoUrl: c.logoUrl ?? null, categories: (c.categories ?? []).map((x) => x.name ?? '').filter(Boolean), market };
}

export const ehubAdapter: Adapter = {
  id: 'ehub',
  network: 'ehub',
  hosts: ['api.ehub.cz'],
  requiredSecrets: ['EHUB_PUBLISHER_ID', 'EHUB_API_KEY'],
  fullListing: true,
  async fetchCatalog(ctx) {
    const entries: CatalogEntry[] = [];
    const skipped: Array<{ externalId: string; reason: string }> = [];
    for (const c of await allCampaigns(ctx)) {
      const e = ehubCatalogEntry(c);
      if ('skip' in e) {
        if ((c.country ?? '').toUpperCase() === 'PL') skipped.push({ externalId: String(c.id), reason: e.skip });
      } else entries.push(e);
    }
    return { entries, skipped };
  },
  async fetchPage(ctx: AdapterContext, cursor: string | null): Promise<PageResult> {
    const pid = encodeURIComponent(ctx.secrets.EHUB_PUBLISHER_ID ?? '');
    const key = encodeURIComponent(ctx.secrets.EHUB_API_KEY ?? '');
    // Campaigns (≈ 8 requests) are re-read on every page: pages may run in different invocations.
    const campaigns = new Map<string, CampaignDraft>();
    for (let page = 1; page <= 30; page++) {
      const r = await ctx.http.json<{ campaigns?: EhubCampaign[] }>(`${BASE}/publishers/${pid}/campaigns?apiKey=${key}&perPage=100&page=${page}`);
      const list = r.campaigns ?? [];
      for (const c of list) campaigns.set(String(c.id), ehubCampaign(c));
      if (list.length < 100) break;
    }
    const page = cursor ? Number(cursor) : 1;
    const r = await ctx.http.json<{ vouchers?: EhubVoucher[]; totalItems?: number }>(`${BASE}/publishers/${pid}/vouchers?apiKey=${key}&perPage=100&page=${page}&isValid=true`);
    const list = r.vouchers ?? [];
    const offers: OfferDraft[] = [];
    const skipped: PageResult['skipped'] = [];
    for (const v of list) {
      if (v.isValid === false) continue;
      const camp = campaigns.get(String(v.campaignId));
      if (!camp) {
        skipped.push({ externalId: String(v.id), reason: 'nieznana kampania' });
        continue;
      }
      const o = ehubOffer(v, camp);
      if ('skip' in o) skipped.push({ externalId: String(v.id), reason: o.skip });
      else offers.push(o);
    }
    const plCampaigns = [...campaigns.values()].filter((c) => (c.country ?? '').toUpperCase() === 'PL');
    return { offers, skipped, campaigns: page === 1 ? plCampaigns : [], nextCursor: list.length === 100 ? String(page + 1) : null };
  },
};
