import { describe, expect, it } from 'vitest';
import { isBannerTitle } from '../../src/lib/import/engine';
import { t, type SerpFacts } from '../../src/i18n/pl';

const base: SerpFacts = { n: 0, codes: 0, bestPct: 0, shipEur: null, bf: false, year: 2026, topTitle: null, updated: null, domain: null };

describe('banner creatives are not offers', () => {
  it.each(['1080x1920', '960x1200', 'TOUS PL - FALL - 300X250', 'PL expondo general sale 2025 banner 300x250 PL', 'TOUS PL - Infinity - 160x600'])('%s', (x) => expect(isBannerTitle(x)).toBe(true));
  it.each(['Rabat 10 % na wszystko', 'Black Weeks rabaty do 35 %', 'Darmowa dostawa przy zakupach powyżej 60 zł', 'iPhone 17 Pro 256 GB z rabatem'])('%s', (x) => expect(isBannerTitle(x)).toBe(false));
});

describe('store SERP title', () => {
  const m = 'listopad 2026';
  it('always starts with "{sklep} kod rabatowy" and stays ≤ 62 chars', () => {
    for (const f of [base, { ...base, n: 3, codes: 3 }, { ...base, n: 1, bestPct: 30 }, { ...base, n: 1, shipEur: 49 }, { ...base, n: 2, bf: true }]) {
      const x = t.store.serpTitle('Douglas', m, f);
      expect(x.startsWith('Douglas kod rabatowy')).toBe(true);
      expect(x.length).toBeLessThanOrEqual(62);
    }
  });
  it('picks the strongest documented hook', () => {
    expect(t.store.serpTitle('Hebe', m, { ...base, n: 2, bf: true })).toBe('Hebe kod rabatowy i Black Friday 2026');
    expect(t.store.serpTitle('Hebe', m, { ...base, n: 3, codes: 3, bestPct: 20 })).toBe('Hebe kod rabatowy: 3 kody | listopad 2026');
    expect(t.store.serpTitle('Hebe', m, { ...base, n: 1, bestPct: 20 })).toBe('Hebe kod rabatowy do 20 % | listopad 2026');
    expect(t.store.serpTitle('Hebe', m, { ...base, n: 1, shipEur: 39 })).toBe('Hebe kod rabatowy | darmowa dostawa od 39 zł');
    expect(t.store.serpTitle('Hebe', m, base)).toBe('Hebe kod rabatowy i promocje | listopad 2026');
  });
  it('long names keep the brand + phrase and drop the extras', () => {
    expect(t.store.serpTitle('Bardzo długa nazwa sklepu z akcesoriami dla domu i ogrodu', m, { ...base, n: 5, codes: 5 })).toBe('Bardzo długa nazwa sklepu z akcesoriami dla domu i ogrodu kod rabatowy');
  });
});

describe('store SERP description', () => {
  it('opens with the best offer and uses correct Polish plurals', () => {
    const d = t.store.serpDesc('Lentiamo', { ...base, n: 2, topTitle: 'Darmowa dostawa przy zakupach od 60 zł', domain: 'lentiamo.pl', updated: '7. 11. 2026' });
    expect(d).toBe('Darmowa dostawa przy zakupach od 60 zł. 2 aktualne oferty dla Lentiamo (lentiamo.pl). Zaktualizowano 7. 11. 2026.');
    expect(t.store.serpDesc('X', { ...base, n: 1 })).toContain('1 aktualna oferta');
    expect(t.store.serpDesc('X', { ...base, n: 5, codes: 2 })).toContain('5 aktualnych ofert dla X, w tym 2 kody rabatowe');
  });
  it('pads very short descriptions to at least 100 characters without claims', () => {
    const d = t.store.serpDesc('Pilulka', { ...base, n: 3 });
    expect(d.length).toBeGreaterThanOrEqual(100);
    expect(d.length).toBeLessThanOrEqual(158);
    expect(d.startsWith('3 aktualne oferty dla Pilulka.')).toBe(true);
  });
  it('never exceeds 158 characters', () => {
    const d = t.store.serpDesc('Obchod', { ...base, n: 12, codes: 4, topTitle: 'A'.repeat(140), domain: 'obchod.pl', updated: '7. 11. 2026' });
    expect(d.length).toBeLessThanOrEqual(158);
  });
});
