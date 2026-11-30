/**
 * AffiliatePort / AffiliateClub public coupon feed (https://board.affiliateclub.cz/api/public/coupons).
 * Verified 2026-10-15: JSON array of {id, locale, type: offer|coupon, offerId, offerName, name, code, value,
 * conditions, network, url, validFrom, validTill} — 455 rows, 75 with locale 'pl'. No auth; needs a browser-like
 * request with Referer (bot protection answers 404 to HEAD/curl defaults). Dates 'YYYY-MM-DD HH:MM:SS' without
 * zone (Czech network → Europe/Warsaw). Tracking link https://tracking.affiliateport.eu/click?o={offerId}&a={partner}
 * — the network ignores url= deep links, so every offer lands on the shop's default page.
 * The feed lists every coupon of the network (not only approved ones) → campaign approval stays 'unknown'
 * until an editor confirms it in the admin.
 */
import { judgePl } from '../../core/market';
import { parseDiscount, parseMinOrderPln } from '../../core/money';
import { parseFeedDate } from '../../core/dates';
import { plainText } from '../../core/text';
import type { Adapter, AdapterContext, Approval, CampaignDraft, CatalogEntry, OfferDraft, PageResult } from '../types';
import { hostOf } from '../../core/text';

const TZ = 'Europe/Warsaw';

export interface ApCoupon {
  id: string | number;
  locale?: string;
  type?: string;
  offerId?: string | number;
  offerName?: string;
  name?: string;
  code?: string | null;
  value?: string | null;
  conditions?: string | null;
  network?: string;
  url?: string | null;
  validFrom?: string | null;
  validTill?: string | null;
}

export function apOffer(c: ApCoupon, partnerId: string | undefined): OfferDraft | { skip: string } {
  if ((c.locale ?? '').toLowerCase() !== 'pl') return { skip: `locale ${c.locale ?? '?'}` };
  const name = plainText(c.name ?? '', 300);
  if (!name || !c.offerId) return { skip: 'brak nazwy lub offerId' };
  const conditions = plainText(c.conditions ?? '', 1000) || null;
  const text = [name, c.value, conditions].filter(Boolean).join(' ');
  const market = judgePl({ locale: c.locale, destinationUrl: c.url, campaignName: c.offerName, text, currency: parseDiscount(text)?.currency ?? null });
  if (market.status === 'rejected') return { skip: `nie dla PL (pominięto): ${market.reasons.join('; ')}` };
  const code = c.code?.trim() || null;
  const start = parseFeedDate(c.validFrom, TZ, false);
  const end = parseFeedDate(c.validTill, TZ, true);
  const camp: CampaignDraft = {
    externalId: String(c.offerId),
    name: plainText(c.offerName ?? String(c.offerId), 200),
    webUrl: c.url ?? null,
    country: null,
    approval: 'unknown',
    couponAllowed: 'unknown',
    restrictions: c.network && c.network !== 'affilclub' ? `sub-network: ${c.network}` : null,
    trackingUrl: partnerId ? `https://tracking.affiliateport.eu/click?o=${encodeURIComponent(String(c.offerId))}&a=${encodeURIComponent(partnerId)}` : null,
    deeplinkTemplate: null,
  };
  return {
    externalId: String(c.id),
    campaign: camp,
    type: code ? 'code' : 'deal',
    title: name,
    description: null,
    conditions: conditions && conditions !== name ? conditions : null,
    code,
    discount: parseDiscount(`${c.value ?? ''} ${name}`),
    minOrderMinor: parseMinOrderPln(text),
    startsAt: start?.ts ?? null,
    endsAt: end?.ts ?? null,
    endsDateOnly: end?.dateOnly ?? false,
    sourceTz: TZ,
    targetUrl: c.url ?? null,
    affiliateUrl: camp.trackingUrl,
    exclusive: false,
    market,
    raw: c,
  };
}

interface ScaleoOffer {
  id: string | number;
  title?: string;
  image?: string | null;
  tracking_link?: string | null;
  links?: Array<{ url?: string; preview?: string }> | string;
  geo?: { allowed?: Array<{ code?: string }> } | string;
  /** Real Scaleo shape (verified 30. 11. 2026): targeting = {geo:{allowed:"Poland;Czech Republic"}}, sometimes a JSON string. */
  targeting?: { geo?: { allowed?: string } } | string;
  traffic_types_selected?: Array<{ title?: string }> | string;
  categories?: Array<{ title?: string }> | string;
  visible_type_selected?: Array<{ availability?: string }> | string;
}

