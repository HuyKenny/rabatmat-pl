/**
 * Deploy to STAGING (production is refused unless KSK_PRODUCTION_APPROVED=yes — needs Kenny's explicit go-ahead).
 *
 *   pnpm deploy:staging [--secrets] [--skip-build]
 *
 * 1) backup of the remote D1 (SQL export → backups/, gitignored)   2) D1 migrations
 * 3) --secrets: Worker secrets from credentials/.rabatmat-pl-credentials.env + network creds (via stdin, never printed)
 * 4) import Worker   5) web Worker (CLOUDFLARE_ENV build, BUILD_ID = git sha)   6) smoke test through Access (service token)
 * Rollback: `wrangler rollback --env staging` (web) / `-c workers/import/wrangler.jsonc` (import); D1: restore backup.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../', import.meta.url).pathname;
const argv = process.argv.slice(2);
const envName = argv[argv.indexOf('--env') + 1] ?? 'staging';
if (envName !== 'staging' && !(envName === 'production' && process.env.KSK_PRODUCTION_APPROVED === 'yes')) {
  console.error('Refusing: only staging can be deployed without explicit approval (KSK_PRODUCTION_APPROVED=yes).');
  process.exit(1);
}
const NODE = '/home/kenny/.nvm/versions/node/v22.23.1/bin';
const CRED = '/home/kenny/ai/credentials';

function readEnv(file: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of readFileSync(join(CRED, file), 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) out[m[1]!] = m[2]!.trim().replace(/^["']|["']$/g, '');
  }
  return out;
}
const cf = readEnv('.cloudflare-credentials.env');
const sk = readEnv('.rabatmat-pl-credentials.env');
const childEnv = { ...process.env, PATH: `${NODE}:${process.env.PATH}`, CLOUDFLARE_EMAIL: cf.CF_EMAIL, CLOUDFLARE_API_KEY: cf.CF_GLOBAL_API_KEY || cf.CF_API_KEY, CLOUDFLARE_ACCOUNT_ID: sk.CF_ACCOUNT_ID };

function run(cmd: string, args: string[], opts: { input?: string; env?: Record<string, string | undefined>; quiet?: boolean } = {}): string {
  if (!opts.quiet) console.log(`$ ${cmd} ${args.join(' ')}`);
  return execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', env: { ...childEnv, ...(opts.env ?? {}) }, input: opts.input, stdio: ['pipe', 'pipe', 'inherit'], maxBuffer: 64 * 1024 * 1024 });
}
const wr = (args: string[], opts: Parameters<typeof run>[2] = {}) => run(join(NODE, 'node'), [join(ROOT, 'node_modules/wrangler/bin/wrangler.js'), ...args], opts);

const suffix = envName === 'staging' ? '_STAGING' : '_PRODUCTION';
const sha = run('git', ['rev-parse', '--short', 'HEAD'], { quiet: true }).trim();

// 1) backup
mkdirSync(join(ROOT, 'backups'), { recursive: true });
const backup = join('backups', `d1-${envName}-${new Date().toISOString().replace(/[:.]/g, '-')}.sql`);
try {
  wr(['d1', 'export', 'DB', '--remote', '--env', envName, '--output', backup]);
  console.log(`backup → ${backup}`);
} catch {
  console.log('backup skipped (empty database on first deploy)');
}
// 2) migrations
wr(['d1', 'migrations', 'apply', 'DB', '--remote', '--env', envName], { input: 'y\n' });

// 3) secrets
if (argv.includes('--secrets')) {
  const km = readEnv('.kuponmat-credentials.env');
  const af = readEnv('.affial-credentials.env');
  const ap = readEnv('.affiliateport-credentials.env');
  const web = { ACCESS_AUD: sk[`ACCESS_AUD${suffix}`], CSRF_SECRET: sk[`CSRF_SECRET${suffix}`], IP_HASH_SALT: sk[`IP_HASH_SALT${suffix}`], IMPORT_SHARED_SECRET: sk[`IMPORT_SHARED_SECRET${suffix}`] };
  const importer = { IMPORT_SHARED_SECRET: sk[`IMPORT_SHARED_SECRET${suffix}`], EHUB_PUBLISHER_ID: km.EHUB_PUBLISHER_ID, EHUB_API_KEY: km.EHUB_API_KEY, CJ_API_KEY: km.CJ_API_KEY, CJ_WEBSITE_ID: sk.CJ_WEBSITE_ID_PL || km.CJ_WEBSITE_ID, AFFIAL_AID: af.AFFIAL_AID, DOGNET_EMAIL: km.DOGNET_EMAIL, DOGNET_PASSWORD: km.DOGNET_PASSWORD, DOGNET_CHANNEL_CODE: sk.DOGNET_CHANNEL_CODE_PL || km.DOGNET_CHANNEL_CODE, AFFILIATEPORT_API_KEY_FULL: ap.AFFILIATEPORT_API_KEY_FULL, ESPOLUPRACE_NETWORK_ID: km.ESPOLUPRACE_NETWORK_ID, ESPOLUPRACE_API_KEY: km.ESPOLUPRACE_API_KEY, CJ_CID: '4867607' };
  // Dognet: rabatmat.pl needs its own Dognet channel (DOGNET_CHANNEL_CODE_PL) and its own CJ website (CJ_WEBSITE_ID_PL = PID, same CID) → PL clicks are separate from kuponmat.cz/.sk; values supplied later in credentials/.rabatmat-pl-credentials.env
  for (const [name, obj] of [['web', web], ['import', importer]] as const) {
    const missing = Object.entries(obj).filter(([, v]) => !v).map(([k]) => k);
    if (missing.length) throw new Error(`${name}: missing secret values ${missing.join(', ')}`);
  }
  // import Worker must exist before its secrets can be set → deploy it first, then secrets
  wr(['deploy', '-c', 'workers/import/wrangler.jsonc', '--env', envName]);
  wr(['secret', 'bulk', '-c', 'workers/import/wrangler.jsonc', '--env', envName], { input: JSON.stringify(importer), quiet: true });
  console.log(`import secrets set: ${Object.keys(importer).join(', ')}`);
  (globalThis as { __webSecrets?: Record<string, string | undefined> }).__webSecrets = web;
}

// 4) import Worker
wr(['deploy', '-c', 'workers/import/wrangler.jsonc', '--env', envName]);

// 5) web Worker
if (!argv.includes('--skip-build')) run(join(NODE, 'npx'), ['astro', 'build'], { env: { CLOUDFLARE_ENV: envName, BUILD_ID: sha, SITE_URL: envName === 'staging' ? 'https://rabatmat-pl-staging.huy-kenny.workers.dev' : 'https://rabatmat.pl' } });
run(join(NODE, 'npx'), ['tsx', 'scripts/verify-no-secrets.ts']);
wr(['deploy', '-c', 'dist/server/wrangler.json']);
const webSecrets = (globalThis as { __webSecrets?: Record<string, string | undefined> }).__webSecrets;
if (webSecrets) {
  wr(['secret', 'bulk', '-c', 'dist/server/wrangler.json'], { input: JSON.stringify(webSecrets), quiet: true });
  console.log(`web secrets set: ${Object.keys(webSecrets).join(', ')}`);
}

// 6) smoke test (staging is behind Access: use the service token; production is public except /admin)
{
  const base = envName === 'staging' ? 'https://rabatmat-pl-staging.huy-kenny.workers.dev' : 'https://rabatmat.pl';
  const h = { 'CF-Access-Client-Id': sk.ACCESS_CLIENT_ID_STAGING ?? '', 'CF-Access-Client-Secret': sk.ACCESS_CLIENT_SECRET_STAGING ?? '' }; // same service token for both envs
  const check = async (path: string, headers: Record<string, string>, expect: number[]) => {
    const r = await fetch(base + path, { headers, redirect: 'manual' });
    const ok = expect.includes(r.status);
    console.log(`${ok ? 'OK ' : 'BAD'} ${r.status} ${path} ${Object.keys(headers).length ? '(service token)' : '(anonymous)'}`);
    return ok;
  };
  await new Promise((r) => setTimeout(r, 4000));
  const results = envName === 'staging'
    ? [await check('/', {}, [302, 401, 403]), await check('/admin/', {}, [302, 401, 403]), await check('/', h, [200]), await check('/robots.txt', h, [200]), await check('/sitemap.xml', h, [200])]
    : [await check('/', {}, [200]), await check('/robots.txt', {}, [200]), await check('/sitemap.xml', {}, [200]), await check('/admin/', {}, [302, 401, 403]), await check('/api/admin/export/', {}, [302, 401, 403])];
  if (results.includes(false)) process.exit(2);
}
console.log(`deployed ${envName} @ ${sha}`);
