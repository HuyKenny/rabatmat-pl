import { describe, expect, it } from 'vitest';
import { awinCampaign, awinCatalogEntry, awinIsPl, awinOffer } from '../../src/lib/import/adapters/awin';

const prog = { id: 12044, name: 'AliExpress PL', displayUrl: 'https://www.aliexpress.com/', clickThroughUrl: 'https://www.awin1.com/awclick.php?mid=12044&id=3125034', primaryRegion: { countryCode: 'PL' }, logoUrl: 'https://x/logo.png', primarySector: 'Retail' };
const now = Math.floor(Date.parse('2026-11-30T00:00:00Z') / 1000);

describe('awin mapping', () => {
  it('keeps PL programmes, drops others and the blacklist', () => {
    expect(awinIsPl(prog)).toBe(true);
    expect(awinIsPl({ ...prog, primaryRegion: { countryCode: 'DE' } })).toBe(false);
    expect(awinIsPl({ ...prog, id: 125274 })).toBe(false);
    expect(awinIsPl({ ...prog, id: 132180 })).toBe(false);
  });
  it('campaign + deeplink template, name without PL suffix', () => {
    const c = awinCampaign(prog, '3125034');
    expect(c.name).toBe('AliExpress');
    expect(c.externalId).toBe('12044');
    expect(c.approval).toBe('approved');
    expect(c.deeplinkTemplate).toBe('https://www.awin1.com/cread.php?awinmid=12044&awinaffid=3125034&ued={url}');
    const e = awinCatalogEntry(prog, '3125034');
    expect('skip' in e).toBe(false);
  });
  it('voucher becomes a code offer, promotion a deal; expired is skipped', () => {
    const c = awinCampaign(prog, '3125034');
    const v = { promotionId: 1, type: 'voucher', advertiser: { id: 12044 }, title: 'Rabat 20% na wszystko', description: 'Kod na zakupy.', endDate: '2026-12-31T22:59:59Z', url: 'https://www.aliexpress.com/', urlTracking: 'https://www.awin1.com/cread.php?x', voucher: { code: 'ABC20' } };
    const o = awinOffer(v, c, now);
    if ('skip' in o) throw new Error(o.skip);
    expect(o.type).toBe('code');
    expect(o.code).toBe('ABC20');
    expect(o.affiliateUrl).toBe('https://www.awin1.com/cread.php?x');
    expect(o.discount?.kind).toBe('percent');
    const d = awinOffer({ ...v, promotionId: 2, type: 'promotion', voucher: null }, c, now);
    if ('skip' in d) throw new Error(d.skip);
    expect(d.type).toBe('deal');
    const x = awinOffer({ ...v, endDate: '2026-11-01T00:00:00Z' }, c, now);
    expect(x).toEqual({ skip: 'wygasła' });
  });
});
