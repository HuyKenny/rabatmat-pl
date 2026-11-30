/**
 * Is an offer usable in Poland? Positive evidence only.
 * A Czech/Slovak coupon is not a Polish coupon: unclear rows go to editorial review, never straight to the web.
 */
import { hostOf, normalize, tldOf } from './text';

export interface MarketHints {
  campaignCountry?: string | null | undefined;      // network campaign country ('PL', 'CZ', 'other')
  targetedCountries?: string[] | null | undefined;  // CJ targeted-countries
  locale?: string | null | undefined;               // feed locale/lang ('pl', 'cs')
  destinationUrl?: string | null | undefined;       // plain shop URL the offer leads to
  campaignName?: string | null | undefined;
  text?: string | null | undefined;                 // title + description
  currency?: string | null | undefined;             // currency detected in the discount
}

export interface MarketVerdict { status: 'confirmed' | 'unclear' | 'rejected'; reasons: string[] }

const FOREIGN_TLDS = new Set(['cz', 'sk', 'hu', 'ro', 'de', 'at', 'si', 'hr', 'ch', 'it', 'fr', 'bg', 'uk', 'es']);
const FOREIGN_LOCALES = new Set(['cs', 'cz', 'sk', 'hu', 'ro', 'de', 'at', 'en', 'si', 'hr']);

export function judgePl(h: MarketHints): MarketVerdict {
  const pos: string[] = [];
  const neg: string[] = [];
  const country = (h.campaignCountry ?? '').trim().toUpperCase();
  const targeted = (h.targetedCountries ?? []).map((c) => c.trim().toUpperCase()).filter(Boolean);
  const locale = (h.locale ?? '').trim().toLowerCase();
  const host = hostOf(h.destinationUrl);
  const tld = host ? tldOf(host) : '';
  const name = normalize(h.campaignName ?? '');
  const text = h.text ?? '';

  if (tld === 'pl') pos.push(`domena docelowa ${host}`);
  else if (FOREIGN_TLDS.has(tld)) neg.push(`domena docelowa ${host}`);
  if (country === 'PL') pos.push('kampania w sieci jest dla PL');
  else if (country && country !== 'OTHER' && country !== 'PL') neg.push(`kampania w sieci jest dla ${country}`);
  if (targeted.length) {
    if (targeted.includes('PL')) pos.push(`kraje docelowe: ${targeted.join(', ')}`);
    else neg.push(`kraje docelowe: ${targeted.join(', ')}`);
  }
  if (locale === 'pl') pos.push('język oferty: pl');
  else if (FOREIGN_LOCALES.has(locale)) neg.push(`język oferty: ${locale}`);
  if (/\bpl\b|\.pl\b|polsk/.test(name)) pos.push('nazwa kampanii wskazuje PL');
  if (/^\s*PL\s*:/.test(text) || /\bw polsce\b|\bdla polski\b|\bdla polaków\b/i.test(text)) pos.push('tekst oferty wskazuje PL');
  if (h.currency === 'PLN') pos.push('kwota w zł');
  if (h.currency === 'CZK') neg.push('kwota w Kč');
  if (h.currency === 'EUR') neg.push('kwota w EUR');
  if (/(^|[^\p{L}])(Kč|CZK)(?!\p{L})/u.test(text)) neg.push('tekst zawiera Kč');
  if (/€|(^|[^\p{L}])EUR(?!\p{L})/u.test(text)) neg.push('tekst zawiera EUR');

  // Czech / Slovak wording: the offer may still be valid in PL, but the text must be checked/rewritten by an editor.
  const czskText = /[ěřůďťňľĺŕäôĚŘŮ]|(^|[^\p{L}])(slev[auy]|zľav\w*|zlav\w*|zdarma|zadarmo|doprava)(?!\p{L})/iu.test(text);
  // English wording (international programs): same treatment — an editor writes the Polish text first.
  const englishText = !/[ąćęłńóśźż]/i.test(text) && /\b(discount|off|everything|shipping|order|store|sale|your|save)\b/i.test(text);

  const verdict = decide();
  if (czskText && verdict.status === 'confirmed') return { status: 'unclear', reasons: [...verdict.reasons, 'tekst oferty jest po czesku/słowacku — trzeba przetłumaczyć'] };
  if (englishText && verdict.status === 'confirmed') return { status: 'unclear', reasons: [...verdict.reasons, 'tekst oferty jest po angielsku — trzeba przetłumaczyć'] };
  return verdict;

  function decide(): MarketVerdict {
    // Hard stops: Czech/euro money or a foreign shop domain without any PL destination.
    if (neg.some((r) => r.includes('Kč') || r.includes('EUR'))) return { status: 'rejected', reasons: [...neg, ...pos] };
    if (FOREIGN_TLDS.has(tld) && !pos.some((r) => r.startsWith('domena'))) {
      return pos.length ? { status: 'unclear', reasons: [...neg, ...pos] } : { status: 'rejected', reasons: neg };
    }
    // Confirmed = a PL destination, or a PL campaign/locale with a neutral (.com/.eu) destination and no counter-signal.
    if (tld === 'pl' && !neg.some((r) => r.startsWith('język') || r.startsWith('kampania'))) return { status: 'confirmed', reasons: pos };
    if ((country === 'PL' || locale === 'pl') && !neg.length && pos.length >= 2) return { status: 'confirmed', reasons: pos };
    if (pos.length && !neg.length) return { status: 'unclear', reasons: pos };
    // No positive PL signal at all = not a PL offer (keeps foreign programs out of the review queue).
    if (!pos.length) return { status: 'rejected', reasons: neg.length ? neg : ['brak dowodu, że oferta obowiązuje w PL'] };
    return { status: 'unclear', reasons: [...pos, ...neg] };
  }
}
