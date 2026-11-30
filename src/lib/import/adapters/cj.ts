/**
 * CJ link-search v2 (https://link-search.api.cj.com/v2/link-search), XML. Verified 2026-10-15:
 *  - auth: Authorization: Bearer <personal access token>; website-id = the PID links are generated for
 *  - advertiser-ids=joined → only programs we are joined to (relationship-status 'joined')
 *  - promotion-type 'coupon' and 'free shipping'; records-per-page 100; total-matched in <links>
 *  - promotion-start/end-date like '2026-12-30 23:00:00.0' are UTC (= midnight CET in the sample)
 *  - no country filter in the API: targeted-countries per link ('CZ, PL') decides the market
 *  - clickUrl = tracking link; deep links: clickUrl?url=<encoded> when allow-deep-linking=true
 */
import { judgePl } from '../../core/market';
import { parseDiscount, parseMinOrderPln } from '../../core/money';
import { parseFeedDate } from '../../core/dates';
import { plainText } from '../../core/text';
import type { Adapter, AdapterContext, CampaignDraft, CatalogEntry, OfferDraft, PageResult } from '../types';
import { hostOf } from '../../core/text';
import { xmlRecords } from './util';

// coupon codes first, then non-code promotions (free shipping, sales/discounts, seasonal campaigns) — all filtered to PL below
const TYPES = ['coupon', 'free shipping', 'sale/discount', 'seasonal link'] as const;

export function cjOffer(l: Record<string, string>): OfferDraft | { skip: string } {
  const id = l['link-id'];
  if (!id) return { skip: 'brak link-id' };
  const targeted = (l['targeted-countries'] ?? '').split(',').map((s) => s.trim()).filter((s) => s && s !== 'null');
  const text = plainText(l['description'] || l['link-name'] || '', 1500);
  if (!text) return { skip: 'brak tekstu oferty' };
  const camp: CampaignDraft = {
    externalId: l['advertiser-id'] ?? '',
    name: plainText(l['advertiser-name'] ?? '', 200),
    webUrl: null,
    country: null,
    approval: l['relationship-status'] === 'joined' ? 'approved' : 'not_joined',
    couponAllowed: 'unknown',
    restrictions: null,
    trackingUrl: null,
    deeplinkTemplate: null,
  };
  const market = judgePl({ targetedCountries: targeted, destinationUrl: l['destination'], campaignName: camp.name, text, currency: parseDiscount(text)?.currency ?? null });
  if (market.status === 'rejected') return { skip: `nie dla PL (pominięto): ${market.reasons.join('; ')}` };
  const code = l['coupon-code']?.trim() || null;
  const start = parseFeedDate(l['promotion-start-date'], 'UTC', false);
  const end = parseFeedDate(l['promotion-end-date'], 'UTC', true);
  const click = l['clickUrl'] || null;
  if (click && l['allow-deep-linking'] === 'true') camp.deeplinkTemplate = `${click}?url={url}`;
  camp.trackingUrl = click;
  const title = plainText(text.replace(/^[^_]{2,30}_/, ''), 160);
  return {
    externalId: id,
    campaign: camp,
    type: code ? 'code' : 'deal',
    title,
    description: text !== title ? text : null,
    conditions: null,
    code,
    discount: parseDiscount(text) ?? (l['promotion-type']?.toLowerCase() === 'free shipping' ? { kind: 'free_shipping', value: null, currency: null, upTo: false } : null),
    minOrderMinor: parseMinOrderPln(text),
    startsAt: start?.ts ?? null,
    endsAt: end?.ts ?? null,
    endsDateOnly: false,
    sourceTz: 'UTC',
    targetUrl: l['destination'] || null,
    affiliateUrl: click,
    exclusive: false,
    market,
    raw: { ...l, 'link-code-html': undefined, 'link-code-javascript': undefined },
  };
}

interface CjAdvertiser { 'advertiser-id'?: string; 'advertiser-name'?: string; 'program-url'?: string; 'relationship-status'?: string }

/** CJ names its programs after the shop: ".pl" in the URL or "PL" / "CZ/PL" in the name marks a Polish shop. */
export function cjIsSk(a: CjAdvertiser): boolean {
  const host = hostOf(a['program-url']);
  return host.endsWith('.pl') || /(^|[\s/(-])PL($|[\s/)-])|\.pl\b|polsk|poland|polish/i.test(a['advertiser-name'] ?? '');
}

