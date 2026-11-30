/** Minimal database interface shared by D1 (Workers) and node:sqlite (tests, scripts). */
export type Param = string | number | null;

export interface RunResult { changes: number; lastRowId: number }

export interface Db {
  all<T>(sql: string, params?: Param[]): Promise<T[]>;
  first<T>(sql: string, params?: Param[]): Promise<T | null>;
  run(sql: string, params?: Param[]): Promise<RunResult>;
  /** Executes statements atomically (D1 batch = implicit transaction). */
  batch(stmts: Array<{ sql: string; params?: Param[] }>): Promise<RunResult[]>;
}

export class D1Db implements Db {
  rowsRead = 0;
  rowsWritten = 0;
  queries = 0;
  constructor(private db: D1Database) {}
  private meta(m: { rows_read?: number; rows_written?: number } | undefined): void {
    this.queries++;
    this.rowsRead += m?.rows_read ?? 0;
    this.rowsWritten += m?.rows_written ?? 0;
  }
  async all<T>(sql: string, params: Param[] = []): Promise<T[]> {
    const r = await this.db.prepare(sql).bind(...params).all<T>();
    this.meta(r.meta);
    return r.results ?? [];
  }
  async first<T>(sql: string, params: Param[] = []): Promise<T | null> {
    const rows = await this.all<T>(sql, params);
    return rows[0] ?? null;
  }
  async run(sql: string, params: Param[] = []): Promise<RunResult> {
    const r = await this.db.prepare(sql).bind(...params).run();
    this.meta(r.meta);
    return { changes: r.meta?.changes ?? 0, lastRowId: Number(r.meta?.last_row_id ?? 0) };
  }
  async batch(stmts: Array<{ sql: string; params?: Param[] }>): Promise<RunResult[]> {
    if (!stmts.length) return [];
    const res = await this.db.batch(stmts.map((s) => this.db.prepare(s.sql).bind(...(s.params ?? []))));
    return res.map((r) => {
      this.meta(r.meta);
      return { changes: r.meta?.changes ?? 0, lastRowId: Number(r.meta?.last_row_id ?? 0) };
    });
  }
}
