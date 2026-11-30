/** Generated (truthful) store texts: intro, FAQ, overview table — only from published data. */
import { t } from '../../i18n/pl';
import { plural } from '../core/text';
import { formatPercent } from '../core/money';
import type { OfferView, StoreView } from './repo';

export function storeIntro(store: StoreView, offers: OfferView[]): string {
  const n = offers.length;
  const codes = offers.filter((o) => o.has_code).length;
  const pct = Math.max(0, ...offers.filter((o) => o.discount_kind === 'percent' && o.discount_value).map((o) => o.discount_value!));
  const casino = store.kind === 'casino';
  let s: string;
  if (n === 0) s = `Kody rabatowe i promocje dla ${store.name} śledzimy na bieżąco. Gdy sklep wyda nowy kupon, znajdziesz go tutaj.`;
  else if (casino) s = `Dla ${store.name} mamy ${n} ${plural(n, 'aktualny bonus', 'aktualne bonusy', 'aktualnych bonusów')}.`;
  else if (codes === 0) s = `Dla ${store.name} mamy ${n} ${plural(n, 'aktualną promocję', 'aktualne promocje', 'aktualnych promocji')}.`;
  else s = `Dla ${store.name} mamy ${n} ${plural(n, 'aktualny kupon lub promocję', 'aktualne kupony i promocje', 'aktualnych kuponów i promocji')}, w tym ${codes} ${plural(codes, 'kod rabatowy', 'kody rabatowe', 'kodów rabatowych')}.`;
  if (pct > 0 && !casino) s += ` Najwyższy podany rabat to ${formatPercent(pct)}.`;
  s += ' Warunki i ważność przejmujemy od sklepu i sieci afiliacyjnej — przed zakupem sprawdź je w koszyku.';
  return s;
}

export function storeFaq(store: StoreView, offers: OfferView[]): Array<{ q: string; a: string }> {
  if (store.faq_json) {
    try {
      const v = JSON.parse(store.faq_json) as Array<{ q?: string; a?: string }>;
      const items = v.filter((x) => x.q && x.a).map((x) => ({ q: String(x.q), a: String(x.a) }));
      if (items.length) return items;
    } catch {
      /* fall back to generated */
    }
  }
  if (store.kind === 'casino') return [];
  return t.storeFaq(store.name, offers.length, offers.some((o) => o.has_code));
}