/** Scaleo returns some arrays as Python-style strings ("[{'id': 1, ...}]"). */
function pyList(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (typeof v !== 'string' || !v.trim()) return [];
  try {
    return JSON.parse(v.replace(/'/g, '"').replace(/\bNone\b/g, 'null').replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false')) as unknown[];
  } catch {
    return [];
  }
}

export function apCatalogEntry(o: ScaleoOffer): CatalogEntry | { skip: string } {
  const links = pyList(o.links) as Array<{ url?: string; preview?: string }>;
  const url = links[0]?.url || links[0]?.preview || '';
  const host = hostOf(url);
  const geoCodes = (typeof o.geo === 'object' && o.geo ? o.geo.allowed ?? [] : (pyList(o.geo) as Array<{ code?: string }>)).map((g) => g.code ?? '');
  let targeting: { geo?: { allowed?: string } } = {};
  try {
    targeting = typeof o.targeting === 'string' ? (JSON.parse(o.targeting) as typeof targeting) : o.targeting ?? {};
  } catch {
    /* no targeting info */
  }
  const geoNames = (targeting.geo?.allowed ?? '').split(';').map((x) => x.trim());
  const plGeo = geoCodes.includes('PL') || geoNames.includes('Poland');
  if (!url || !(host.endsWith('.pl') || plGeo)) return { skip: 'nie jest PL' };
  // rabatmat.pl is for Polish shops only: Czech / Slovak storefronts never belong here (Kenny 30. 11. 2026)
  if (/\.(cz|sk)$/.test(host)) return { skip: 'sklep czeski/słowacki (nie dla PL)' };
  // programmes that do not allow coupon sites cannot be listed here
  const traffic = typeof o.traffic_types_selected === 'string' ? (() => { try { return JSON.parse(o.traffic_types_selected as string) as Array<{ title?: string }>; } catch { return []; } })() : o.traffic_types_selected ?? [];
  if (traffic.length && !traffic.some((t) => /coupon/i.test(t.title ?? ''))) return { skip: 'program bez zgody na strony kuponowe' };
  const avail = (pyList(o.visible_type_selected) as Array<{ availability?: string }>)[0]?.availability ?? '';
  const approval: Approval = avail === 'approved' ? 'approved' : avail === 'pending' ? 'pending' : avail === 'rejected' ? 'rejected' : 'not_joined';
  const name = plainText(o.title ?? host, 160).replace(/\s+(PL|CZ\/PL)$/i, '');
  const market = judgePl({ campaignCountry: plGeo ? 'PL' : null, destinationUrl: url, campaignName: o.title });
  if (market.status === 'rejected') return { skip: `nie dla PL (pominięto): ${market.reasons.join('; ')}` };
  return {
    campaign: { externalId: String(o.id), name, webUrl: url, country: plGeo ? 'PL' : null, approval, couponAllowed: 'unknown', restrictions: null, trackingUrl: o.tracking_link ?? null, deeplinkTemplate: null },
    name,
    homepage: url,
    logoUrl: o.image ?? null,
    categories: (pyList(o.categories) as Array<{ title?: string }>).map((c) => c.title ?? '').filter(Boolean),
    market,
  };
}

export const affiliateportAdapter: Adapter = {
  id: 'affiliateport',
  network: 'affiliateport',
  hosts: ['board.affiliateclub.cz', 'affiliateport.scaletrk.com'],
  requiredSecrets: [],
  fullListing: true,
  async fetchCatalog(ctx) {
    const key = ctx.secrets.AFFILIATEPORT_API_KEY_FULL;
    if (!key) throw new Error('AffiliatePort: missing AFFILIATEPORT_API_KEY_FULL');
    const entries: CatalogEntry[] = [];
    const skipped: Array<{ externalId: string; reason: string }> = [];
    for (let page = 1; page <= 30; page++) {
      const r = await ctx.http.json<{ info?: { offers?: ScaleoOffer[] } }>(`https://affiliateport.scaletrk.com/api/v2/affiliate/offers?api-key=${encodeURIComponent(key)}&page=${page}&perPage=100`);
      const list = r.info?.offers ?? [];
      for (const o of list) {
        const e = apCatalogEntry(o);
        if ('skip' in e) {
          if (!e.skip.startsWith('nie jest PL')) skipped.push({ externalId: String(o.id), reason: e.skip });
        } else entries.push(e);
      }
      if (list.length < 100) break;
    }
    return { entries, skipped };
  },
  async fetchPage(ctx: AdapterContext): Promise<PageResult> {
    const data = await ctx.http.json<ApCoupon[] | { data?: ApCoupon[] }>('https://board.affiliateclub.cz/api/public/coupons', {
      headers: { referer: 'https://rabatmat.pl/', 'user-agent': 'Mozilla/5.0 (compatible; RabatmatPL-import/1.0)' },
    });
    const list = Array.isArray(data) ? data : data.data ?? [];
    if (!Array.isArray(list)) throw new Error('AffiliatePort: unexpected response');
    const offers: OfferDraft[] = [];
    const skipped: PageResult['skipped'] = [];
    for (const c of list) {
      const o = apOffer(c, ctx.secrets.AFFILIATEPORT_PARTNER_ID);
      if ('skip' in o) {
        if (!o.skip.startsWith('locale')) skipped.push({ externalId: String(c.id), reason: o.skip });
      } else offers.push(o);
    }
    return { offers, skipped, nextCursor: null };
  },
};
