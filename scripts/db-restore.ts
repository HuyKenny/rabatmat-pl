/**
 * Restores a JSON export (admin → Nastavenia → export, or exportAll()) into a target DB.
 * Replaces ALL rows of the Polish tables. Non-local targets need --yes. Production additionally needs KSK_PRODUCTION_APPROVED=yes.
 *   tsx scripts/db-restore.ts --target local --file backups/rabatmat-pl-2026-10-15.json
 */
import { readFileSync } from 'node:fs';
import { openTarget, parseTarget } from './lib/target';
import { restoreAll, type Backup } from '../src/lib/admin/backup';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const file = argv[argv.indexOf('--file') + 1];
if (!file || argv.indexOf('--file') < 0) throw new Error('--file <backup.json> required');
if (target !== 'local' && !argv.includes('--yes')) throw new Error(`restoring into ${target} replaces all data — add --yes`);
if (target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production restore needs KSK_PRODUCTION_APPROVED=yes');
const backup = JSON.parse(readFileSync(file, 'utf8')) as Backup;
const counts = await restoreAll(openTarget(target), backup);
console.log(`restored into ${target}: ${Object.entries(counts).filter(([, n]) => n).map(([t, n]) => `${t}=${n}`).join(', ')}`);
