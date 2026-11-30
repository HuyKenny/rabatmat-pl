/**
 * "Fungovalo to?" — works / does not work. One vote per visitor (daily salted hash, not stored) per offer and day.
 * Votes are an editorial signal in the admin; they are never shown as ratings on the site.
 */
import type { APIRoute } from 'astro';
import { clientIp, isBot, json, readJson, sameOrigin, sha256Hex } from '../../lib/server/http';
import { isLocal } from '../../lib/server/env';
import { localDay } from '../../lib/core/dates';
import { site } from '../../lib/server/site';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  if (!sameOrigin(request)) return json({ ok: false }, { status: 403 });
  const body = await readJson<{ o?: number; v?: number }>(request, 256);
  if (!body || !Number.isInteger(body.o) || body.o! <= 0 || (body.v !== 1 && body.v !== -1)) return json({ ok: false }, { status: 400 });
  if (isBot(request)) return json({ ok: true }, { status: 202 });
  const s = site();
  if (s.env.RL_EVENTS && !(await s.env.RL_EVENTS.limit({ key: clientIp(request) })).success) return json({ ok: false }, { status: 429 });
  const salt = s.env.IP_HASH_SALT || (isLocal(s.env) ? 'local-salt' : '');
  if (salt && typeof caches !== 'undefined') {
    const visitor = (await sha256Hex(`${salt}|${localDay(s.now)}|${clientIp(request)}|${request.headers.get('user-agent') ?? ''}`)).slice(0, 24);
    const key = `https://km-dedup.invalid/vote/${body.o}/${visitor}`;
    const cache = (caches as unknown as { default: Cache }).default;
    if (await cache.match(key)) return json({ ok: true, duplicate: true }, { status: 202 });
    await cache.put(key, new Response('1', { headers: { 'cache-control': 'public, max-age=86400' } }));
  }
  const col = body.v === 1 ? 'votes_up' : 'votes_down';
  const r = await s.db.run(`UPDATE offers SET ${col} = ${col} + 1 WHERE id = ? AND market = ? AND publish_status = 'published'`, [body.o!, s.market]);
  return r.changes ? json({ ok: true }, { status: 202 }) : json({ ok: false }, { status: 404 });
};
