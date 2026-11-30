import { describe, expect, it } from 'vitest';
import { daysLeft, dm, localDay, parseFeedDate, zonedToUnix } from '../../src/lib/core/dates';
import { formatPln, parseDiscount, parseMinOrderPln } from '../../src/lib/core/money';
import { judgePl } from '../../src/lib/core/market';
import { buildDeeplink, detectNetwork, isSafeOutboundUrl, resolveOutbound } from '../../src/lib/core/affiliate';
import { sanitizeHtml } from '../../src/lib/core/sanitize';
import { compact, normalize, plural, slugify } from '../../src/lib/core/text';
import { expiryLabel, groupOffers, offerState, valueStub } from '../../src/lib/core/offer-view';

const ts = (iso: string) => Math.floor(Date.parse(iso) / 1000);

describe('dates & time zones (scenario 6)', () => {
  it('date without time means end of that day in the source zone', () => {
    const p = parseFeedDate('2026-12-31', 'Europe/Prague', true)!;
    expect(p.dateOnly).toBe(true);
    expect(p.ts).toBe(ts('2026-12-31T22:59:59Z')); // CET = UTC+1
    const s = parseFeedDate('2026-07-01', 'Europe/Prague', false)!;
    expect(s.ts).toBe(ts('2026-06-30T22:00:00Z')); // CEST = UTC+2
  });
  it('naive datetime uses the source zone; explicit offsets and UTC are respected', () => {
    expect(parseFeedDate('2026-10-31 23:59:59', 'Europe/Prague', true)!.ts).toBe(ts('2026-10-31T22:59:59Z'));
    expect(parseFeedDate('2026-12-30 23:00:00.0', 'UTC', true)!.ts).toBe(ts('2026-12-30T23:00:00Z'));
    expect(parseFeedDate('2026-05-06T18:47:44+02:00', 'UTC', true)!.ts).toBe(ts('2026-05-06T16:47:44Z'));
  });
  it('DST switch day is handled (last Sunday of October)', () => {
    expect(zonedToUnix(2026, 10, 25, 12, 0, 0, 'Europe/Bratislava')).toBe(ts('2026-10-25T11:00:00Z'));
    expect(zonedToUnix(2026, 3, 29, 12, 0, 0, 'Europe/Bratislava')).toBe(ts('2026-03-29T10:00:00Z'));
  });
  it('no-expiry sentinels and garbage become null', () => {
    expect(parseFeedDate('2099-12-31', 'UTC', true)).toBeNull();
    expect(parseFeedDate('0000-00-00 00:00:00', 'UTC', true)).toBeNull();
    expect(parseFeedDate('2026-02-30', 'UTC', true)).toBeNull();
    expect(parseFeedDate('', 'UTC', true)).toBeNull();
    expect(parseFeedDate(null, 'UTC', true)).toBeNull();
  });
  it('local day and days left use Bratislava calendar days', () => {
    expect(localDay(ts('2026-10-15T22:30:00Z'))).toBe('2026-10-16');
    expect(daysLeft(ts('2026-10-16T21:00:00Z'), ts('2026-10-15T23:30:00Z'))).toBe(0); // both 16. 10. local
    expect(dm(ts('2026-01-05T10:00:00Z'))).toBe('5. 1.');
  });
});

describe('money & discounts', () => {
  it('formats PLN the Polish way', () => {
    expect(formatPln(2000)).toBe('20 zł');
    expect(formatPln(123456)).toBe('1 234,56 zł');
  });
  it('parses discounts without inventing them', () => {
    expect(parseDiscount('Rabat 15 % na wszystko')).toEqual({ kind: 'percent', value: 1500, currency: null, upTo: false });
    expect(parseDiscount('Rabaty do 65 %')!.upTo).toBe(true);
    expect(parseDiscount('Rabat 10 zł na pierwsze zakupy')).toMatchObject({ kind: 'amount', value: 1000, currency: 'PLN' });
    expect(parseDiscount('Darmowa dostawa od 70 zł')).toMatchObject({ kind: 'free_shipping' });
    expect(parseDiscount('Sleva 200 Kč')).toMatchObject({ kind: 'amount', currency: 'CZK' });
    expect(parseDiscount('Szeroki wybór produktów')).toBeNull();
    expect(parseMinOrderPln('6% powyżej 60 zł')).toBe(6000);
    expect(parseMinOrderPln('Darmowa dostawa od 70 zł')).toBe(7000);
  });
});

