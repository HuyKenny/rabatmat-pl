/**
 * Where scripts write: the LOCAL miniflare D1 (sqlite file under .wrangler/state) or a REMOTE D1 through
 * `wrangler d1 execute --remote --env <env>`. Never anything else — the Czech WordPress is only ever read via HTTP GET.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { SqliteDb } from './sqlite-db';
import type { Db, Param, RunResult } from '../../src/lib/db/types';

export const ROOT = new URL('../../', import.meta.url).pathname;
const NODE_BIN = dirname(process.execPath);   // the Node that runs this script (Astro 7.4+ needs Node ≥ 22.23.4; on Malina use ~/.nvm/versions/node/v24.22.3)

export type TargetName = 'local' | 'staging' | 'production';

export function parseTarget(argv: string[]): TargetName {
  const i = argv.indexOf('--target');
  const v = i >= 0 ? argv[i + 1] : 'local';
  if (v !== 'local' && v !== 'staging' && v !== 'production') throw new Error(`--target must be local|staging|production, got ${v}`);
  return v;
}

/** Local D1 sqlite file created by `wrangler d1 migrations apply DB --local`. */
export const STATE_DIR = process.env.KSK_STATE_DIR ?? '.wrangler/state';

export function localD1Path(): string {
  const dir = join(ROOT, STATE_DIR, 'v3/d1/miniflare-D1DatabaseObject');
  if (!existsSync(dir)) throw new Error('local D1 not found — run `pnpm db:migrate:local` first');
  const files = readdirSync(dir).filter((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite');
  if (files.length !== 1) throw new Error(`expected one local D1 file in ${dir}, found ${files.length}`);
  return join(dir, files[0]!);
}

export function wrangler(args: string[], opts: { input?: string } = {}): string {
  return execFileSync(join(NODE_BIN, 'node'), [join(ROOT, 'node_modules/wrangler/bin/wrangler.js'), ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${NODE_BIN}:${process.env.PATH}` },
    stdio: ['pipe', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
    ...(opts.input ? { input: opts.input } : {}),
  });
}

function lit(v: Param): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
}

/** Inline params into SQL for `wrangler d1 execute --file` (D1 CLI has no bind parameters). Values are quoted by lit(). */
export function inline(sql: string, params: Param[] = []): string {
  let i = 0;
  return sql.replace(/\?/g, () => lit(params[i++] ?? null));
}

/** Remote D1 via wrangler (reads use --json; writes are batched into one file per call). */
export class RemoteD1 implements Db {
  constructor(private env: 'staging' | 'production') {}
  private exec(sql: string): Array<{ results: unknown[]; meta?: { changes?: number; last_row_id?: number } }> {
    // --file returns only a summary; single reads go through --command to get rows back
    if (/^\s*(SELECT|WITH)\b/i.test(sql) && !sql.trim().replace(/;\s*$/, '').includes(';')) {
      const out = wrangler(['d1', 'execute', 'DB', '--remote', '--env', this.env, '--json', '--command', sql]);
      return JSON.parse(out.slice(out.indexOf('[')));
    }
    const dir = mkdtempSync(join(tmpdir(), 'ksk-'));
    const f = join(dir, 'q.sql');
    writeFileSync(f, sql);
    const out = wrangler(['d1', 'execute', 'DB', '--remote', '--env', this.env, '--json', '--file', f]);
    return JSON.parse(out.slice(out.indexOf('[')));
  }
  async all<T>(sql: string, params: Param[] = []): Promise<T[]> {
    return (this.exec(inline(sql, params))[0]?.results ?? []) as T[];
  }
  async first<T>(sql: string, params: Param[] = []): Promise<T | null> {
    return ((await this.all<T>(sql, params))[0] ?? null) as T | null;
  }
  async run(sql: string, params: Param[] = []): Promise<RunResult> {
    const r = this.exec(inline(sql, params))[0];
    return { changes: r?.meta?.changes ?? 0, lastRowId: r?.meta?.last_row_id ?? 0 };
  }
  async batch(stmts: Array<{ sql: string; params?: Param[] }>): Promise<RunResult[]> {
    if (!stmts.length) return [];
    const res = this.exec(stmts.map((s) => inline(s.sql, s.params ?? []).replace(/;\s*$/, '') + ';').join('\n'));
    return res.map((r) => ({ changes: r?.meta?.changes ?? 0, lastRowId: r?.meta?.last_row_id ?? 0 }));
  }
}

export function openTarget(t: TargetName): Db {
  if (t === 'local') return new SqliteDb(localD1Path());
  return new RemoteD1(t);
}

/** Refuse anything that could point at the Czech site's storage. */
export function assertNotCzech(...values: string[]): void {
  for (const v of values) if (/kuponmat\.cz|r9n9_|wedos/i.test(v)) throw new Error(`refusing to use a Czech production resource: ${v}`);
}
