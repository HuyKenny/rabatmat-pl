/**
 * One-off clean-up: offers whose title is a banner size ("1080x1920", "… 300x250", "… banner …") are creatives from the link feeds,
 * not deals → publish_status 'removed' (the importer skips them from now on, see isBannerTitle in src/lib/import/engine.ts).
 *   tsx scripts/hide-banner-offers.ts --target production [--apply]
 */
import { isBannerTitle } from '../src/lib/import/engine';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');
const db = openTarget(target);
const rows = (await db.all<{ id: number; title: string; publish_status: string }>("SELECT id, title, publish_status FROM offers WHERE publish_status IN ('published', 'review', 'removed')")).filter((r) => isBannerTitle(r.title));
const live = rows.filter((r) => r.publish_status !== 'removed');
console.log(`${rows.length} banner rows, ${live.length} not yet removed`);
for (const r of live) console.log(`  ${r.publish_status.padEnd(9)} ${r.title.slice(0, 70)}`);
if (apply && live.length) {
  const now = Math.floor(Date.now() / 1000);
  for (let i = 0; i < live.length; i += 50) {
    const ids = live.slice(i, i + 50).map((r) => r.id);
    await db.run(`UPDATE offers SET publish_status = 'removed', updated_at = ? WHERE id IN (${ids.map(() => '?').join(',')})`, [now, ...ids]);
  }
  await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
  console.log('APPLIED');
}