describe('Polish market evidence (scenario 4)', () => {
  it('confirms PL destinations and PL campaigns', () => {
    expect(judgePl({ campaignCountry: 'PL', destinationUrl: 'https://www.lentiamo.pl/', text: 'Rabat 10 %' }).status).toBe('confirmed');
    expect(judgePl({ locale: 'pl', destinationUrl: 'https://www.pneu.pl/', text: 'Darmowa dostawa' }).status).toBe('confirmed');
  });
  it('rejects Czech offers and Czech money', () => {
    expect(judgePl({ campaignCountry: 'CZ', destinationUrl: 'https://www.alza.cz/', text: 'Sleva 10 %' }).status).toBe('rejected');
    expect(judgePl({ campaignCountry: 'PL', destinationUrl: 'https://x.pl/', text: 'Sleva 200 Kč' }).status).toBe('rejected');
    expect(judgePl({ targetedCountries: ['CZ'], destinationUrl: 'https://shop.com/' }).status).toBe('rejected');
  });
  it('keeps ambiguous or Czech-worded offers for review', () => {
    expect(judgePl({ targetedCountries: ['CZ', 'PL'], destinationUrl: 'https://shop.com/' }).status).toBe('unclear');
    expect(judgePl({ targetedCountries: ['CZ', 'PL'], destinationUrl: 'https://daka.pl/', text: 'AFFILIATE SLEVA 5 %' }).status).toBe('unclear');
    expect(judgePl({}).status).toBe('rejected'); // no PL evidence at all
    expect(judgePl({ campaignCountry: 'PL', destinationUrl: 'https://x.pl/', text: '5% discount on everything' }).status).toBe('unclear');
  });
  it('does not mistake a .cz URL rewritten to .pl', () => {
    // A CZ campaign stays CZ even if someone mechanically rewrote the domain.
    expect(judgePl({ campaignCountry: 'CZ', destinationUrl: 'https://www.alza.pl/', text: 'Sleva 10 %' }).status).not.toBe('confirmed');
  });
});

