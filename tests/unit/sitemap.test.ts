import { describe, expect, it } from 'vitest';
import { urlset } from '../../src/lib/server/sitemap';

describe('sitemap urlset', () => {
  it('adds hreflang alternates only for entries with a verified CZ twin', () => {
    const xml = urlset([
      { loc: 'https://rabatmat.pl/sklep/a/', lastmod: 1_700_000_000, cz: 'https://kuponmat.cz/shop/a-cz/' },
      { loc: 'https://rabatmat.pl/sklep/b/', lastmod: 1_700_000_000 },
    ]);
    expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
    expect(xml.match(/hreflang="cs-CZ"/g)).toHaveLength(1);
    expect(xml).toContain('<xhtml:link rel="alternate" hreflang="pl-PL" href="https://rabatmat.pl/sklep/a/"/>');
  });
});
