import { describe, expect, it } from 'vitest';
import { apCatalogEntry } from '../../src/lib/import/adapters/affiliateport';

const base = { id: 1, title: 'Sephora.pl', links: [{ preview: 'https://www.sephora.pl/' }], traffic_types_selected: [{ title: 'Coupon website' }], visible_type_selected: [{ availability: 'pending' }] };
describe('apCatalogEntry (real Scaleo shape)', () => {
  it('takes Poland from targeting.geo.allowed names and keeps pending approval', () => {
    const e = apCatalogEntry({ ...base, targeting: { geo: { allowed: 'Poland' } } });
    expect('skip' in e).toBe(false);
    if (!('skip' in e)) expect(e.campaign.approval).toBe('pending');
  });
  it('accepts targeting as JSON string and multi-country lists', () => {
    const e = apCatalogEntry({ ...base, links: [{ preview: 'https://www.lego.com/' }], title: 'LEGO', targeting: JSON.stringify({ geo: { allowed: 'Greece;Poland;Spain' } }) });
    expect('skip' in e).toBe(false);
  });
  it('skips programmes without Poland, Czech/Slovak shops and programmes closed to coupon sites', () => {
    expect(apCatalogEntry({ ...base, links: [{ preview: 'https://shop.example.de/' }], targeting: { geo: { allowed: 'Germany' } } })).toHaveProperty('skip');
    expect(apCatalogEntry({ ...base, links: [{ preview: 'https://www.obchod.cz/' }], targeting: { geo: { allowed: 'Poland;Czech Republic' } } })).toHaveProperty('skip');
    expect(apCatalogEntry({ ...base, targeting: { geo: { allowed: 'Poland' } }, traffic_types_selected: [{ title: 'Emails' }] })).toHaveProperty('skip');
  });
});
