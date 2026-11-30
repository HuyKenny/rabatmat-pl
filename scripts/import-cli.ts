/**
 * Runs the import engine from this machine (Node fetch) against a target D1 — for sources the Cloudflare Worker cannot reach
 * (AffiliatePort's Scaleo API answers 403 to Worker egress) and for dry runs without touching production.
 *   tsx scripts/import-cli.ts --target staging affiliateport-catalog-sk
 *   tsx scripts/import-cli.ts --target local --dry-run ehub-sk
 */
import { readFileSync } from 'node:fs';
import { runImport } from '../src/lib/import/engine';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const dry = argv.includes('--dry-run') || argv.includes('--dry');
const sources = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--target');
if (!sources.length) throw new Error('usage: import-cli.ts --target <local|staging|production> [--dry-run] <source-id>…');
if (target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');

const secrets: Record<string, string | undefined> = {};
for (const f of ['.kuponmat-credentials.env', '.rabatmat-pl-credentials.env', '.affial-credentials.env', '.affiliateport-credentials.env']) {
  for (const line of readFileSync(`/home/kenny/ai/credentials/${f}`, 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) secrets[m[1]!] = m[2]!.trim().replace(/^["']|["']$/g, '');
  }
}
if (secrets.CJ_WEBSITE_ID_PL) secrets.CJ_WEBSITE_ID = secrets.CJ_WEBSITE_ID_PL; // rabatmat.pl's own CJ website
secrets.CJ_CID = '4867607';
if (secrets.DOGNET_CHANNEL_CODE_PL) secrets.DOGNET_CHANNEL_CODE = secrets.DOGNET_CHANNEL_CODE_PL; // rabatmat.pl's own Dognet channel
secrets.AFFILIATEPORT_PARTNER_ID = '5453';

const db = openTarget(target);
for (const id of sources) {
  await db.run('UPDATE import_sources SET lock_owner = NULL, lock_until = NULL WHERE id = ? AND lock_until < ?', [id, Math.floor(Date.now() / 1000)]);
  const r = await runImport(db, {
    sourceId: id, trigger: 'manual', actor: 'import-cli', owner: `cli-${process.pid}`, dryRun: dry, secrets,
    transport: (url, init) => fetch(url, { ...init, headers: { 'user-agent': 'Mozilla/5.0 (compatible; RabatmatPL-import/1.0; +https://rabatmat.pl/)', ...(init.headers as Record<string, string> | undefined) } }),
  });
  console.log(`${id}: ${r.status} — fetched ${r.fetched}, new ${r.inserted}, updated ${r.updated}, review ${r.toReview}, skipped ${r.skipped}, retired ${r.deactivated}${r.message ? ` (${r.message})` : ''}`);
}
