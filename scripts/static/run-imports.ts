/**
 * Daily import for the static site (replaces the rabatmat-pl-import Worker cron, Cloudflare Free plan 2026-11).
 * Runs every due source of the import engine to completion against the LOCAL copy of the production D1
 * (the sqlite file given by --db); scripts/static/d1-diff.py then pushes the changed rows back to D1.
 *
 *   tsx scripts/static/run-imports.ts --db <file.sqlite> [--all] [--only ehub-sk,cj-sk]
 *
 * Network secrets come from the environment (GitHub Secrets in CI) or, on Kenny's machine, from ~/ai/credentials.
 */
import { existsSync, readFileSync } from 'node:fs';
import { runImport } from '../../src/lib/import/engine';
import { SqliteDb } from '../lib/sqlite-db';

const argv = process.argv.slice(2);
const arg = (k: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);
const file = arg('--db');
if (!file || !existsSync(file)) throw new Error('usage: run-imports.ts --db <local d1 sqlite> [--all] [--only a,b]');
const only = arg('--only')?.split(',');

const NAMES = ['EHUB_PUBLISHER_ID', 'EHUB_API_KEY', 'CJ_API_KEY', 'CJ_WEBSITE_ID', 'CJ_CID', 'AFFIAL_AID', 'DOGNET_EMAIL', 'DOGNET_PASSWORD', 'DOGNET_CHANNEL_CODE', 'AFFILIATEPORT_PARTNER_ID', 'AFFILIATEPORT_API_KEY_FULL', 'ESPOLUPRACE_NETWORK_ID', 'ESPOLUPRACE_API_KEY', 'AWIN_API_TOKEN', 'AWIN_PUBLISHER_ID'];
const secrets: Record<string, string | undefined> = {};
for (const n of NAMES) if (process.env[n]) secrets[n] = process.env[n];
if (!secrets.EHUB_API_KEY && existsSync('/home/kenny/ai/credentials')) {
  for (const f of ['.kuponmat-credentials.env', '.rabatmat-pl-credentials.env', '.affial-credentials.env', '.affiliateport-credentials.env', '.awin-credentials.env']) {
    for (const line of readFileSync(`/home/kenny/ai/credentials/${f}`, 'utf8').split('\n')) {
      const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (m) secrets[m[1]!] = m[2]!.trim().replace(/^["']|["']$/g, '');
    }
  }
  if (secrets.CJ_WEBSITE_ID_PL) secrets.CJ_WEBSITE_ID = secrets.CJ_WEBSITE_ID_PL; // rabatmat.pl's own CJ website
  if (secrets.DOGNET_CHANNEL_CODE_PL) secrets.DOGNET_CHANNEL_CODE = secrets.DOGNET_CHANNEL_CODE_PL;
}
secrets.CJ_CID ??= '4867607';
secrets.AFFILIATEPORT_PARTNER_ID ??= '5453';

const transport = (url: string, init: RequestInit) => fetch(url, { ...init, headers: { 'user-agent': 'Mozilla/5.0 (compatible; RabatmatPL-import/1.0; +https://rabatmat.pl/)', ...(init.headers as Record<string, string> | undefined) } });

const db = new SqliteDb(file);
const now = Math.floor(Date.now() / 1000);
// retention (docs/OPERATIONS.md, privacy policy): click sums 14 months, import logs 180 days
await db.batch([
  { sql: "DELETE FROM click_daily WHERE day < date('now', '-425 days')" },
  { sql: 'DELETE FROM import_runs WHERE started_at < ? AND status != ?', params: [now - 180 * 86400, 'running'] },
]);
// once-a-day schedule: a source is due if it would come due before the next daily run (20 h window)
const rows = await db.all<{ id: string }>(
  `SELECT id FROM import_sources WHERE market = 'pl' AND enabled = 1 ${argv.includes('--all') || only ? '' : 'AND (next_run_at IS NULL OR next_run_at <= ? OR current_run_id IS NOT NULL)'} ORDER BY id`,
  argv.includes('--all') || only ? [] : [now + 20 * 3600],
);
let failed = 0;
for (const { id } of rows) {
  if (only && !only.includes(id)) continue;
  // a lock left by a cancelled Worker / earlier run: the local copy has no concurrent writer
  await db.run('UPDATE import_sources SET lock_owner = NULL, lock_until = NULL WHERE id = ?', [id]);
  const t0 = Date.now();
  for (let round = 0; round < 30; round++) {
    const r = await runImport(db, { sourceId: id, trigger: 'cron', timeoutMs: 60_000, owner: `actions-${process.pid}`, transport, secrets, maxPages: 50 });
    if (r.status === 'in_progress') continue;
    console.log(`${id}: ${r.status} — fetched ${r.fetched}, new ${r.inserted}, updated ${r.updated}, review ${r.toReview}, retired ${r.deactivated}${r.message ? ` (${r.message})` : ''} ${Math.round((Date.now() - t0) / 1000)} s`);
    if (r.status === 'failed') failed++;
    break;
  }
}
db.close();
if (failed === rows.length && rows.length > 0) process.exit(1);
