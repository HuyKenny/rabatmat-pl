/**
 * Polish UI strings. Kept apart from components (one place to proofread).
 * Brand names, coupon codes, IDs and affiliate parameters are never translated.
 */
import { plural } from '../lib/core/text';

/** Facts behind a store's SERP snippet — every value comes from live offers or the store record. */
export interface SerpFacts { n: number; codes: number; bestPct: number; shipEur: number | null; bf: boolean; year: number; topTitle: string | null; updated: string | null; domain: string | null }

export const t = {
  lang: 'pl',
  locale: 'pl-PL',
  brand: 'Rabatmat',
  brandLogoAlt: 'Rabatmat',
  homeAria: 'Rabatmat — strona główna',
  mainMenu: 'Menu główne',
  breadcrumbAria: 'Nawigacja',
  homeCrumb: 'Strona główna',

  search: {
    label: 'Szukaj sklepu',
    submit: 'Szukaj',
    headerPlaceholder: 'Jakiego sklepu szukasz?',
    heroPlaceholder: 'Np. Allegro, Zalando, Rossmann…',
    found: 'Znalezione sklepy',
    title: (q: string) => (q ? `Wyniki wyszukiwania „${q}”` : 'Wyszukiwanie'),
    stores: 'Sklepy',
    offers: 'Kupony i promocje',
    empty: (q: string) => `Dla „${q}” nie znaleźliśmy żadnego sklepu ani kuponu.`,
    emptyHint: 'Spróbuj krótszej frazy albo nazwy sklepu bez końcówki (.pl).',
    tooShort: 'Wpisz co najmniej 2 znaki.',
    error: 'Wyszukiwanie nie powiodło się. Spróbuj ponownie za chwilę.',
  },

  nav: [
    { href: '/', label: 'Strona główna' },
    { href: '/kody-rabatowe/', label: 'Kupony' },
    { href: '/sklepy/', label: 'Sklepy' },
    { href: '/gazetki/', label: 'Gazetki' },
    { href: '/blog/', label: 'Blog' },
    { href: '/kategorie/', label: 'Kategorie' },
    { href: '/kontakt/', label: 'Kontakt' },
  ],

  value: {
    discount: 'zniżki',
    upTo: 'do',
    deal: 'promocja',
    freeShipping: 'Darmowa dostawa',
    gift: 'Prezent',
    free: 'Za darmo',
    bonus: 'Bonus',
    dealType: 'Promocja',
    code: 'Kod',
  },

  badge: { code: 'Kod', deal: 'Rabat', printable: 'Kupon', bonus: 'Bonus', exclusive: 'Na wyłączność' },

  cta: {
    getCode: 'Pokaż kod',
    getDeal: 'Skorzystaj z rabatu',
    getBonus: 'Odbierz bonus',
    ended: 'Zakończone',
    upcoming: 'Wkrótce',
    visitStore: 'Przejdź do sklepu',
  },

  expiry: {
    none: 'Brak daty ważności',
    verified: (d: string) => `Sprawdzono ${d}`,
    ended: (d: string) => `Zakończono ${d}`,
    hours: (h: number) => `Kończy się za ${h} godz.`,
    today: 'Kończy się dzisiaj',
    tomorrow: 'Kończy się jutro',
    inDays: (n: number) => `Kończy się za ${n} ${plural(n, 'dzień', 'dni', 'dni')}`,
    until: (d: string) => `Ważny do ${d}`,
    startsAt: (d: string) => `Ważny od ${d}`,
    soon: 'Wkrótce się kończy',
  },

  modal: {
    title: (store: string) => `Kod do sklepu ${store}`,
    dealTitle: (store: string) => `Rabat w sklepie ${store}`,
    close: 'Zamknij',
    copy: 'Skopiuj kod',
    copied: 'Skopiowano ✓',
    copiedHint: 'Kod skopiowany — wklej go w koszyku.',
    clickToCopy: 'Kliknij kod, aby go skopiować.',
    copyFailed: 'Nie udało się skopiować — zaznacz kod i skopiuj go ręcznie.',
    goToStore: (store: string) => `Przejdź do sklepu ${store}`,
    noCodeNeeded: 'Kod nie jest potrzebny — rabat naliczy się po kliknięciu w link.',
    conditions: 'Warunki',
    minOrder: (v: string) => `Minimalne zamówienie ${v}`,
    validity: 'Ważność',
    didItWork: 'Czy zadziałało?',
    works: 'Działa',
    notWorks: 'Nie działa',
    thanks: 'Dziękujemy, zapisaliśmy Twoją ocenę.',
    feedbackError: 'Nie udało się zapisać oceny.',
    loadError: 'Nie udało się wczytać kodu. Spróbuj ponownie.',
    loading: 'Wczytywanie…',
    allOffers: (store: string) => `Wszystkie kupony ${store}`,
    sponsoredNote: 'Link do sklepu jest linkiem afiliacyjnym — za zakupy sklep może nam zapłacić prowizję.',
  },

  home: {
    title: 'Kody rabatowe i kupony',
    kicker: (d: string) => `Zaktualizowano ${d}`,
    h1a: 'Aktualne',
    h1mark: 'kody rabatowe',
    h1b: 'i kupony',
    lead: (coupons: number, stores: number) =>
      coupons && stores ? `${coupons.toLocaleString('pl-PL')} ${plural(coupons, 'kupon', 'kupony', 'kuponów')} i promocji z ${stores.toLocaleString('pl-PL')} ${plural(stores, 'sklepu', 'sklepów', 'sklepów')}. ` : '',
    leadTail: 'Napisz, gdzie robisz zakupy, a kod masz w kilka sekund.',
    popular: 'Często szukane:',
    heroAria: 'Najnowsze kupony',
    top: 'TOP kupony',
    allCoupons: 'Wszystkie kupony ›',
    soon: 'Kończą się wkrótce',
    soonSub: 'Te kody mają według sklepu wyraźną datę końca. Kto się waha, straci rabat.',
    popularStores: 'Popularne sklepy',
    more: 'Pokaż więcej ›',
    topDemand: 'Najczęściej szukane sklepy',
    allStores: 'Wszystkie sklepy ›',
    newStores: 'Nowo dodane sklepy',
    latest: 'Najnowsze kupony',
    flyers: 'Gazetki promocyjne',
    allFlyers: 'Wszystkie gazetki ›',
    quickLinks: 'Darmowa dostawa i ceny promocyjne',
    categories: 'Popularne kategorie',
    allCategories: 'Wszystkie kategorie ›',
    prioStores: 'Sklepy z aktualnymi kuponami',
    letters: 'Sklepy alfabetycznie',
    magazine: 'Magazyn',
    allArticles: 'Wszystkie artykuły ›',
    faq: 'Najczęściej zadawane pytania',
    empty: 'Kupony dla polskich sklepów właśnie przygotowujemy. Spróbuj ponownie później.',
  },

  quick: {
    best: 'Najlepsze rabaty i promocje',
    shipping: 'Sklepy z darmową dostawą',
    products: 'Promocje z gazetek według produktu',
    flyers: 'Gazetki promocyjne',
    bf: (y: number) => `Black Friday ${y}`,
  },

  store: {
    crumbs: 'Sklepy',
    h1: (name: string, kind: string) => (kind === 'casino' ? `${name} bonusy i darmowe spiny` : kind === 'service' || kind === 'finance' || kind === 'travel' || kind === 'software' ? `${name} oferty i kupony` : `${name} kod rabatowy i kupony`),
    listHeading: (name: string, kind: string) => (kind === 'casino' ? `Aktualne bonusy i darmowe spiny ${name}` : kind === 'eshop' ? `Aktualne kody rabatowe i kupony ${name}` : `Aktualne oferty i kupony ${name}`),
    active: (n: number) => `${n} ${plural(n, 'aktywny kupon', 'aktywne kupony', 'aktywnych kuponów')}`,
    updated: (d: string) => `Zaktualizowano ${d}`,
    empty: 'Dla tego sklepu nie mamy teraz ważnego kuponu.',
    emptyHint: 'Oferty śledzimy na bieżąco. W międzyczasie zajrzyj do podobnych sklepów poniżej albo do samego sklepu.',
    howto: 'Jak użyć kodu:',
    howtoSteps: (name: string) => ['kliknij „Pokaż kod”,', `kod się wyświetli i otworzy się ${name},`, 'w koszyku wklej go w polu na kod rabatowy.'],
    recentlyEnded: (name: string) => `Niedawno zakończone kupony ${name}`,
    recentlyEndedSub: 'Te oferty już nie obowiązują. Zostawiamy je na kilka dni, żebyś wiedział, co sklep oferował.',
    faq: (name: string, casino: boolean) => `Najczęstsze pytania o ${casino ? 'bonusy' : 'rabaty'} ${name}`,
    catLinks1: (link: string, casino: boolean) => `${casino ? 'Więcej bonusów w kategorii ' : 'Więcej kodów rabatowych w kategorii '}${link}.`,
    catLinksN: (links: string) => `Więcej kodów rabatowych w kategoriach ${links}.`,
    map: 'Siedziba operatora sklepu',
    mapTitle: (name: string) => `Mapa siedziby ${name}`,
    flyer: (name: string) => `Aktualna gazetka ${name}`,
    flyerText: 'Szukasz też cen promocyjnych?',
    flyerLink: (name: string) => `Zobacz aktualną gazetkę ${name} online ›`,
    related: 'Podobne sklepy',
    relatedCasino: 'Inne kasyna',
    groups: (name: string): Record<string, string> => ({
      kody: `Kody rabatowe ${name}`,
      doprava: `Dostawa i odbiór osobisty ${name}`,
      newsletter: `Rabat za rejestrację i newsletter ${name}`,
      klub: `Program lojalnościowy i bonusy ${name}`,
      vypredaj: `Promocje, wyprzedaż i outlet ${name}`,
      splatky: `Raty, bony i płatności ${name}`,
      vratenie: `Zwroty i gwarancja ${name}`,
      ostatne: `Pozostałe oferty ${name}`,
    }),
    upcoming: (name: string) => `Nadchodzące oferty ${name}`,
    casinoWarn: 'Gry hazardowe są przeznaczone wyłącznie dla osób powyżej 18. roku życia. Graj odpowiedzialnie — hazard może uzależniać. Podajemy wyłącznie operatorów z zezwoleniem w Polsce.',
    /**
     * SERP title. "{sklep} kod rabatowy" always opens the title; after it the strongest DOCUMENTED hook:
     * Black Friday offer in season > number of codes > "do X %" > free shipping threshold > month. ≤ 62 characters.
     */
    serpTitle: (name: string, month: string, f: SerpFacts) => {
      const fit = (x: string) => (x.length <= 62 ? x : null);
      const base = `${name} kod rabatowy`;
      return (
        (f.bf ? fit(`${base} i Black Friday ${f.year}`) : null) ??
        (f.codes >= 2 ? fit(`${base}: ${f.codes} ${plural(f.codes, 'kod', 'kody', 'kodów')} | ${month}`) : null) ??
        (f.bestPct >= 10 ? fit(`${base} do ${f.bestPct} % | ${month}`) : null) ??
        (f.shipEur ? fit(`${base} | darmowa dostawa od ${f.shipEur} zł`) : null) ??
        (f.n > 0 ? fit(`${base} ${month} – ${f.n} ${plural(f.n, 'oferta', 'oferty', 'ofert')}`) : null) ??
        fit(`${base} i kupony | ${month}`) ??
        fit(`${base} ${month}`) ??
        base
      );
    },
    /** SERP description: opens with the best live offer, then count + domain; date only when fresh. */
    serpDesc: (name: string, f: SerpFacts) => {
      const who = f.domain && !name.toLowerCase().includes(f.domain.toLowerCase()) ? `${name} (${f.domain})` : name;
      const date = f.updated ? ` Zaktualizowano ${f.updated}.` : '';
      if (f.n === 0) return `Kody rabatowe i promocje dla ${who} sprawdzamy codziennie: kupony, darmowa dostawa i wyprzedaż. Zanim sklep wyda nowy kod, zobacz podobne sklepy z rabatem.`.slice(0, 158);
      const top = f.topTitle ? `${f.topTitle.replace(/[.\s]+$/, '')}. ` : '';
      const count = `${f.n} ${plural(f.n, 'aktualna oferta', 'aktualne oferty', 'aktualnych ofert')} dla ${who}${f.codes ? `, w tym ${f.codes} ${plural(f.codes, 'kod rabatowy', 'kody rabatowe', 'kodów rabatowych')}` : ''}.`;
      const tails = [' Kupony, promocje i darmowa dostawa w jednym miejscu; ważność i warunki określa sklep.', ' Ważność i warunki określa sklep.'];
      const pad = (x: string) => (x.length >= 100 ? x : tails.map((tl) => x + tl).find((y) => y.length <= 158 && y.length >= 100) ?? x);
      for (const x of [`${top}${count}${date}`, `${top}${count}`, `${count}${date} Warunki według sklepu.`, count]) if (x.length <= 158) return pad(x);
      return count.slice(0, 158);
    },
    seoTitle: (name: string, month: string) => `${name} kod rabatowy i kupony | ${month}`,
    seoDesc: (name: string, n: number) =>
      n > 0 ? `${n} ${plural(n, 'aktualny kupon', 'aktualne kupony', 'aktualnych kuponów')} i promocji dla ${name}. Ważność i warunki podajemy według sklepu i sieci afiliacyjnej.` : `Kody rabatowe i promocje dla ${name}. Oferty śledzimy na bieżąco; gdy sklep wyda nowy kupon, znajdziesz go tutaj.`,
  },

  storeFaq: (name: string, n: number, hasCode: boolean) => [
    { q: `Jak użyć kodu rabatowego ${name}?`, a: `Wybierz kupon, kliknij „Pokaż kod” i skopiuj kod. W sklepie ${name} wklej go w polu na kod rabatowy w koszyku lub przy finalizacji zamówienia.` },
    { q: `Ile kuponów ${name} jest teraz dostępnych?`, a: n > 0 ? `Obecnie mamy ${n} ${plural(n, 'ważny kupon lub promocję', 'ważne kupony lub promocje', 'ważnych kuponów lub promocji')} dla ${name}.` : `W tej chwili nie mamy dla ${name} ważnego kuponu. Oferty śledzimy na bieżąco.` },
    { q: `Dlaczego kod ${name} nie działa?`, a: `Sprawdź ważność, minimalną wartość zamówienia i to, czy kod obejmuje produkty w koszyku. ${hasCode ? 'Niektóre kody dotyczą tylko nowych klientów lub wybranych kategorii.' : 'W promocjach bez kodu rabat naliczy się automatycznie po przejściu przez link.'}` },
  ],

  stores: {
    title: 'Sklepy od A do Z',
    h1: 'Wszystkie sklepy',
    intro: (n: number) => `${n.toLocaleString('pl-PL')} ${plural(n, 'sklep', 'sklepy', 'sklepów')} z kodami rabatowymi i promocjami.`,
    letterTitle: (l: string) => `Sklepy na literę ${l}`,
    filterAll: 'Wszystkie',
    count: (n: number) => `${n} ${plural(n, 'oferta', 'oferty', 'ofert')}`,
    empty: 'W tej grupie nie mamy jeszcze żadnego sklepu.',
    digits: '0–9',
  },

  coupons: {
    title: 'Kupony rabatowe',
    h1: 'Wszystkie kupony rabatowe',
    intro: 'Aktualne kody i promocje z polskich sklepów internetowych. Zakończone oferty ukrywamy.',
    filters: { all: 'Wszystko', kod: 'Kody', kupon: 'Kupony', zlava: 'Rabaty' },
    empty: 'Dla tego filtra nie mamy teraz ważnego kuponu.',
  },

  categories: {
    title: 'Kategorie',
    h1: 'Kategorie sklepów',
    intro: 'Kupony i promocje według tego, co kupujesz.',
    count: (n: number) => `${n} ${plural(n, 'kupon', 'kupony', 'kuponów')}`,
    h1cat: (name: string) => `${name}: kody rabatowe i kupony`,
    stores: (name: string) => `Sklepy w kategorii ${name}`,
    empty: 'W tej kategorii nie mamy teraz ważnego kuponu.',
    seoTitle: (name: string, month: string) => `${name} – kody rabatowe i kupony | ${month}`,
    seoDesc: (name: string, n: number) => `${n} ${plural(n, 'aktualny kupon', 'aktualne kupony', 'aktualnych kuponów')} w kategorii ${name}. Kody i promocje z polskich sklepów w jednym miejscu.`,
    recentlyEnded: (name: string) => `Niedawno zakończone kupony w kategorii ${name}`,
  },

  pagination: { aria: 'Stronicowanie', prev: '‹ Poprzednia', next: 'Następna ›', page: (n: number) => `Strona ${n}` },

  blog: {
    title: 'Magazyn',
    h1: 'Magazyn Rabatmat',
    intro: 'Porady zakupowe, sezonowe promocje i wskazówki, jak oszczędzać.',
    readMore: 'Czytaj dalej',
    latest: 'Najnowsze artykuły',
    categories: 'Działy',
    empty: 'Nie ma tu jeszcze żadnego artykułu.',
    published: (d: string) => `Opublikowano ${d}`,
    updated: (d: string) => `Zaktualizowano ${d}`,
    related: 'Więcej artykułów',
  },

  flyers: {
    title: 'Gazetki promocyjne',
    h1: 'Gazetki promocyjne',
    intro: 'Aktualne gazetki sieci handlowych w Polsce. Gazetki przejmujemy ze stron sieci i regularnie uzupełniamy, ważność podajemy według sieci.',
    current: 'Aktualne gazetki',
    upcoming: 'Nadchodzące gazetki',
    archive: 'Starsze gazetki',
    chains: 'Sieci',
    validity: (from: string, to: string) => `Ważna ${from} – ${to}`,
    pages: (n: number) => `${n} ${plural(n, 'strona', 'strony', 'stron')}`,
    chainH1: (name: string) => `Gazetka ${name}`,
    chainEmpty: (name: string) => `Aktualnej gazetki ${name} jeszcze nie mamy.`,
    empty: 'Gazetki dla Polski właśnie przygotowujemy.',
    expired: 'Ważność tej gazetki dobiegła końca.',
    viewer: 'Przeglądanie gazetki',
    prev: 'Poprzednia strona',
    next: 'Następna strona',
    open: (n: number) => `Otwórz stronę ${n}`,
    pageAlt: (title: string, n: number) => `${title} – strona ${n}`,
    state: { current: 'Aktualna', upcoming: 'Nadchodząca', expired: 'Zakończona' },
  },

  products: {
    title: 'Promocje według produktu',
    h1: 'Promocje z gazetek według produktu',
    intro: 'Ceny z aktualnych gazetek polskich sieci. Dane przepisujemy z gazetek — przed zakupem sprawdź je w sklepie.',
    product: (name: string) => `${name} w promocji`,
    table: { chain: 'Sieć', price: 'Cena', old: 'Poprzednio', unit: 'Opakowanie', validity: 'Ważność' },
    empty: 'Obecnie nie mamy żadnej promocji z gazetek.',
  },

  best: {
    title: 'Najlepsze rabaty i promocje',
    h1: 'Najlepsze rabaty i promocje',
    intro: 'Ranking najwyższych aktualnych rabatów procentowych, najwyżej dwie oferty na sklep. Dane z ofert sklepów, przed zakupem je sprawdź.',
    empty: 'Obecnie nie mamy żadnej oferty z podanym procentem rabatu.',
  },

  shipping: {
    title: 'Sklepy z darmową dostawą',
    h1: 'Sklepy z darmową dostawą',
    intro: 'Zestawienie polskich sklepów internetowych z darmową dostawą, od najniższego progu. Każda informacja pochodzi z aktualnej oferty sklepu.',
    from: (v: string) => `od ${v}`,
    always: 'bez minimalnego zamówienia',
    conditional: 'na warunkach sklepu',
    table: { store: 'Sklep', threshold: 'Darmowa dostawa', offer: 'Oferta' },
    empty: 'Obecnie nie mamy żadnej oferty z darmową dostawą.',
  },

  bf: {
    title: (y: number) => `Black Friday ${y}`,
    h1: (y: number) => `Black Friday ${y} w Polsce`,
    intro: 'Black Friday przypada na ostatni piątek listopada. Sklepy często zaczynają promocje już wcześniej. Listę sklepów z aktualnymi kuponami na bieżąco uzupełniamy.',
    date: (d: string) => `Tegoroczny Black Friday: ${d}`,
    stores: 'Sklepy z aktualnymi kuponami',
    cyber: (d: string) => `Cyber Monday: ${d}`,
  },

  contact: { title: 'Kontakt', h1: 'Kontakt' },

  notFound: {
    title: 'Nie znaleziono strony',
    h1: 'Ten kupon ktoś już wyciął',
    text: 'Strona, której szukasz, nie istnieje lub została przeniesiona. Skorzystaj z wyszukiwarki albo zajrzyj do popularnych sklepów.',
    stores: 'Popularne sklepy',
  },

  error: {
    title: 'Chwilowa awaria',
    h1: 'Coś poszło nie tak',
    text: 'Nie udało się teraz wyświetlić strony. Spróbuj ponownie za chwilę.',
  },

  footer: {
    about: 'Kody rabatowe i promocje z polskich sklepów internetowych w jednym miejscu. Kupony bierzemy bezpośrednio od sklepów i sieci afiliacyjnych, a zakończone ukrywamy.',
    stores: 'Popularne sklepy',
    categories: 'Kategorie',
    site: 'Rabatmat',
    links: [
      { href: '/kody-rabatowe/', label: 'Wszystkie kupony' },
      { href: '/sklepy/', label: 'Sklepy od A do Z' },
      { href: '/gazetki/', label: 'Gazetki promocyjne' },
      { href: '/black-friday/', label: 'Black Friday' },
      { href: '/blog/', label: 'Magazyn' },
      { href: '/kontakt/', label: 'Kontakt' },
    ],
    legal: [
      { href: '/regulamin/', label: 'Regulamin' },
      { href: '/polityka-prywatnosci/', label: 'Polityka prywatności' },
    ],
    disclosure: 'Część linków do sklepów jest linkami afiliacyjnymi: gdy dokonasz przez nie zakupu, sklep może zapłacić nam prowizję. Ciebie nic to nie kosztuje, a cena i rabat się nie zmieniają.',
    copyright: (y: number) => `© ${y} Rabatmat.pl — kody rabatowe i kupony`,
    cookies: 'Ustawienia cookies',
  },

  consent: {
    text: 'Używamy tylko niezbędnych plików cookies. Pomiar analityczny włączymy wyłącznie za Twoją zgodą.',
    accept: 'Zezwól na pomiar',
    reject: 'Tylko niezbędne',
    aria: 'Ustawienia cookies',
  },

  homeFaq: [
    { q: 'Czym jest kod rabatowy?', a: 'Kod rabatowy (także kod promocyjny, kupon lub voucher) to kombinacja liter i cyfr, którą wpisujesz przy zakupach w sklepie internetowym, aby otrzymać zniżkę na zamówienie. Rabat może być procentowy (np. 20 % ceny), kwotowy (np. 10 zł) albo w postaci darmowej dostawy.' },
    { q: 'Jak użyć kodu rabatowego?', a: 'Wybierz kupon na Rabatmat.pl i kliknij „Pokaż kod”. Kod się wyświetli, a jednocześnie otworzy się strona sklepu. Przy finalizacji zamówienia znajdź pole „Kod rabatowy” lub „Kod promocyjny” i wklej skopiowany kod.' },
    { q: 'Czy kody rabatowe na Rabatmat.pl są darmowe?', a: 'Tak, wszystkie kupony na Rabatmat.pl są darmowe. Nie musisz się rejestrować ani nic płacić.' },
    { q: 'Gdzie znajdę aktualne kupony rabatowe?', a: 'Na stronie głównej znajdziesz najnowsze kupony. Możesz też szukać po nazwie sklepu, otworzyć stronę konkretnego sklepu albo przeglądać kupony według kategorii.' },
    { q: 'Co zrobić, gdy kod rabatowy nie działa?', a: 'Sprawdź, czy kod został wpisany bez literówki i czy obejmuje produkty w koszyku. Niektóre kody mają ograniczoną ważność lub minimalną wartość zamówienia. Jeśli kod nadal nie działa, spróbuj innego kuponu do tego samego sklepu i daj nam znać przyciskiem „Nie działa”.' },
    { q: 'Skąd bierzecie kupony?', a: 'Kupony przejmujemy z sieci afiliacyjnych, z którymi współpracujemy, oraz bezpośrednio od sklepów. Pokazujemy tylko oferty, które według danych sieci lub sklepu obowiązują w Polsce.' },
  ],

  seo: {
    homeTitle: 'Kody rabatowe i kupony | Rabatmat.pl',
    homeDesc: 'Aktualne kody rabatowe, kupony i promocje z polskich sklepów internetowych. Ważność i warunki według sklepów, zakończone oferty ukrywamy.',
    suffix: ' | Rabatmat.pl',
  },

  admin: {
    title: 'Administracja',
  },
} as const;

export type Dict = typeof t;
