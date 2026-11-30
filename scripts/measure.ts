/**
 * Measures real resource use of a test scenario on STAGING (edge cache is off there → worst case per request):
 * sends page/API requests through Access (service token), then reads D1 rows read/written and Worker CPU from the
 * Cloudflare GraphQL Analytics API. Output: tmp/measure-<date>.json + a summary for docs/OPERATIONS.md.
 *
 *   tsx scripts/measure.ts [rounds=5]
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const rounds = Number(process.argv[2] ?? '5');
const env = (f: string) => Object.fromEntries(readFileSync(`/home/kenny/ai/credentials/${f}`, 'utf8').split('\n').filter((l) => /^[A-Z0-9_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
const sk = env('.rabatmat-pl-credentials.env');
const cf = env('.cloudflare-credentials.env');
const BASE = 'https://rabatmat-pl-staging.huy-kenny.workers.dev';
const H = { 'CF-Access-Client-Id': sk.ACCESS_CLIENT_ID_STAGING!, 'CF-Access-Client-Secret': sk.ACCESS_CLIENT_SECRET_STAGING!, 'user-agent': 'rabatmat-pl-measure' };

const paths = ['/', '/sklep/footshop-sk/', '/sklep/jeans-shop/', '/kategoria/panska-a-damska-moda/', '/sklepy/', '/kody-rabatowe/', '/szukaj/?q=zlava', '/api/search/?q=foot', '/sitemap-stores.xml', '/kategorie/'];
const start = new Date(Date.now() - 60_000);
const timings: Record<string, number[]> = {};
let requests = 0;
for (let r = 0; r < rounds; r++) {
  for (const p of paths) {
    const t0 = performance.now();
    const res = await fetch(BASE + p, { headers: H, redirect: 'manual' });
    await res.arrayBuffer();
    (timings[p] ??= []).push(Math.round(performance.now() - t0));
    requests++;
    if (res.status !== 200) console.log(`warn ${res.status} ${p}`);
  }
}
console.log(`sent ${requests} requests; waiting 90 s for analytics…`);
await new Promise((r) => setTimeout(r, 90_000));

async function gql(query: string, variables: Record<string, unknown>) {
  const r = await fetch('https://api.cloudflare.com/client/v4/graphql', { method: 'POST', headers: { 'content-type': 'application/json', 'X-Auth-Email': cf.CF_EMAIL!, 'X-Auth-Key': cf.CF_GLOBAL_API_KEY || cf.CF_API_KEY! }, body: JSON.stringify({ query, variables }) });
  return (await r.json()) as { data?: unknown; errors?: unknown };
}
const since = start.toISOString();
const d1 = await gql(
  `query($a: String!, $db: String!, $since: Time!) { viewer { accounts(filter: { accountTag: $a }) { d1AnalyticsAdaptiveGroups(limit: 100, filter: { databaseId: $db, datetimeMinute_geq: $since }) { sum { readQueries writeQueries rowsRead rowsWritten } } } } }`,
  { a: sk.CF_ACCOUNT_ID, db: sk.D1_STAGING_ID, since },
);
const wk = await gql(
  `query($a: String!, $since: Time!) { viewer { accounts(filter: { accountTag: $a }) { workersInvocationsAdaptive(limit: 10, filter: { scriptName: "rabatmat-pl-staging", datetime_geq: $since }) { sum { requests errors subrequests } quantiles { cpuTimeP50 cpuTimeP99 } } } } }`,
  { a: sk.CF_ACCOUNT_ID, since },
);
const median = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const out = { at: new Date().toISOString(), rounds, requests, paths, latencyMedianMs: Object.fromEntries(Object.entries(timings).map(([k, v]) => [k, median(v)])), d1, workers: wk };
mkdirSync(new URL('../tmp/', import.meta.url), { recursive: true });
const file = new URL(`../tmp/measure-${new Date().toISOString().slice(0, 10)}.json`, import.meta.url).pathname;
writeFileSync(file, JSON.stringify(out, null, 2));
console.log(JSON.stringify({ requests, d1: (d1.data as { viewer: { accounts: Array<{ d1AnalyticsAdaptiveGroups: unknown[] }> } } | undefined)?.viewer.accounts[0]?.d1AnalyticsAdaptiveGroups, workers: (wk.data as { viewer: { accounts: Array<{ workersInvocationsAdaptive: unknown[] }> } } | undefined)?.viewer.accounts[0]?.workersInvocationsAdaptive, errors: [d1.errors, wk.errors].filter(Boolean) }, null, 1));
console.log(`latency median (ms): ${JSON.stringify(out.latencyMedianMs)}`);
console.log(`saved ${file}`);
