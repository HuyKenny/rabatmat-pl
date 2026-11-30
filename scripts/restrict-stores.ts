/** Marks adult/gambling/dating stores (restricted_reason) and pulls published ones back to review unless an editor locked the status. */
import { restrictedReason } from '../src/lib/core/restricted';
import { locked } from '../src/lib/import/engine';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const stores = await db.all<{ id: number; name: string; domain: string | null; status: string; restricted_reason: string | null; locked_fields: string }>("SELECT id, name, domain, status, restricted_reason, locked_fields FROM stores WHERE market = 'pl'");
const stmts: Array<{ sql: string; params: Array<string | number> }> = [];
for (const s of stores) {
  const r = restrictedReason(s.name, s.domain ?? '');
  if (!r || (s.restricted_reason === r && s.status !== 'published')) continue;
  const pull = s.status === 'published' && !locked(s.locked_fields).has('status');
  console.log(`${pull ? 'hide' : 'mark'} ${s.name} (${s.domain}) — ${r}`);
  stmts.push({ sql: `UPDATE stores SET restricted_reason = ?${pull ? ", status = 'review'" : ''}, updated_at = ? WHERE id = ?`, params: [r, now, s.id] });
}
if (apply && stmts.length) {
  stmts.push({ sql: "UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", params: [now] });
  await db.batch(stmts);
}
console.log(`${apply ? 'APPLIED' : 'DRY RUN'} ${target}: ${stmts.length - (apply && stmts.length ? 1 : 0)} stores`);
