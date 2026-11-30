/** Admin data export (JSON). Protected by the admin middleware (Access JWT); never cached. */
import type { APIRoute } from 'astro';
import { exportAll } from '../../../../lib/admin/backup';
import { site } from '../../../../lib/server/site';

export const prerender = false;

export const GET: APIRoute = async ({ locals }) => {
  const s = site();
  const data = await exportAll(s.db);
  await s.db.run('INSERT INTO audit_log (at, actor, action, entity, entity_id, market, diff_json) VALUES (?,?,?,?,?,?,?)', [s.now, locals.adminEmail ?? '?', 'export', 'all', '', s.market, '{}']);
  return new Response(JSON.stringify(data), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="rabatmat-pl-${new Date().toISOString().slice(0, 10)}.json"`, 'cache-control': 'private, no-store' },
  });
};
