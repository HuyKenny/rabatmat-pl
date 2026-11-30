/**
 * One display name per shop: no market tags (PL, CZ, SK, CEE, EU…), no TLDs, no side brands, sane capitals.
 * "Allegro PL" → "Allegro", "Gavri CZ-PL / Noaton DE" → "Gavri", "Adidas.pl" → "Adidas", "AUKRO" → "Aukro", "Jeans-shop" → "Jeans Shop".
 * Exceptions (a handful of brands where the rules would guess wrong) live in OVERRIDES, keyed by shop domain.
 */
import { decodeEntities } from './text';

const TLD = /\.(pl|sk|cz|com|eu|net|org|tv|app|hu|ro|de|at|io|co)$/i;
const MARKET = /(?:^|[\s(/,_-])(?:PL|SK|CZ|CEE|EU|HU|RO|DE|HR|AT|SI|Europe|Polska|Poland)(?=$|[\s)/,_-])/g;

/** Brands the generic rules would get wrong (domain → display name). */
export const OVERRIDES: Record<string, string> = {
  'sinsay.com': 'Sinsay',
  'ad.admitad.com': 'Colorway',
  'c.trackmytarget.com': 'Sportano',
};

function titleCase(w: string): string {
  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
}

export function displayName(raw: string, domain = ''): string {
  const ov = OVERRIDES[domain.toLowerCase()];
  if (ov) return ov;
  let s = decodeEntities(raw).replace(/\s+/g, ' ').trim();
  // "Main brand / second brand", "Activa CZ_Bibelot", "Hauzi CZ, …": keep the first part
  s = s.split(/\s*[/,_]\s*|\s+-\s+/)[0] ?? s;
  s = s.replace(/\([^)]*\)/g, ' ');
  for (let i = 0; i < 3; i++) s = s.replace(TLD, '').replace(MARKET, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/([a-ząćęłńóśźżáäčďéíĺľňôŕšťúýž])(PL|SK|CZ)$/, '$1'); // "IsexshopSK"
  s = s.replace(/^[-–\s.]+|[-–\s.]+$/g, '');
  if (!s) return raw.trim();
  // ALL CAPS longer than 4 letters → "Aukro"; short ones are initialisms and stay (CCC, JBL)
  if (/^[A-ZĄĆĘŁŃÓŚŹŻÁÄČĎÉÍĹĽŇÔŔŠŤÚÝŽ0-9]+$/.test(s) && s.length > 4) s = titleCase(s);
  // "Jeans-shop" → "Jeans Shop" (but "E-matrac" stays: single-letter prefix = "e-shop" style)
  if (/^[^\s-]{2,}(-[^\s-]+)+$/.test(s) && !/^[A-Za-z]-/.test(s)) s = s.split('-').map((p) => (p.length > 1 ? p.charAt(0).toUpperCase() + p.slice(1) : p)).join(' ');
  return s;
}

/** Names that collide after normalisation get their domain appended so two shops are never indistinguishable. */
export function dedupeNames(items: Array<{ id: number; name: string; domain: string | null }>): Map<number, string> {
  const by = new Map<string, number[]>();
  for (const it of items) by.set(it.name.toLowerCase(), [...(by.get(it.name.toLowerCase()) ?? []), it.id]);
  const out = new Map<number, string>();
  for (const it of items) {
    const clash = (by.get(it.name.toLowerCase()) ?? []).length > 1;
    out.set(it.id, clash && it.domain ? `${it.name} (${it.domain})` : it.name);
  }
  return out;
}
