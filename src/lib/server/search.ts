/** Diacritics-insensitive store matching (port of CZ km_store_search: prefix first, compact names like "drmax"). */
import { compact, normalize } from '../core/text';
import type { StoreView } from './repo';

export function matchStores(stores: StoreView[], q: string, limit = 8): StoreView[] {
  const nq = normalize(q);
  const cq = compact(q);
  if (nq.length < 2) return [];
  const scored: Array<[number, StoreView]> = [];
  for (const s of stores) {
    const n = normalize(s.name);
    const c = compact(s.name);
    const dom = (s.domain ?? '').toLowerCase();
    let score = -1;
    if (n === nq || c === cq) score = 100;
    else if (n.startsWith(nq) || c.startsWith(cq)) score = 80;
    else if (n.split(' ').some((w) => w.startsWith(nq))) score = 60;
    else if (n.includes(nq) || c.includes(cq) || dom.includes(cq)) score = 40;
    if (score >= 0) scored.push([score + Math.min(s.active, 15), s]);
  }
  return scored.sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name, 'pl')).slice(0, limit).map((x) => x[1]);
}
