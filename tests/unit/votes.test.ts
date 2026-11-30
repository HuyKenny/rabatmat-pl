import { describe, expect, it } from 'vitest';
import { handle, type CacheLike, type VotesEnv } from '../../workers/votes/src/handler';

function fakeCache(): CacheLike {
  const m = new Map<string, Response>();
  return { match: async (k) => m.get(k)?.clone(), put: async (k, r) => void m.set(k, r.clone()) };
}
function fakeDb() {
  const rows = new Map<number, { uses: number; up: number; down: number }>();
  const calls: string[] = [];
  const db = {
    prepare(sql: string) {
      let args: unknown[] = [];
      const st = {
        bind(...a: unknown[]) { args = a; return st; },
        async run() {
          calls.push(sql);
          const id = args[0] as number;
          const r = rows.get(id) ?? { uses: 0, up: 0, down: 0 };
          const col = /\((?:offer_id), (\w+),/.exec(sql)![1] as 'uses' | 'up' | 'down';
          r[col] += 1;
          rows.set(id, r);
          return {};
        },
        async all() { return { results: [...rows].map(([offer_id, r]) => ({ offer_id, ...r })) }; },
      };
      return st;
    },
  };
  return { db: db as unknown as D1Database, rows, calls };
}
const req = (path: string, body?: unknown, extra: Record<string, string> = {}) =>
  new Request(`https://rabatmat.pl${path}`, body === undefined ? { headers: extra } : { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', origin: 'https://rabatmat.pl', 'user-agent': 'Mozilla/5.0 Firefox', 'cf-connecting-ip': '1.2.3.4', ...extra } });

describe('votes worker', () => {
  it('counts a use once per visitor and day', async () => {
    const { db, rows } = fakeDb();
    const env: VotesEnv = { DB: db, IP_HASH_SALT: 's' };
    const cache = fakeCache();
    expect((await handle(req('/api/v/use', { o: 7 }), env, cache, 1000)).status).toBe(202);
    const dup = await handle(req('/api/v/use', { o: 7 }), env, cache, 1000);
    expect(await dup.json()).toEqual({ ok: true, duplicate: true });
    expect(rows.get(7)!.uses).toBe(1);
  });
  it('counts votes in the right column', async () => {
    const { db, rows } = fakeDb();
    const env: VotesEnv = { DB: db, IP_HASH_SALT: 's' };
    await handle(req('/api/v/vote', { o: 3, v: 1 }), env, fakeCache(), 1000);
    await handle(req('/api/v/vote', { o: 4, v: -1 }), env, fakeCache(), 1000);
    expect(rows.get(3)!.up).toBe(1);
    expect(rows.get(4)!.down).toBe(1);
  });
  it('rejects bad input, foreign origin and missing salt; ignores bots', async () => {
    const { db, rows } = fakeDb();
    const env: VotesEnv = { DB: db, IP_HASH_SALT: 's' };
    const c = fakeCache();
    expect((await handle(req('/api/v/use', { o: -1 }), env, c)).status).toBe(400);
    expect((await handle(req('/api/v/use', { o: 1.5 }), env, c)).status).toBe(400);
    expect((await handle(req('/api/v/vote', { o: 1, v: 5 }), env, c)).status).toBe(400);
    expect((await handle(req('/api/v/use', { o: 1 }, { origin: 'https://evil.example' }), env, c)).status).toBe(403);
    expect((await handle(req('/api/v/use', { o: 1 }, { 'user-agent': 'Googlebot' }), env, c)).status).toBe(202);
    expect((await handle(req('/api/v/use', { o: 1 }), { DB: db }, c)).status).toBe(503);
    expect(rows.size).toBe(0);
  });
  it('rate limits one IP', async () => {
    const { db } = fakeDb();
    const env: VotesEnv = { DB: db, IP_HASH_SALT: 's' };
    const c = fakeCache();
    let last = 0;
    for (let i = 1; i <= 32; i++) last = (await handle(req('/api/v/use', { o: i }), env, c, 5000)).status;
    expect(last).toBe(429);
  });
  it('serves stats as {id: [uses, up, down]} with a cache header', async () => {
    const { db } = fakeDb();
    const env: VotesEnv = { DB: db, IP_HASH_SALT: 's' };
    const c = fakeCache();
    await handle(req('/api/v/use', { o: 9 }), env, c, 1000);
    const res = await handle(req('/api/v/stats'), env, c);
    expect(res.headers.get('cache-control')).toContain('max-age=300');
    expect(await res.json()).toEqual({ '9': [1, 0, 0] });
  });
});
