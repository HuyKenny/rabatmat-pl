/** Weekly-ish logical backup of production D1 (all tables as JSON) + list of R2 media keys → backups/rabatmat-pl/ on the workstation (not in git).
 *   tsx scripts/backup-d1.ts --target production */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openTarget, parseTarget } from './lib/target';

const target = parseTarget(process.argv.slice(2));
const db = openTarget(target);
const dir = join('/home/kenny/ai/backups/rabatmat-pl', `${new Date().toISOString().slice(0, 10)}-${target}`);
mkdirSync(dir, { recursive: true });
const tables = (await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name")).map((t) => t.name);
let rows = 0;
for (const t of tables) {
  const data = await db.all<Record<string, unknown>>(`SELECT * FROM "${t}"`);
  rows += data.length;
  writeFileSync(join(dir, `${t}.json`), JSON.stringify(data));
}
console.log(`backup ${target}: ${tables.length} tables, ${rows} rows → ${dir}`);