describe('affiliate links (scenarios 8, 9)', () => {
  it('detects networks incl. go.dognet.com (CZ regression 9. 9. 2026)', () => {
    expect(detectNetwork('https://go.dognet.com/?chid=abc&url=https%3A%2F%2Fwww.4home.pl%2F')).toBe('dognet');
    expect(detectNetwork('https://ehub.cz/system/scripts/click.php?a_aid=x&a_bid=y')).toBe('ehub');
    expect(detectNetwork('https://www.anrdoezrs.net/click-1-2')).toBe('cj');
    expect(detectNetwork('https://tracking.affiliateport.eu/click?o=1&a=2')).toBe('affiliateport');
    expect(detectNetwork('https://shop.pl/?a_aid=abc')).toBe('pap');
    expect(detectNetwork('https://www.notino.pl/')).toBeNull();
  });
  it('keeps important parameters and their encoding', () => {
    const aff = 'https://ehub.cz/system/scripts/click.php?a_aid=AA&a_bid=BB&desturl=https%3A%2F%2Fwww.futbaltour.pl%2Fdarcekove-poukazky%2F%3Futm_source%3Dx%26y%3D1';
    const r = resolveOutbound({ network_id: 'ehub', affiliate_url: aff, target_url: null, link_status: 'affiliate' })!;
    expect(r.url).toBe(aff);
    const u = new URL(r.url);
    expect(u.searchParams.get('desturl')).toBe('https://www.futbaltour.pl/darcekove-poukazky/?utm_source=x&y=1');
    const cj = resolveOutbound({ network_id: 'cj', affiliate_url: 'https://www.anrdoezrs.net/click-1-2?url=https%3A%2F%2Fa.pl%2F', target_url: null, link_status: 'affiliate' }, { param: 'sid', value: 'ksk-12' })!;
    expect(new URL(cj.url).searchParams.get('sid')).toBe('ksk-12');
    expect(new URL(cj.url).searchParams.get('url')).toBe('https://a.pl/');
  });
  it('rejects unsafe or missing targets', () => {
    expect(isSafeOutboundUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeOutboundUrl('https://user:pw@evil.pl/')).toBe(false);
    expect(isSafeOutboundUrl('http://127.0.0.1/')).toBe(false);
    expect(isSafeOutboundUrl('https://localhost/')).toBe(false);
    expect(resolveOutbound({ network_id: null, affiliate_url: null, target_url: 'https://shop.pl/', link_status: 'unknown' })).toBeNull();
    expect(resolveOutbound({ network_id: null, affiliate_url: null, target_url: 'https://shop.pl/', link_status: 'non_affiliate_intentional' })!.affiliate).toBe(false);
    expect(resolveOutbound({ network_id: 'cj', affiliate_url: 'javascript:alert(1)', target_url: null, link_status: 'affiliate' })).toBeNull();
    expect(resolveOutbound({ network_id: 'cj', affiliate_url: 'https://www.anrdoezrs.net/click-1-2', target_url: null, link_status: 'affiliate' }, { param: 'sid', value: 'a b<script>' })!.url).not.toContain('sid=');
  });
  it('builds deeplinks only from our templates and safe destinations', () => {
    expect(buildDeeplink('https://ehub.cz/system/scripts/click.php?a_aid=A&a_bid=B&desturl={url}', 'https://www.lentiamo.pl/sosovky?x=1&y=2')).toBe('https://ehub.cz/system/scripts/click.php?a_aid=A&a_bid=B&desturl=https%3A%2F%2Fwww.lentiamo.pl%2Fsosovky%3Fx%3D1%26y%3D2');
    expect(buildDeeplink('https://ehub.cz/click.php?desturl={url}', 'javascript:alert(1)')).toBeNull();
  });
});

describe('sanitizer (XSS)', () => {
  it('strips scripts, handlers and dangerous URLs', () => {
    const out = sanitizeHtml('<p onclick="x()">Ahoj<script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">x</a><iframe src="https://evil"></iframe></p><style>p{}</style>');
    expect(out).not.toMatch(/script|onerror|onclick|javascript|iframe|style/i);
    expect(out).toContain('<p>Ahoj');
  });
  it('keeps allowed markup and marks affiliate links sponsored', () => {
    const out = sanitizeHtml('<h2>Nadpis</h2><ul><li><strong>a</strong></li></ul><a href="https://go.dognet.com/?url=x">obchod</a><a href="/sklep/x/">interný</a>');
    expect(out).toContain('<h2>Nadpis</h2>');
    expect(out).toContain('rel="sponsored nofollow noopener"');
    expect(out).toContain('<a href="/sklep/x/">');
  });
  it('escapes stray text and closes open tags', () => {
    expect(sanitizeHtml('a < b & <b>c')).toBe('a &lt; b &amp; <b>c</b>');
  });
});

describe('text helpers (scenario 12 basis)', () => {
  it('normalises diacritics for search', () => {
    expect(normalize('Łódź Żółć – ŚWIĘTA')).toBe('lodz zolc swieta');
    expect(compact('Dr.Max')).toBe('drmax');
    expect(slugify('Kupony & Rabaty Łódź.pl')).toBe('kupony-rabaty-lodz-pl');
  });
  it('Polish plural', () => {
    expect(plural(1, 'kupon', 'kupony', 'kuponów')).toBe('kupon');
    expect(plural(3, 'kupón', 'kupóny', 'kupónov')).toBe('kupóny');
    expect(plural(5, 'kupón', 'kupóny', 'kupónov')).toBe('kupónov');
    expect(plural(12, 'kupón', 'kupóny', 'kupónov')).toBe('kupónov');
    expect(plural(22, 'kupón', 'kupóny', 'kupónov')).toBe('kupóny');
    expect(plural(0, 'kupón', 'kupóny', 'kupónov')).toBe('kupónov');
  });
});

