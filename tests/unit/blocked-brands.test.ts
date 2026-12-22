/** Brands that asked to be removed are skipped by every importer, and their old URLs answer 410 (workers/static/gone.ts). */
import { describe, expect, it } from 'vitest';
import { isBlockedBrand } from '../../src/lib/core/blocked-brands';
import { isGone } from '../../workers/static/gone';

describe('blocked brands', () => {
  it('matches the brand in names, hosts and URLs', () => {
    expect(isBlockedBrand('MIXIT.PL')).toBe(true);
    expect(isBlockedBrand('Mixit')).toBe(true);
    expect(isBlockedBrand(null, 'https://www.mixit.cz/produkty')).toBe(true);
    expect(isBlockedBrand('mixit.sk')).toBe(true);
  });
  it('does not match other shops', () => {
    expect(isBlockedBrand('Remixity', 'https://remixit.pl/', null, undefined)).toBe(false);
    expect(isBlockedBrand('Zalando', 'zalando.pl')).toBe(false);
  });
  it('410 paths', () => {
    expect(isGone('/sklep/mixit/')).toBe(true);
    expect(isGone('/sklep/mixit')).toBe(true);
    expect(isGone('/go/s/mixit/')).toBe(true);
    expect(isGone('/sklep/mixit-pl/')).toBe(false);
    expect(isGone('/sklep/zalando/')).toBe(false);
  });
});
