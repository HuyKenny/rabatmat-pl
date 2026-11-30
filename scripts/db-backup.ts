/** SQL export of a remote D1 (staging/production) into backups/ (gitignored). Usage: tsx scripts/db-backup.ts --env staging */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, wrangler } from './lib/target';

const argv = process.argv.slice(2);
const env = argv[argv.indexOf('--env') + 1];
if (env !== 'staging' && env !== 'production') throw new Error('--env staging|production');
mkdirSync(join(ROOT, 'backups'), { recursive: true });
const file = join('backups', `d1-${env}-${new Date().toISOString().replace(/[:.]/g, '-')}.sql`);
wrangler(['d1', 'export', 'DB', '--remote', '--env', env, '--output', file]);
console.log(`backup → ${file}`);
