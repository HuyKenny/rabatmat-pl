/** Money and discount values. Money = integer minor units; percent = basis points. */

const NBSP = ' ';

/** 1999 → "19,99 zł"; 2000 → "20 zł" (pl-PL style, non-breaking spaces). */
export function formatPln(minor: number): string {
  const neg = minor < 0;
  const abs = Math.abs(Math.round(minor));
  const whole = Math.floor(abs / 100);
  const grosze = abs % 100;
  const w = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  return `${neg ? '−' : ''}${w}${grosze ? ',' + String(grosze).padStart(2, '0') : ''}${NBSP}zł`;
}

export function formatMoney(minor: number, currency: string): string {
  if (currency === 'PLN') return formatPln(minor);
  const whole = (minor / 100).toFixed(minor % 100 ? 2 : 0).replace('.', ',');
  return `${whole}${NBSP}${currency}`;
}

/** 1500 bp → "15 %". */
export function formatPercent(bp: number): string {
  const v = bp / 100;
  return `${Number.isInteger(v) ? v : v.toFixed(1).replace('.', ',')}${NBSP}%`;
}

/** "12,50" / "12.5" / "1 299" → minor units; null when not a sane positive amount. */
export function parseAmountMinor(s: string): number | null {
  const clean = s.replace(/[\s ]/g, '').replace(/,-$/, '');
  const m = /^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(clean);
  if (!m) return null;
  const minor = Number(m[1]) * 100 + (m[2] ? Number(m[2].padEnd(2, '0')) : 0);
  return minor > 0 ? minor : null;
}

export type DiscountKind = 'percent' | 'amount' | 'free_shipping' | 'gift' | 'other';
export interface Discount { kind: DiscountKind; value: number | null; currency: string | null; upTo: boolean }

const PLN = '(?:zł|zl|pln|złotych|zlotych|zloty|złote)';

/**
 * Structured discount from feed text (title / value field). Only what the text really says;
 * CZK / EUR amounts are recognised so they can be REJECTED for PL, never converted.
 */
export function parseDiscount(text: string): Discount | null {
  const t = text.replace(/ /g, ' ');
  const upTo = /(?:^|[^\p{L}])(do|aż do|az do|up to)\s+(?=-?\s*\d)/iu.test(t);
  let m = /(?:-|−)?\s*(\d{1,2}(?:[.,]\d)?)\s*%/.exec(t);
  if (m) {
    const pct = Number(m[1]!.replace(',', '.'));
    if (pct > 0 && pct <= 95) return { kind: 'percent', value: Math.round(pct * 100), currency: null, upTo };
  }
  // Free shipping first: "Darmowa dostawa od 100 zł" — the amount is a threshold, not a discount.
  if (/(darmow\w*|bezp[łl]atn\w*)\s+(dostaw\w*|przesy[łl]k\w*|wysy[łl]k\w*)|(dostaw\w*|przesy[łl]k\w*|wysy[łl]k\w*)\s+(gratis|za darmo|0\s*z[łl])|free\s+shipping/i.test(t)) {
    return { kind: 'free_shipping', value: null, currency: null, upTo: false };
  }
  // Amounts preceded by od/powyżej/from/min are order thresholds, not discounts.
  const amountRe = new RegExp(`(?<!(?:od|powyżej|powyzej|ponad|from|min\\.?|minimalnie)\\s{0,3})(?<![\\d.,])(\\d{1,3}(?:[ .]\\d{3})*(?:,\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)\\s*${PLN}(?![\\p{L}])`, 'iu');
  m = amountRe.exec(t);
  if (m) {
    const minor = parseAmountMinor(m[1]!.replace(/\.(?=\d{3}\b)/g, ''));
    if (minor && minor < 10_000_000) return { kind: 'amount', value: minor, currency: 'PLN', upTo };
  }
  m = /(\d{1,3}(?:[ .]\d{3})*|\d+)\s*(kč|czk|,-\s*kč)/i.exec(t);
  if (m) {
    const minor = parseAmountMinor(m[1]!.replace(/[ .]/g, ''));
    if (minor) return { kind: 'amount', value: minor, currency: 'CZK', upTo };
  }
  m = /(\d{1,3}(?:[ .]\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(€|eur\b|euro\b)/i.exec(t);
  if (m) {
    const minor = parseAmountMinor(m[1]!.replace(/\.(?=\d{3}\b)/g, ''));
    if (minor) return { kind: 'amount', value: minor, currency: 'PLN', upTo };
  }
  if (/prezent|upominek|gratis\b|gift/i.test(t)) return { kind: 'gift', value: null, currency: null, upTo: false };
  return null;
}

/** Minimum order ("przy zakupach od 200 zł", "powyżej 150 zł") in PLN minor units. */
export function parseMinOrderPln(text: string): number | null {
  const m = new RegExp(`(?:powyżej|powyzej|ponad|od|from|min(?:imalnie|\\.)?)\\s*(\\d+(?:[.,]\\d{1,2})?)\\s*${PLN}`, 'i').exec(text.replace(/ /g, ' '));
  return m ? parseAmountMinor(m[1]!) : null;
}
