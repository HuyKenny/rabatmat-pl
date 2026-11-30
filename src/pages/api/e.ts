/** Reveal / copy measurement (sendBeacon). Validated, rate limited, bot-filtered, deduplicated, aggregated per day. */
import type { APIRoute } from 'astro';
import { clientIp, json, readJson, sameOrigin } from '../../lib/server/http';
import { recordClick } from '../../lib/server/clicks';
import { site } from '../../lib/server/site';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
  if (!sameOrigin(request)) return json({ ok: false }, { status: 403 });
  const body = await readJson<{ e?: string; o?: number }>(request, 512);
  if (!body || (body.e !== 'reveal' && body.e !== 'copy') || !Number.isInteger(body.o) || body.o! <= 0) return json({ ok: false }, { status: 400 });
  const s = site();
  if (s.env.RL_EVENTS && !(await s.env.RL_EVENTS.limit({ key: clientIp(request) })).success) return json({ ok: false }, { status: 429 });
  const row = await s.db.first<{ store_id: number; network_id: string | null }>("SELECT store_id, network_id FROM offers WHERE id = ? AND market = ? AND publish_status = 'published'", [body.o!, s.market]);
  if (!row) return json({ ok: false }, { status: 404 });
  const p = recordClick(s.db, request, { market: s.market, event: body.e, offerId: body.o!, storeId: row.store_id, network: row.network_id }).catch(() => false);
  locals.cfContext?.waitUntil?.(p);
  if (!locals.cfContext) await p;
  return json({ ok: true }, { status: 202 });
};
