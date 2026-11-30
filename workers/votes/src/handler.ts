/**
 * Counters for the static rabatmat.pl: GET /api/v/stats, POST /api/v/use {o}, POST /api/v/vote {o, v}.
 * "uses" = a visitor revealed a code on Rabatmat (not a purchase). One count per visitor, offer and day (salted hash, never stored).
 * Cloudflare Free: tiny writes only; when anything fails the page simply shows no numbers.
 */
import { clientIp, isBot, json, readJson, sameOrigin, sha256Hex } from '../../../src/lib/server/http';
import { localDay } from '../../../src/lib/core/dates';

export interface VotesEnv { DB: D1Database; IP_HASH_SALT?: string }
export interface CacheLike { match(key: string): Promise<Response | undefined>; put(key: string, res: Response): Promise<void> }

const MAX_OFFER_ID = 10_000_000;
const RATE_PER_MINUTE = 30;
const STATS_TTL = 300;
const STATS_LIMIT = 5000;

async function once(cache: CacheLike, key: string, ttl: number): Promise<boolean> {
  if (await cache.match(key)) return false;
  await cache.put(key, new Response('1', { headers: { 'cache-control': `public, max-age=${ttl}` } }));
  return true;
}

async function rateLimited(cache: CacheLike, ip: string, now: number): Promise<boolean> {
  const key = `https://km-votes.invalid/rl/${ip}/${Math.floor(now / 60)}`;
  const hit = await cache.match(key);
  const n = hit ? Number(await hit.text()) || 0 : 0;
  if (n >= RATE_PER_MINUTE) return true;
  await cache.put(key, new Response(String(n + 1), { headers: { 'cache-control': 'public, max-age=60' } }));
  return false;
}

export async function handle(request: Request, env: VotesEnv, cache: CacheLike, now = Math.floor(Date.now() / 1000)): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  if (path === '/api/v/stats' && request.method === 'GET') {
    const key = new URL(request.url).origin + '/api/v/stats';
    const hit = await cache.match(key);
    if (hit) return hit;
    const { results } = await env.DB.prepare('SELECT offer_id, uses, up, down FROM offer_stats WHERE uses > 0 OR up + down > 0 ORDER BY uses DESC LIMIT ?').bind(STATS_LIMIT).all<{ offer_id: number; uses: number; up: number; down: number }>();
    const body: Record<string, [number, number, number]> = {};
    for (const r of results) body[String(r.offer_id)] = [r.uses, r.up, r.down];
    const res = json(body, { headers: { 'cache-control': `public, max-age=${STATS_TTL}` } });
    await cache.put(key, res.clone());
    return res;
  }
  if (request.method !== 'POST' || (path !== '/api/v/use' && path !== '/api/v/vote')) return json({ ok: false }, { status: 404 });
  if (!sameOrigin(request)) return json({ ok: false }, { status: 403 });
  const body = await readJson<{ o?: unknown; v?: unknown }>(request, 256);
  const o = body?.o;
  if (typeof o !== 'number' || !Number.isInteger(o) || o <= 0 || o > MAX_OFFER_ID) return json({ ok: false }, { status: 400 });
  const kind = path === '/api/v/use' ? 'use' : 'vote';
  if (kind === 'vote' && body?.v !== 1 && body?.v !== -1) return json({ ok: false }, { status: 400 });
  if (isBot(request)) return json({ ok: true }, { status: 202 });
  const salt = env.IP_HASH_SALT;
  if (!salt) return json({ ok: false }, { status: 503 });
  const ip = clientIp(request);
  if (await rateLimited(cache, ip, now)) return json({ ok: false }, { status: 429 });
  const visitor = (await sha256Hex(`${salt}|${localDay(now)}|${ip}|${request.headers.get('user-agent') ?? ''}`)).slice(0, 24);
  if (!(await once(cache, `https://km-votes.invalid/${kind}/${o}/${visitor}`, 86400))) return json({ ok: true, duplicate: true }, { status: 202 });
  const col = kind === 'use' ? 'uses' : body!.v === 1 ? 'up' : 'down';
  await env.DB.prepare(`INSERT INTO offer_stats (offer_id, ${col}, updated_at) VALUES (?, 1, ?) ON CONFLICT (offer_id) DO UPDATE SET ${col} = ${col} + 1, updated_at = excluded.updated_at`).bind(o, now).run();
  return json({ ok: true }, { status: 202 });
}
