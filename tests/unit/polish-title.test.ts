import { describe, expect, it } from 'vitest';
import { normalizeTitle } from '../../src/lib/core/polish-title';

const nb = (s: string) => s.replace(/\u00a0/g, ' ');
const n = (t: string, ctx = {}) => nb(normalizeTitle(t, ctx));

describe('normalizeTitle (real production titles)', () => {
  it('parses the structured CJ/eHUB condition string', () => {
    expect(n('Termin: 28 listopada – 1 grudnia - Warunki promocji: -35% - Kod rabatowy: CYBER35 - Minimalna wartość zakupów: 90 zł')).toBe('Rabat 35 % przy zakupach od 90 zł');
  });
  it('fixes stray quote, dash and the typo', () => {
    expect(n('Wyprzedaż” - rabat 25 % na cała kategorie wyprzedaż')).toBe('Wyprzedaż – rabat 25 % na całą kategorię wyprzedaż');
  });
  it('drops the store prefix and reorders the event', () => {
    expect(n('Dermacol.pl - Oferta Black Friday - 30% zniżki na wszystko', { store: 'Dermacol' })).toBe('Black Friday: rabat 30 % na wszystko');
    expect(n('Picasee.pl - 10 % zniżki na cały asortyment', { store: 'Picasee' })).toBe('Rabat 10 % na cały asortyment');
  });
  it('turns shouting into sentences and unifies delivery wording', () => {
    expect(n('BEZPŁATNA WYSYŁKA OD 129 zł')).toBe('Darmowa dostawa od 129 zł');
    expect(n('12 + 4 KG GRATIS')).toBe('12 + 4 kg gratis');
    expect(n('Wybierz Własny Diament i Otrzymaj 200 PLN Rabatu')).toBe('Wybierz własny diament i otrzymaj 200 zł rabatu');
  });
  it('expands thin labels from structured data only', () => {
    expect(n('Black Friday', { kind: 'percent', value: 3000 })).toBe('Black Friday: rabat 30 %');
    expect(n('Black Friday')).toBe('Black Friday');
    expect(n('Promocje', { store: 'Abiks Meble' })).toBe('Promocje w Abiks Meble');
    expect(n('Expondo PL Black Week 2026', { store: 'Expondo' })).toBe('Black Week 2026');
  });
  it('rebuilds messy feed sentences from the discount, not from guesses', () => {
    const raw = 'oferujemy EXTRA 20% kod rabatowy na stronę i do aplikacji na wybraną selekcję Black Friday Platnost 27.11. - 30.11. 2026. Kod: BF2026.';
    expect(n(raw, { kind: 'percent', value: 2000 })).toBe('Black Friday: rabat 20 %');
  });
  it('removes codes from titles and normalises ranges', () => {
    expect(n('Black Week-20 % na WSZYSTKO z kodem BW20 do 23-30 listopada')).toBe('Black Week: rabat 20 % na wszystko do 23–30 listopada');
    expect(n('Zniżka 10% w klasie Economy w taryfie Dorośli')).toBe('Rabat 10 % w klasie Economy w taryfie Dorośli');
  });
  it('keeps "do X %" ranges readable (production defects 12. 12.)', () => {
    expect(n('Purina Week: Do 25 % zniżki')).toBe('Purina Week: rabat do 25 %');
    expect(n('Do -30 % Na wybrane produkty, przy zakupie min. 2 rzeczy')).toBe('Rabat do 30 % na wybrane produkty, przy zakupie min. 2 rzeczy');
    expect(n('DOSTAWA PRZED ŚWIĘTAMI I DO -90%!')).toBe('Dostawa przed świętami i do 90 %');
  });
  it('leaves clean titles alone', () => {
    expect(n('Darmowa dostawa przy zakupach od 250 zł')).toBe('Darmowa dostawa przy zakupach od 250 zł');
    expect(n('Prezent (prezerwatywę) do każdego zamówienia')).toBe('Prezent (prezerwatywę) do każdego zamówienia');
    expect(n('')).toBe('');
  });
});

import { normalizeTitle as nt } from '../../src/lib/core/polish-title';
import { it as it2, expect as ex } from 'vitest';
it2('rewrites generated section titles', () => {
  ex(nt('Sekcja promocji Bonami')).toBe('Promocje i wyprzedaż w Bonami');
});
