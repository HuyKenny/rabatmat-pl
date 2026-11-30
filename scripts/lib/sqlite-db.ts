/**
 * node:sqlite implementation of the Db interface — tests, the import CLI (dry runs) and backup/restore checks.
 * Never bundled into a Worker.
 */
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db, Param, RunResult } from '../../src/lib/db/types';

export class SqliteDb implements Db {
  readonly raw: DatabaseSync;
  constructor(path = ':memory:') {
    this.raw = new DatabaseSync(path);
    this.raw.exec('PRAGMA foreign_keys = ON;');
  }
  async all<T>(sql: string, params: Param[] = []): Promise<T[]> {
    return this.raw.prepare(sql).all(...params) as T[];
  }
  async first<T>(sql: string, params: Param[] = []): Promise<T | null> {
    return (this.raw.prepare(sql).get(...params) as T | undefined) ?? null;
  }
  async run(sql: string, params: Param[] = []): Promise<RunResult> {
    const r = this.raw.prepare(sql).run(...params);
    return { changes: Number(r.changes), lastRowId: Number(r.lastInsertRowid) };
  }
  async batch(stmts: Array<{ sql: string; params?: Param[] }>): Promise<RunResult[]> {
    const out: RunResult[] = [];
    this.raw.exec('BEGIN');
    try {
      for (const s of stmts) {
        const r = this.raw.prepare(s.sql).run(...(s.params ?? []));
        out.push({ changes: Number(r.changes), lastRowId: Number(r.lastInsertRowid) });
      }
      this.raw.exec('COMMIT');
    } catch (e) {
      this.raw.exec('ROLLBACK');
      throw e;
    }
    return out;
  }
  close(): void {
    this.raw.close();
  }
}

/** Fresh in-memory DB with all migrations applied (same files wrangler applies to D1). */
export function migratedDb(root = new URL('../../', import.meta.url).pathname): SqliteDb {
  const db = new SqliteDb();
  const dir = join(root, 'migrations');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) db.raw.exec(readFileSync(join(dir, f), 'utf8'));
  return db;
}
