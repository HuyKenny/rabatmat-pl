/** Morning digest for rabatmat.pl (plain text): what appeared in the last 24 h and what waits for a decision. */
import { openTarget, parseTarget } from './lib/target';

const db = openTarget(parseTarget(process.argv.slice(2)));
const nowS = Math.floor(Date.now() / 1000);
const since = nowS - 26 * 3600;
const n = async (sql: string, p: Array<string | number> = []) => (await db.first<{ n: number }>(sql, p))!.n;
const names = async (sql: string, p: Array<string | number> = []) => (await db.all<{ name: string }>(sql, p)).map((r) => r.name);

const newOffers = await n("SELECT COUNT(*) n FROM offers WHERE market = 'pl' AND publish_status = 'published' AND published_at >= ?", [since]);
const newCodes = await n("SELECT COUNT(*) n FROM offers WHERE market = 'pl' AND publish_status = 'published' AND published_at >= ? AND code IS NOT NULL AND code != ''", [since]);
const newStores = await names("SELECT name FROM stores WHERE market = 'pl' AND status = 'published' AND published_at >= ? ORDER BY name LIMIT 15", [since]);
const reviewOffers = await n("SELECT COUNT(*) n FROM offers WHERE market = 'pl' AND publish_status = 'review' AND market_status != 'rejected'");
const reviewStores = await n("SELECT COUNT(*) n FROM stores WHERE market = 'pl' AND status = 'review' AND restricted_reason IS NULL");
const noOffer = await n("SELECT COUNT(*) n FROM stores s WHERE s.market = 'pl' AND s.status = 'published' AND NOT EXISTS (SELECT 1 FROM offers o WHERE o.store_id = s.id AND o.publish_status = 'published' AND (o.ends_at IS NULL OR o.ends_at > ?))", [nowS]);
const total = await n("SELECT COUNT(*) n FROM stores WHERE market = 'pl' AND status = 'published'");
const noText = await n("SELECT COUNT(*) n FROM stores WHERE market = 'pl' AND status = 'published' AND (description_html IS NULL OR description_html = '')");
const failed = await db.all<{ source_id: string }>("SELECT r.source_id FROM import_runs r WHERE r.id IN (SELECT MAX(id) FROM import_runs WHERE dry_run = 0 GROUP BY source_id) AND r.status IN ('failed', 'aborted')");
console.log(
  [
    '**rabatmat.pl — ranní kontrola**',
    `Nové ponuky za 24 h: **${newOffers}** (z toho s kódem ${newCodes}); nové obchody: ${newStores.length ? newStores.join(', ') : '—'}`,
    `Veřejných obchodů ${total}, z nich bez živé ponuky ${noOffer}, bez dlouhého textu ${noText}`,
    `Čeká na rozhodnutí: ${reviewOffers} ponuk a ${reviewStores} obchodů v kontrole (/admin/kontrola/)`,
    failed.length ? `⚠️ Poslední běh selhal: ${failed.map((f) => f.source_id).join(', ')}` : 'Importy: bez chyb',
  ].join('\n'),
);
