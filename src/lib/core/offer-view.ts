/**
 * Presentation logic shared by coupon rows, cards and the hero (port of kuponmat.cz redesign.php):
 * value stub, expiry label, coupon groups on the store page. Only real data — never invented numbers.
 */
import { daysLeft, dm } from './dates';
import { formatPln, formatPercent, parseDiscount } from './money';
import { normalizeTitle, type TitleCtx } from './polish-title';
import { normalize } from './text';
import { t } from '../../i18n/pl';

export type OfferType = 'code' | 'deal' | 'printable' | 'bonus';

export interface ValueStub { small: string; big: string; kind: 'pct' | 'eur' | 'text' | 'type' }

/** Value shown on the coupon stub: structured discount first, otherwise what the title says. */
export function valueStub(o: { title: string; type: OfferType; discount_kind?: string | null; discount_value?: number | null; currency?: string | null }): ValueStub {
  if (o.discount_kind === 'percent' && o.discount_value) return { small: t.value.discount, big: formatPercent(o.discount_value), kind: 'pct' };
  if (o.discount_kind === 'amount' && o.discount_value && o.currency === 'PLN') return { small: t.value.discount, big: formatPln(o.discount_value), kind: 'eur' };
  if (o.discount_kind === 'free_shipping') return { small: '', big: t.value.freeShipping, kind: 'text' };
  const d = parseDiscount(o.title);
  if (d?.kind === 'percent' && d.value) return { small: d.upTo ? t.value.upTo : t.value.discount, big: formatPercent(d.value), kind: 'pct' };
  if (d?.kind === 'amount' && d.value && d.currency === 'PLN') return { small: d.upTo ? t.value.upTo : t.value.discount, big: formatPln(d.value), kind: 'eur' };
  if (d?.kind === 'free_shipping') return { small: '', big: t.value.freeShipping, kind: 'text' };
  const plus = /\b(\d)\s*\+\s*(\d)\b/.exec(o.title);
  if (plus) return { small: t.value.deal, big: `${plus[1]}+${plus[2]}`, kind: 'pct' };
  if (d?.kind === 'gift') return { small: '', big: t.value.gift, kind: 'text' };
  if (/\b(za darmo|gratis|darmowy|darmowa|darmowe)\b/i.test(o.title)) return { small: '', big: t.value.free, kind: 'text' };
  if (o.type === 'bonus') return { small: '', big: t.value.bonus, kind: 'type' };
  if (o.type === 'deal') return { small: '', big: t.value.dealType, kind: 'type' };
  return { small: '', big: t.value.code, kind: 'type' };
}

export interface ExpiryLabel { text: string; cls: string; ts: number | null }

/**
 * Expiry label. Without an end date we only say "Overené {deň}" when a human verified the offer;
 * the last import time is NOT a verification (shown nowhere as such).
 */
export function expiryLabel(o: { ends_at: number | null; verify_status?: string | null; verified_at?: number | null }, now: number): ExpiryLabel {
  const ts = o.ends_at;
  if (!ts) {
    if (o.verify_status === 'verified' && o.verified_at) return { text: t.expiry.verified(dm(o.verified_at)), cls: 'km-expire km-expire--ok', ts: null };
    return { text: t.expiry.none, cls: 'km-expire km-expire--none', ts: null };
  }
  if (ts <= now) return { text: t.expiry.ended(dm(ts)), cls: 'km-expire expired', ts };
  if (ts - now < 86_400) return { text: t.expiry.hours(Math.ceil((ts - now) / 3600)), cls: 'km-expire soon km-expire--live', ts };
  const days = daysLeft(ts, now);
  if (days <= 0) return { text: t.expiry.today, cls: 'km-expire soon', ts };
  if (days <= 7) return { text: days === 1 ? t.expiry.tomorrow : t.expiry.inDays(days), cls: 'km-expire soon', ts };
  return { text: t.expiry.until(dm(ts)), cls: 'km-expire', ts };
}

export type OfferState = 'upcoming' | 'active' | 'expired';
export function offerState(o: { starts_at: number | null; ends_at: number | null }, now: number): OfferState {
  if (o.ends_at && o.ends_at <= now) return 'expired';
  if (o.starts_at && o.starts_at > now) return 'upcoming';
  return 'active';
}

