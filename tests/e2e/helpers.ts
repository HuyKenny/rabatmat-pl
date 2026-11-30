import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Read-only access to the e2e local D1 (tmp/e2e-state) to find ids of seeded rows. */
export function e2eDb(): DatabaseSync {
  const dir = join(process.cwd(), 'tmp/e2e-state/v3/d1/miniflare-D1DatabaseObject');
  const f = readdirSync(dir).find((x) => x.endsWith('.sqlite') && x !== 'metadata.sqlite')!;
  return new DatabaseSync(join(dir, f), { readOnly: true });
}

/** Raw HTTP request with an arbitrary Host header (fetch does not allow overriding Host). */
export function raw(port: number, path: string, opts: { host?: string; method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, method: opts.method ?? 'GET', headers: { host: opts.host ?? `localhost:${port}`, ...(opts.headers ?? {}) } }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}
