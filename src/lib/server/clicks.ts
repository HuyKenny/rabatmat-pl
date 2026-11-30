/**
 * Click statistics: one UPSERT into click_daily per counted event (no IP, no cookie, no user id stored).
 * Duplicate technical events (double click, prefetch, reload within 10 min) are dropped with a Cache API marker
 * keyed by a daily salted hash of IP+UA — the hash itself is never stored.
 */
import { localDay } from '../core/dates';
import { clientIp, isBot, sha256Hex } from './http';
import { getEnv, isLocal } from './env';
import type { Db } from '../db/types';

export type ClickEvent = 'out' | 'reveal' | 'copy';

async function seenRecently(request: Request, event: ClickEvent, offerId: number, storeId: number): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  const env = getEnv();
  const salt = env.IP_HASH_SALT || (isLocal(env) ? 'local-salt' : '');
  if (!salt) return false;
  const day = localDay(Math.floor(Date.now() / 1000));
  const visitor = (await sha256Hex(`${salt}|${day}|${clientIp(request)}|${request.headers.get('user-agent') ?? ''}`)).slice(0, 24);
  const key = `https://km-dedup.invalid/${event}/${offerId}/${storeId}/${visitor}`;
  const cache = (caches as unknown as { default: Cache }).default;
  if (await cache.match(key)) return true;
  await cache.put(key, new Response('1', { headers: { 'cache-control': 'public, max-age=600' } }));
  return false;
}

export async function recordClick(db: Db, request: Request, e: { market: string; event: ClickEvent; offerId: number; storeId: number; network: string | null }): Promise<boolean> {
  if (isBot(request) || request.headers.get('purpose') === 'prefetch' || request.headers.get('sec-purpose')?.includes('prefetch')) return false;
  if (await seenRecently(request, e.event, e.offerId, e.storeId)) return false;
  const day = localDay(Math.floor(Date.now() / 1000));
  await db.run(
    `INSERT INTO click_daily (day, market, event, store_id, offer_id, network_id, count) VALUES (?, ?, ?, ?, ?, ?, 1)
     ON CONFLICT (day, market, event, store_id, offer_id) DO UPDATE SET count = count + 1`,
    [day, e.market, e.event, e.storeId, e.offerId, e.network ?? ''],
  );
  return true;
}
