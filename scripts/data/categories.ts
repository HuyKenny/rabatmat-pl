/**
 * Category structure for rabatmat.pl. Polish names written by hand, slugs derived from them (ASCII, no diacritics).
 * Only the idea of the structure comes from kuponmat.sk/.cz — no foreign texts or coupons.
 * Hidden categories (gambling, erotic) are never listed publicly.
 */
export const CATEGORY_MAP: Array<{ plSlug: string; plName: string; sort: number; hidden?: boolean }> = [
  { plSlug: 'moda-i-obuwie', plName: 'Moda i obuwie', sort: 10 },
  { plSlug: 'moda-damska-i-meska', plName: 'Moda damska i męska', sort: 20 },
  { plSlug: 'obuwie', plName: 'Obuwie', sort: 30 },
  { plSlug: 'bielizna', plName: 'Bielizna', sort: 40 },
  { plSlug: 'dodatki-zegarki-i-bizuteria', plName: 'Dodatki, zegarki i biżuteria', sort: 50 },
  { plSlug: 'zdrowie-i-uroda', plName: 'Zdrowie i uroda', sort: 60 },
  { plSlug: 'apteka-i-zdrowie', plName: 'Apteka i zdrowie', sort: 70 },
  { plSlug: 'zdrowa-zywnosc-i-suplementy', plName: 'Zdrowa żywność i suplementy', sort: 80 },
  { plSlug: 'elektronika-i-agd', plName: 'Elektronika i AGD', sort: 90 },
  { plSlug: 'telefony-tablety-i-foto', plName: 'Telefony, tablety i foto', sort: 100 },
  { plSlug: 'dom-i-ogrod', plName: 'Dom i ogród', sort: 110 },
  { plSlug: 'meble-i-wyposazenie-wnetrz', plName: 'Meble i wyposażenie wnętrz', sort: 120 },
  { plSlug: 'materace-i-sen', plName: 'Materace i sen', sort: 130 },
  { plSlug: 'narzedzia-i-budownictwo', plName: 'Narzędzia i budownictwo', sort: 140 },
  { plSlug: 'dziecko', plName: 'Dziecko, zabawki i odzież dziecięca', sort: 150 },
  { plSlug: 'sport-i-turystyka', plName: 'Sport i turystyka', sort: 160 },
  { plSlug: 'outdoor-i-camping', plName: 'Outdoor i camping', sort: 170 },
  { plSlug: 'motoryzacja', plName: 'Motoryzacja', sort: 180 },
  { plSlug: 'jedzenie-i-napoje', plName: 'Jedzenie i napoje', sort: 190 },
  { plSlug: 'wina-kawa-i-delikatesy', plName: 'Wina, kawa i delikatesy', sort: 200 },
  { plSlug: 'podroze-i-noclegi', plName: 'Podróże i noclegi', sort: 210 },
  { plSlug: 'ksiazki-filmy-i-gry', plName: 'Książki, filmy i gry', sort: 220 },
  { plSlug: 'kwiaty-i-prezenty', plName: 'Kwiaty i prezenty', sort: 230 },
  { plSlug: 'zwierzeta', plName: 'Artykuły dla zwierząt', sort: 240 },
  { plSlug: 'biuro-i-papiernicze', plName: 'Biuro i artykuły papiernicze', sort: 250 },
  { plSlug: 'odziez-robocza', plName: 'Odzież robocza i BHP', sort: 260 },
  { plSlug: 'finanse-i-uslugi', plName: 'Finanse i usługi', sort: 270 },
  { plSlug: 'galerie-handlowe', plName: 'Galerie handlowe', sort: 280 },
  { plSlug: 'cbd-i-relaks', plName: 'CBD i naturalny relaks', sort: 290 },
  { plSlug: 'towary-erotyczne', plName: 'Towary erotyczne', sort: 300, hidden: true },
  { plSlug: 'kasyna', plName: 'Kasyna', sort: 900, hidden: true },
  { plSlug: 'pozostale', plName: 'Pozostałe', sort: 999 },
];

export { BUCKETS } from '../../src/lib/core/buckets';