describe('offer presentation (scenario 5)', () => {
  const now = ts('2026-10-15T12:00:00Z');
  it('future, active and expired states', () => {
    expect(offerState({ starts_at: now + 3600, ends_at: null }, now)).toBe('upcoming');
    expect(offerState({ starts_at: null, ends_at: now - 1 }, now)).toBe('expired');
    expect(offerState({ starts_at: now - 10, ends_at: now + 10 }, now)).toBe('active');
  });
  it('expiry labels use only real dates; import time is never "verified"', () => {
    expect(expiryLabel({ ends_at: null }, now).text).toBe('Brak daty ważności');
    expect(expiryLabel({ ends_at: null, verify_status: 'verified', verified_at: now }, now).text).toBe('Sprawdzono 15. 10.');
    expect(expiryLabel({ ends_at: now - 60 }, now).text).toMatch(/^Zakończono/);
    expect(expiryLabel({ ends_at: now + 3 * 3600 }, now).text).toBe('Kończy się za 3 godz.');
    expect(expiryLabel({ ends_at: ts('2026-10-17T10:00:00Z') }, now).text).toBe('Kończy się za 2 dni');
    expect(expiryLabel({ ends_at: ts('2026-12-31T22:59:59Z') }, now).text).toBe('Ważny do 31. 12.');
  });
  it('value stub never invents numbers', () => {
    expect(valueStub({ title: 'Promocja jesienna', type: 'deal' }).big).toBe('Promocja');
    expect(valueStub({ title: 'x', type: 'code', discount_kind: 'percent', discount_value: 1500 }).big).toBe('15 %');
    expect(valueStub({ title: 'Rabat 200 Kč', type: 'code' }).big).toBe('Kod');
  });
  it('groups like the CZ store page (≥ 6 offers, ≥ 2 groups)', () => {
    const offers = [
      { code: 'A', title: 'x' }, { code: 'B', title: 'y' }, { code: null, title: 'Darmowa dostawa' },
      { code: null, title: 'Darmowa dostawa od 50 zł' }, { code: null, title: 'Newsletter rabat' }, { code: null, title: 'Wyprzedaż' },
    ];
    const g = groupOffers(offers)!;
    expect(g.map((x) => x.key)).toEqual(['kody', 'doprava', 'ostatne']);
    expect(groupOffers(offers.slice(0, 3))).toBeNull();
  });
  it('groups holding a percentage/PLN discount come before shipping and the other groups, codes stay first', () => {
    const offers = [
      { code: 'A', title: 'x' }, { code: null, title: 'Darmowa dostawa' }, { code: null, title: 'Darmowa dostawa od 50 zł' },
      { code: null, title: 'Newsletter rabat 10 %', discount_kind: 'percent', discount_value: 1000 }, { code: null, title: 'Newsletter rabat' },
      { code: null, title: 'Program lojalnościowy' }, { code: null, title: 'Klub punkty' },
    ];
    expect(groupOffers(offers)!.map((x) => x.key)).toEqual(['kody', 'newsletter', 'doprava', 'klub']);
  });
});

describe('importer HTTP guard', async () => {
  const { Http } = await import('../../src/lib/import/http');
  it('refuses redirects and foreign hosts, retries 5xx, never leaks the URL', async () => {
    let calls = 0;
    const http = new Http(async () => {
      calls++;
      return new Response('', { status: calls === 1 ? 503 : 302, headers: { location: 'https://evil.example/' } });
    }, { allowedHosts: ['api.ehub.cz'], retries: 2, backoffMs: 1, sleep: async () => {} });
    await expect(http.text('https://api.ehub.cz/x?apiKey=SECRET')).rejects.toThrow(/redirect 302 refused/);
    expect(calls).toBe(2);
    await expect(http.text('https://evil.example/')).rejects.toThrow(/host not allowed/);
    await expect(http.text('http://api.ehub.cz/')).rejects.toThrow(/blocked protocol/);
    const failing = new Http(async () => { throw new TypeError('fetch failed for https://api.ehub.cz/x?apiKey=SECRET'); }, { allowedHosts: ['api.ehub.cz'], retries: 0, sleep: async () => {} });
    await expect(failing.text('https://api.ehub.cz/x')).rejects.toThrow(/^(?!.*SECRET).*network error/);
  });
});
