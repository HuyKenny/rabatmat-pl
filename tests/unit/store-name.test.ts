import { describe, expect, it } from 'vitest';
import { dedupeNames, displayName } from '../../src/lib/core/store-name';

const CASES: Array<[string, string, string]> = [
  ['Adidas.pl', 'adidas.pl', 'Adidas'],
  ['Allegro PL', 'allegro.pl', 'Allegro'],
  ['Baumax CZ', 'baumax.cz', 'Baumax'],
  ['FRESHLABELS CZ-PL', 'freshlabels.cz', 'Freshlabels'],
  ['Gavri CZ-PL / Noaton DE', 'gavri.cz', 'Gavri'],
  ['Hauzi CZ,', 'hauzi.cz', 'Hauzi'],
  ['Activa CZ_Bibelot', 'obchod.activa.cz', 'Activa'],
  ['AUKRO', 'aukro.cz', 'Aukro'],
  ['BRASTY.PL', 'brasty.pl', 'Brasty'],
  ['TIPA.EU', 'tipa.pl', 'TIPA'],
  ['CCC.eu', 'ccc.eu', 'CCC'],
  ['JBL.pl', 'jbl.pl', 'JBL'],
  ['Vsetkonamobil CEE', 'vsetkonamobil.pl', 'Vsetkonamobil'],
  ['SikSilk CEE', 'siksilk.com', 'SikSilk'],
  ['Lunaring HU/PL/CZ/PL/RO', 'lunaring.hu', 'Lunaring'],
  ['Ulikeshop HU/PL/CZ/PL/RO', 'ulikeshop.hu', 'Ulikeshop'],
  ['Kryteo.cz/.pl', 'kryteo.cz', 'Kryteo'],
  ['Rehabilitacnipomucky.cz/sk/pl', 'rehabilitacnipomucky.cz', 'Rehabilitacnipomucky'],
  ['IsexshopSK/LolipopCZ/HU', 'isexshop.pl', 'Isexshop'],
  ['Lepší.tv CZ-PL / goNET PL-HR', 'lepsi.tv', 'Lepší'],
  ['Direct Fondee PL', 'fondee.pl', 'Direct Fondee'],
  ['Sky Showtime PL', 'skyshowtime.com', 'Sky Showtime'],
  ['Merkury Market PL', 'merkurymarket.pl', 'Merkury Market'],
  ['Expondo PL', 'expondo.pl', 'Expondo'],
  ['Humanic PL', 'humanic.net', 'Humanic'],
  ['Jeans-shop', 'jeans-shop.pl', 'Jeans Shop'],
  ['Outdoor-Fashion.pl', 'outdoor-fashion.pl', 'Outdoor Fashion'],
  ['Battery-Import.pl', 'battery-import.pl', 'Battery Import'],
  ['Cool-ceny.pl', 'cool-ceny.pl', 'Cool Ceny'],
  ['E-matrac.pl', 'e-matrac.pl', 'E-matrac'],
  ['CoolTopánky.pl', 'cooltopanky.pl', 'Cool Topánky'],
  ['Albatrosmedia.pl', 'albatrosmedia.pl', 'Albatros Media'],
  ['Fanda-NHL.pl', 'fanda-nhl.pl', 'Fanda NHL'],
  ['Nature\'s Finest', 'naturesfinest.pl', "Nature's Finest"],
  ['AHProfi.pl', 'ahprofi.pl', 'AHProfi'],
  ['KrásneVône.pl', 'krasnevone.pl', 'KrásneVône'],
  ['Colorway-shop.pl', 'ad.admitad.com', 'Colorway'],
  ['Sportano.pl', 'c.trackmytarget.com', 'Sportano'],
  ['Namotorku.pl', 'msplanet.cz', 'Namotorku'],
  ['Footshop.pl', 'footshop.pl', 'Footshop'],
  ['Notino.pl', 'notino.pl', 'Notino'],
  ['Zepter Live100', 'live100.cz', 'Zepter Live100'],
];

describe('displayName', () => {
  it.each(CASES)('%s → %s', (raw, domain, expected) => {
    expect(displayName(raw, domain)).toBe(expected);
  });
  it('never returns an empty name and is idempotent', () => {
    for (const [raw, domain, exp] of CASES) {
      expect(displayName(exp, domain).length).toBeGreaterThan(0);
      expect(displayName(displayName(raw, domain), domain)).toBe(displayName(raw, domain));
    }
    expect(displayName('PL', 'x.pl')).toBe('PL');
  });
  it('contains no market tags or TLDs for any case', () => {
    for (const [raw, domain] of CASES) expect(displayName(raw, domain)).not.toMatch(/\b(CZ|PL|SK|CEE)\b|\.(pl|sk|cz|com|eu)\b/);
  });
});

describe('dedupeNames', () => {
  it('adds the domain only when two shops collide', () => {
    const m = dedupeNames([{ id: 1, name: 'Sinsay', domain: 'sinsay.pl' }, { id: 2, name: 'Sinsay', domain: 'sinsay.com' }, { id: 3, name: 'Notino', domain: 'notino.pl' }]);
    expect(m.get(1)).toBe('Sinsay (sinsay.pl)');
    expect(m.get(2)).toBe('Sinsay (sinsay.com)');
    expect(m.get(3)).toBe('Notino');
  });
});
