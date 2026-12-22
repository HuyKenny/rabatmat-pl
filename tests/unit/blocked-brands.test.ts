/** Brands that asked to be removed are skipped by every importer (their old URLs 301 to a competitor via D1 redirects). */
import { describe, expect, it } from 'vitest';
import { isBlockedBrand } from '../../src/lib/core/blocked-brands';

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
});