export type GroupKey = 'kody' | 'doprava' | 'newsletter' | 'klub' | 'vypredaj' | 'splatky' | 'vratenie' | 'ostatne';
export const GROUP_ORDER: GroupKey[] = ['kody', 'doprava', 'newsletter', 'klub', 'vypredaj', 'splatky', 'vratenie', 'ostatne'];

/** Thematic group on the store page — only by the real title/code (port of kuponmat_v2_coupon_group). */
export function offerGroup(o: { code?: string | null; has_code?: number; title: string }): GroupKey {
  if (o.has_code || (o.code && o.code.trim())) return 'kody';
  const s = normalize(o.title);
  if (/dostaw|przesylk|wysylk|kurier|paczkomat|odbior osobist|punkt odbioru/.test(s)) return 'doprava';
  if (/newsletter|zapis|pierwsze zakupy|pierwsze zamowienie|pierwszy zakup|rejestrac|powitaln/.test(s)) return 'newsletter';
  if (/klub|lojalnosc|bonus|punkty|program|cashback|karta|czlonkostw|aplikac/.test(s)) return 'klub';
  if (/zwrot|zwroc|reklamac|gwarancj|wymian/.test(s)) return 'vratenie';
  if (/rat[ay]|platnos|bon\b|bony|karta podarunk|voucher/.test(s)) return 'splatky';
  if (/wyprzedaz|outlet|promocj|przecen|rabat|okazj|obnizk/.test(s)) return 'vypredaj';
  return 'ostatne';
}

/** Groups offers like CZ: only when ≥ 6 offers in ≥ 2 groups; singletons (except codes/shipping) merge into "ostatné". */
type Valued = { code?: string | null; has_code?: number; title: string; discount_kind?: string | null; discount_value?: number | null; currency?: string | null };
/** A percentage or PLN-amount discount — the offers that bring the clicks (same rule as OFFER_ORDER in repo.ts). */
export function isValueOffer(o: Pick<Valued, 'discount_kind' | 'discount_value' | 'currency'>): boolean {
  return !!o.discount_value && o.discount_value > 0 && (o.discount_kind === 'percent' || (o.discount_kind === 'amount' && o.currency === 'PLN'));
}

export function groupOffers<T extends Valued>(offers: T[]): Array<{ key: GroupKey; items: T[] }> | null {
  if (offers.length < 6) return null;
  const map = new Map<GroupKey, T[]>();
  for (const o of offers) {
    const g = offerGroup(o);
    map.set(g, [...(map.get(g) ?? []), o]);
  }
  for (const k of ['newsletter', 'klub', 'vypredaj', 'splatky', 'vratenie'] as GroupKey[]) {
    const items = map.get(k);
    if (items && items.length < 2) {
      map.set('ostatne', [...(map.get('ostatne') ?? []), ...items]);
      map.delete(k);
    }
  }
  if (map.size < 2) return null;
  // codes stay first; then the groups that hold a percentage/EUR discount, then the rest (shipping, club, returns, …) — each in GROUP_ORDER
  const present = GROUP_ORDER.filter((k) => map.has(k));
  const hasValue = (k: GroupKey) => map.get(k)!.some(isValueOffer);
  const ordered = [...present.filter((k) => k === 'kody'), ...present.filter((k) => k !== 'kody' && hasValue(k)), ...present.filter((k) => k !== 'kody' && !hasValue(k))];
  return ordered.map((k) => ({ key: k, items: map.get(k)! }));
}

/** Title cleanup (port of kuponmat_clean_coupon_title): drop feed suffixes like " – coupons". */
export function cleanTitle(title: string, ctx?: TitleCtx): string {
  return normalizeTitle(title.replace(/\s*[–-]\s*(coupons?|kupony|deals?)$/i, '').trim(), ctx);
}

/** Display title of an offer in the site's voice (see polish-title.ts); uses the structured discount fields when the feed text is thin. */
export function polishTitle(o: { title: string; store_name?: string | null; discount_kind?: string | null; discount_value?: number | null; currency?: string | null; min_order_minor?: number | null }): string {
  return cleanTitle(o.title, { store: o.store_name, kind: o.discount_kind, value: o.discount_value, currency: o.currency, minOrderMinor: o.min_order_minor });
}

/** Description shown only when it says more than the title (CZ coupon-list-item.php rule). */
export function usefulDescription(title: string, desc: string | null): string {
  if (!desc) return '';
  const e = normalize(desc);
  const h = normalize(title);
  if (!e || e === h || h.startsWith(e) || (e.startsWith(h) && e.length - h.length < 20)) return '';
  return desc;
}
