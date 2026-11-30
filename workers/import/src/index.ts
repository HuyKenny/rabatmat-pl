/**
 * rabatmat-pl import Worker.
 *  - scheduled (every 30 min 02–07 UTC = once a day, Kenny 3. 11.): runs sources that are due (next_run_at) or have a checkpointed run in progress;
 *    at most 2 sources and 10 pages per source per invocation (bounded CPU/wall time).
 *  - fetch POST /run?source=…[&dry=1]: manual run from the admin through the service binding. Requires the shared
 *    secret header; the Worker has no public route in production (workers_dev off) so only the binding reaches it.
 * Network credentials exist only here (Worker secrets), never in the web Worker or the client.
 */
import { D1Db } from '../../../src/lib/db/types';
import { dueSources, runImport } from '../../../src/lib/import/engine';

interface Env {
  DB: D1Database;
  MARKET?: string;
  IMPORT_SHARED_SECRET?: string;
  AFFILIATEPORT_PARTNER_ID?: string;
  EHUB_PUBLISHER_ID?: string;
  EHUB_API_KEY?: string;
  CJ_API_KEY?: string;
  CJ_WEBSITE_ID?: string;
  AFFIAL_AID?: string;
  DOGNET_EMAIL?: string;
  DOGNET_PASSWORD?: string;
  DOGNET_CHANNEL_CODE?: string;
  AFFILIATEPORT_API_KEY_FULL?: string;
  ESPOLUPRACE_NETWORK_ID?: string;
  ESPOLUPRACE_API_KEY?: string;
  CJ_CID?: string;
}

function secrets(env: Env): Record<string, string | undefined> {
  const { EHUB_PUBLISHER_ID, EHUB_API_KEY, CJ_API_KEY, CJ_WEBSITE_ID, CJ_CID, AFFIAL_AID, DOGNET_EMAIL, DOGNET_PASSWORD, DOGNET_CHANNEL_CODE, AFFILIATEPORT_PARTNER_ID, AFFILIATEPORT_API_KEY_FULL, ESPOLUPRACE_NETWORK_ID, ESPOLUPRACE_API_KEY } = env;
  return { EHUB_PUBLISHER_ID, EHUB_API_KEY, CJ_API_KEY, CJ_WEBSITE_ID, CJ_CID, AFFIAL_AID, DOGNET_EMAIL, DOGNET_PASSWORD, DOGNET_CHANNEL_CODE, AFFILIATEPORT_PARTNER_ID, AFFILIATEPORT_API_KEY_FULL, ESPOLUPRACE_NETWORK_ID, ESPOLUPRACE_API_KEY };
}

const transport = (url: string, init: RequestInit) => fetch(url, { ...init, headers: { 'user-agent': 'Mozilla/5.0 (compatible; RabatmatPL-import/1.0; +https://rabatmat.pl/)', ...(init.headers as Record<string, string> | undefined) } });

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export default {
  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const db = new D1Db(env.DB);
    const market = env.MARKET ?? 'pl';
    const due = await dueSources(db, market, Math.floor(Date.now() / 1000));
    ctx.waitUntil(
      (async () => {
        // retention (docs/OPERATIONS.md, privacy policy): click sums 14 months, import logs 180 days
        await db.batch([
          { sql: "DELETE FROM click_daily WHERE day < date('now', '-425 days')" },
          { sql: 'DELETE FROM import_runs WHERE started_at < ? AND status != ?', params: [Math.floor(Date.now() / 1000) - 180 * 86400, 'running'] },
        ]);
        for (const id of due.slice(0, 2)) {
          const r = await runImport(db, { sourceId: id, trigger: 'cron', owner: `cron-${crypto.randomUUID().slice(0, 8)}`, transport, secrets: secrets(env), maxPages: 10 });
          console.log(JSON.stringify({ source: id, status: r.status, fetched: r.fetched, inserted: r.inserted, updated: r.updated, review: r.toReview, deactivated: r.deactivated, msg: r.message, d1: { reads: db.rowsRead, writes: db.rowsWritten, queries: db.queries } }));
        }
      })(),
    );
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== 'POST' || url.pathname !== '/run') return new Response('Not found', { status: 404 });
    const given = request.headers.get('x-import-secret') ?? '';
    if (!env.IMPORT_SHARED_SECRET || !safeEqual(given, env.IMPORT_SHARED_SECRET)) return new Response('Forbidden', { status: 403 });
    const source = url.searchParams.get('source') ?? '';
    if (!/^[a-z0-9-]{2,40}$/.test(source)) return new Response('Bad source', { status: 400 });
    const db = new D1Db(env.DB);
    const r = await runImport(db, {
      sourceId: source,
      trigger: 'manual',
      actor: (url.searchParams.get('actor') ?? 'admin').slice(0, 120),
      owner: `manual-${crypto.randomUUID().slice(0, 8)}`,
      dryRun: url.searchParams.get('dry') === '1',
      transport,
      secrets: secrets(env),
      maxPages: 20,
    });
    return Response.json({ ...r, d1: { reads: db.rowsRead, writes: db.rowsWritten, queries: db.queries } }, { status: r.status === 'failed' ? 502 : 200 });
  },
} satisfies ExportedHandler<Env>;