export const cjAdapter: Adapter = {
  id: 'cj',
  network: 'cj',
  hosts: ['link-search.api.cj.com', 'advertiser-lookup.api.cj.com'],
  requiredSecrets: ['CJ_API_KEY', 'CJ_WEBSITE_ID'],
  fullListing: true,
  /**
   * Joined programs (advertiser-lookup) that are Slovak shops; one link-search per shop gives the tracking link
   * (clickUrl, deep links via ?url=). Shops with no link stay without a tracking URL → review.
   */
  async fetchCatalog(ctx) {
    const cid = ctx.secrets.CJ_CID || '4867607';
    const auth = { authorization: `Bearer ${ctx.secrets.CJ_API_KEY ?? ''}` };
    const advertisers: CjAdvertiser[] = [];
    for (let p = 1; p <= 20; p++) {
      const xml = await ctx.http.text(`https://advertiser-lookup.api.cj.com/v2/advertiser-lookup?${new URLSearchParams({ 'requestor-cid': cid, 'advertiser-ids': 'joined', 'records-per-page': '100', 'page-number': String(p) })}`, { headers: auth });
      const rows = xmlRecords(xml, 'advertiser') as CjAdvertiser[];
      advertisers.push(...rows);
      const total = Number(/total-matched="(\d+)"/.exec(xml)?.[1] ?? '0');
      if (!rows.length || advertisers.length >= total) break;
    }
    const entries: CatalogEntry[] = [];
    const skipped: Array<{ externalId: string; reason: string }> = [];
    for (const a of advertisers) {
      const id = a['advertiser-id'] ?? '';
      if (!id || !cjIsSk(a)) continue;
      const url = a['program-url'] ?? '';
      const market = judgePl({ destinationUrl: url, campaignName: a['advertiser-name'], campaignCountry: /(^|[\s/(-])PL($|[\s/)-])/.test(a['advertiser-name'] ?? '') ? 'PL' : null });
      if (market.status === 'rejected') {
        skipped.push({ externalId: id, reason: `nie dla PL (pominięto): ${market.reasons.join('; ')}` });
        continue;
      }
      let click: string | null = null;
      let deep = false;
      try {
        const xml = await ctx.http.text(`https://link-search.api.cj.com/v2/link-search?${new URLSearchParams({ 'website-id': ctx.secrets.CJ_WEBSITE_ID ?? '', 'advertiser-ids': id, 'link-type': 'Text Link', 'records-per-page': '1', 'page-number': '1' })}`, { headers: auth });
        const link = xmlRecords(xml, 'link')[0];
        click = link?.['clickUrl'] || null;
        deep = link?.['allow-deep-linking'] === 'true';
      } catch (e) {
        skipped.push({ externalId: id, reason: `nie udało się wczytać linku: ${e instanceof Error ? e.message.slice(0, 80) : 'chyba'}` });
      }
      const name = plainText(a['advertiser-name'] ?? id, 160).replace(/\s+(Europe|EU|CZ\/PL|PL\/CZ|PL)$/i, '');
      entries.push({
        campaign: { externalId: id, name, webUrl: url, country: null, approval: a['relationship-status'] === 'joined' ? 'approved' : 'not_joined', couponAllowed: 'unknown', restrictions: null, trackingUrl: click, deeplinkTemplate: click && deep ? `${click}?url={url}` : null },
        name, homepage: url, logoUrl: null, categories: [], market,
      });
    }
    return { entries, skipped };
  },
  async fetchPage(ctx: AdapterContext, cursor: string | null): Promise<PageResult> {
    const [ti, p] = (cursor ?? '0:1').split(':').map(Number) as [number, number];
    const type = TYPES[ti]!;
    const q = new URLSearchParams({ 'website-id': ctx.secrets.CJ_WEBSITE_ID ?? '', 'promotion-type': type, 'advertiser-ids': 'joined', 'records-per-page': '100', 'page-number': String(p) });
    const xml = await ctx.http.text(`https://link-search.api.cj.com/v2/link-search?${q}`, { headers: { authorization: `Bearer ${ctx.secrets.CJ_API_KEY ?? ''}` } });
    const total = Number(/total-matched="(\d+)"/.exec(xml)?.[1] ?? '0');
    if (!/<cj-api>/.test(xml)) throw new Error('CJ: unexpected response');
    const offers: OfferDraft[] = [];
    const skipped: PageResult['skipped'] = [];
    for (const l of xmlRecords(xml, 'link')) {
      const o = cjOffer(l);
      if ('skip' in o) skipped.push({ externalId: l['link-id'] ?? '', reason: o.skip });
      else offers.push(o);
    }
    const morePages = p * 100 < total && p < 20;
    const next = morePages ? `${ti}:${p + 1}` : ti + 1 < TYPES.length ? `${ti + 1}:1` : null;
    return { offers, skipped, nextCursor: next };
  },
};
