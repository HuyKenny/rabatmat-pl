/** Store/category lists put percentage and PLN-amount discounts on top (codes first, bigger first), then everything else. */
import { describe, expect, it } from 'vitest';
import { migratedDb } from '../../scripts/lib/sqlite-db';
import { Repo } from '../../src/lib/server/repo';

const NOW = Date.UTC(2026, 10, 30, 12) / 1000;

describe('offer order', () => {
  it('money offers first: code % > code zł > code-less % > others; editor pin stays first', async () => {
    const db = migratedDb();
    await db.run("INSERT INTO stores (id, market, slug, name, status, created_at, updated_at) VALUES (1, 'pl', 'x', 'X', 'published', ?, ?)", [NOW, NOW]);
    const rows: Array<[string, string, string | null, string | null, number | null, string | null, number, number]> = [
      // title, type, code, kind, value, currency, featured, ends_at offset
      ['free shipping soon', 'deal', null, 'free_shipping', null, null, 0, 1],
      ['gift code', 'code', 'GIFT', 'gift', null, null, 0, 2],
      ['10 % code', 'code', 'TEN', 'percent', 1000, null, 0, 90],
      ['30 % code', 'code', 'THIRTY', 'percent', 3000, null, 0, 90],
      ['20 PLN code', 'code', 'EUR20', 'amount', 2000, 'PLN', 0, 90],
      ['15 % no code', 'deal', null, 'percent', 1500, null, 0, 3],
      ['200 CZK code', 'code', 'CZK', 'amount', 20000, 'CZK', 0, 4],
      ['pinned referral', 'code', 'PIN', 'other', null, null, 1, 99],
    ];
    let i = 0;
    for (const [title, type, code, kind, value, cur, featured, endDays] of rows) {
      i++;
      await db.run(
        "INSERT INTO offers (id, market, store_id, source, dedup_key, type, title, code, discount_kind, discount_value, currency, featured, publish_status, market_status, ends_at, created_at, updated_at) VALUES (?, 'pl', 1, 'manual', ?, ?, ?, ?, ?, ?, ?, ?, 'published', 'confirmed', ?, ?, ?)",
        [i, `manual:${i}`, type, title, code, kind, value, cur, featured, NOW + endDays * 86400, NOW, NOW],
      );
    }
    const repo = new Repo(db, 'pl', NOW);
    const out = (await repo.offers('o.store_id = ?', [1], 50)).map((o) => o.title);
    expect(out.slice(0, 5)).toEqual(['pinned referral', '30 % code', '10 % code', '20 PLN code', '15 % no code']);
    // everything else (gift, CZK amount, free shipping) follows: codes before the code-less free shipping
    expect(out.slice(5).sort()).toEqual(['200 CZK code', 'free shipping soon', 'gift code']);
    expect(out[out.length - 1]).toBe('free shipping soon');
  });
});
