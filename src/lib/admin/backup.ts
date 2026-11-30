/**
 * Export / restore of all Slovak data as JSON (D1 `export` cannot be relied on for every case, and a JSON dump
 * is diffable and restorable into a fresh database). Order respects foreign keys.
 */
import type { Db, Param } from '../db/types';

export const TABLES = [
  'markets', 'settings', 'networks', 'network_accounts', 'brands', 'stores', 'categories', 'store_categories', 'campaigns', 'offers',
  'article_categories', 'media', 'articles', 'pages', 'flyer_chains', 'flyers', 'flyer_pages', 'product_deals',
  'import_sources', 'import_runs', 'import_errors', 'audit_log', 'click_daily', 'redirects', 'hreflang_pairs', 'legacy_map',
] as const;

export interface Backup { format: 'rabatmat-pl-backup'; version: 1; created_at: string; tables: Record<string, Array<Record<string, Param>>> }

export async function exportAll(db: Db): Promise<Backup> {
  const tables: Backup['tables'] = {};
  for (const t of TABLES) {
    const rows: Array<Record<string, Param>> = [];
    for (let offset = 0; ; offset += 2000) {
      const chunk = await db.all<Record<string, Param>>(`SELECT * FROM ${t} LIMIT 2000 OFFSET ${offset}`);
      rows.push(...chunk);
      if (chunk.length < 2000) break;
    }
    tables[t] = rows;
  }
  return { format: 'rabatmat-pl-backup', version: 1, created_at: new Date().toISOString(), tables };
}

/** Replaces the content of every table with the backup (target must be an SK database with the same schema). */
export async function restoreAll(db: Db, backup: Backup): Promise<Record<string, number>> {
  if (backup.format !== 'rabatmat-pl-backup' || backup.version !== 1) throw new Error('not a rabatmat-pl backup');
  const counts: Record<string, number> = {};
  const del: Array<{ sql: string; params?: Param[] }> = [...TABLES].reverse().map((t) => ({ sql: `DELETE FROM ${t}` }));
  await db.batch(del);
  for (const t of TABLES) {
    const rows = backup.tables[t] ?? [];
    counts[t] = rows.length;
    for (let i = 0; i < rows.length; i += 50) {
      const stmts = rows.slice(i, i + 50).map((r) => {
        const cols = Object.keys(r).filter((c) => /^[a-z0-9_]+$/.test(c));
        return { sql: `INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, params: cols.map((c) => r[c] ?? null) };
      });
      await db.batch(stmts);
    }
  }
  return counts;
}
