/**
 * Finds approved PL campaigns that the affiliate network no longer lists as joined (programme ended / we were removed).
 * The importers never downgrade a campaign the network stops returning, so such campaigns stay 'approved' and their stores keep sending visitors
 * through a dead tracking link. Candidates = approved campaigns not refreshed for >2 days relative to the newest campaign of the same network.
 * Each candidate is checked READ-ONLY against the live network listing:
 *   - live + joined            → keep (the importer just skipped it, e.g. country filter)
 *   - live + not joined        → ended  → approval_status = 'rejected'
 *   - not listed at all        → ended  → approval_status = 'rejected'
 *   - manual / own campaigns   → never touched (no live listing to compare with)
 * --apply sets approval_status = 'rejected' and locks the field so the importer cannot re-approve it; then run unlink-ended-affiliate.ts
 * to switch the offers of those stores to the shop's own URL.
 *   tsx scripts/audit-ended-affiliate.ts --target production [--apply] [--report path.md]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { apCatalogEntry } from '../src/lib/import/adapters/affiliateport';
import { ehubCatalogEntry } from '../src/lib/import/adapters/ehub';
import { openTarget, parseTarget } from './lib/target';

const argv = process.argv.slice(2);
const target = parseTarget(argv);
const apply = argv.includes('--apply');
const reportPath = argv.includes('--report') ? argv[argv.indexOf('--report') + 1] : null;
if (apply && target === 'production' && process.env.KSK_PRODUCTION_APPROVED !== 'yes') throw new Error('production needs KSK_PRODUCTION_APPROVED=yes');

// credentials: process env first (GitHub Actions secrets), then the local credentials folder on Kenny's machine
const env: Record<string, string> = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => typeof e[1] === 'string'));
for (const f of ['.kuponmat-credentials.env', '.rabatmat-pl-credentials.env', '.kakapo-credentials.env', '.affiliateport-credentials.env']) {
  if (!existsSync(`/home/kenny/ai/credentials/${f}`)) continue;
  for (const l of readFileSync(`/home/kenny/ai/credentials/${f}`, 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(l.trim());
    if (m && !env[m[1]!]) env[m[1]!] = m[2]!.replace(/^["']|["']$/g, '');
  }
}
env.CJ_CID ??= '4867607';
env.DOGNET_CHANNEL_CODE_PL ??= env.DOGNET_CHANNEL_CODE ?? '';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const getJson = async (url: string, init?: RequestInit): Promise<any> => {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url, init);
    if (r.status === 429) { await sleep(5000 * (i + 1)); continue; }
    if (!r.ok) throw new Error(`${r.status} ${url.replace(/(key|apiKey|token)=[^&]+/gi, '$1=…')}`);
    return r.json();
  }
  throw new Error('429 persists');
};

// live membership per network: external_id → 'approved' | other status. A network whose listing could not be read is absent from the map (candidates are then left alone).
const live = new Map<string, Map<string, string>>();

async function loadEhub(): Promise<void> {
  const m = new Map<string, string>();
  for (let page = 1; page <= 20; page++) {
    const r = await getJson(`https://api.ehub.cz/v3/publishers/${env.EHUB_PUBLISHER_ID}/campaigns?apiKey=${env.EHUB_API_KEY}&perPage=100&page=${page}`);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const list: any[] = r.campaigns ?? [];
    for (const c of list) {
      const e = ehubCatalogEntry(c);
      if (!('skip' in e)) m.set(e.campaign.externalId, e.campaign.approval);
      else m.set(String(c.id), 'skipped');
    }
    if (list.length < 100) break;
  }
  live.set('ehub', m);
}

async function loadAp(): Promise<void> {
  const m = new Map<string, string>();
  for (let page = 1; page <= 30; page++) {
    const r = await getJson(`https://affiliateport.scaletrk.com/api/v2/affiliate/offers?api-key=${encodeURIComponent(env.AFFILIATEPORT_API_KEY_FULL ?? '')}&page=${page}&perPage=100`);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const list: any[] = r.info?.offers ?? [];
    for (const o of list) {
      const e = apCatalogEntry(o);
      m.set(String(o.id), 'skip' in e ? 'skipped' : e.campaign.approval);
    }
    if (list.length < 100) break;
  }
  live.set('affiliateport', m);
}

async function loadCj(): Promise<void> {
  const m = new Map<string, string>();
  const auth = { headers: { authorization: `Bearer ${env.CJ_API_KEY}` } };
  for (let p = 1; p <= 10; p++) {
    const url = `https://advertiser-lookup.api.cj.com/v2/advertiser-lookup?${new URLSearchParams({ 'requestor-cid': env.CJ_CID ?? '', 'advertiser-ids': 'joined', 'records-per-page': '100', 'page-number': String(p) })}`;
    const xml = await (await fetch(url, auth)).text();
    const ids = [...xml.matchAll(/<advertiser-id>(\d+)<\/advertiser-id>/g)].map((x) => x[1]!);
    for (const id of ids) m.set(id, 'approved');
    if (ids.length < 100) break;
  }
  live.set('cj', m);
}

async function loadDognet(): Promise<void> {
  const m = new Map<string, string>();
  const login = await getJson('https://api.app.dognet.com/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: env.DOGNET_EMAIL, password: env.DOGNET_PASSWORD }) });
  const auth = { authorization: `Bearer ${login.token}`, 'content-type': 'application/json' };
  const ch = await getJson('https://api.app.dognet.com/api/v1/ad-channels?page=1&per-page=50', { headers: auth });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const channel = (ch.data ?? []).find((c: any) => String(c.code).toLowerCase() === (env.DOGNET_CHANNEL_CODE_PL ?? '').toLowerCase());
  if (!channel) throw new Error('Dognet PL channel not found');
  for (let page = 1; page <= 30; page++) {
    const r = await getJson(`https://api.app.dognet.com/api/v1/campaigns/mine/filter?page=${page}&per-page=50`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ filter: [{ ad_channel_id: { eq: channel.id } }, { ad_channel_in_campaign_status: { eq: 1 } }], expand: 'countries' }),
    });
    for (const c of r.data ?? []) m.set(String(c.id), 'approved');
    if (page >= Number(r.meta?.last_page ?? page)) break;
    await sleep(1200);
  }
  live.set('dognet', m);
}

const loaders: Record<string, () => Promise<void>> = { ehub: loadEhub, affiliateport: loadAp, cj: loadCj, dognet: loadDognet };
const errors: string[] = [];
for (const [n, f] of Object.entries(loaders)) {
  try { await f(); console.log(`live ${n}: ${live.get(n)!.size} campaigns`); } catch (e) { errors.push(`${n}: ${(e as Error).message}`); }
}

const db = openTarget(target);
const now = Math.floor(Date.now() / 1000);
const cands = await db.all<{ id: number; network_id: string; external_id: string; name: string; slug: string | null; fetched: string; locked_fields: string; aff: number }>(
  `SELECT c.id, c.network_id, c.external_id, c.name, s.slug, datetime(c.fetched_at, 'unixepoch') AS fetched, c.locked_fields,
     (SELECT COUNT(*) FROM offers o WHERE o.store_id = s.id AND o.link_status = 'affiliate' AND o.publish_status IN ('published', 'review')) AS aff
   FROM campaigns c LEFT JOIN stores s ON s.id = c.store_id
   WHERE c.market = 'pl' AND c.approval_status = 'approved' AND c.network_id IN ('cj', 'dognet', 'affiliateport', 'ehub')
     AND c.fetched_at < (SELECT MAX(c2.fetched_at) FROM campaigns c2 WHERE c2.network_id = c.network_id AND c2.market = 'pl') - 172800
   ORDER BY c.network_id, c.name`,
);
const keep: string[] = [];
const ended: typeof cands = [];
const manual: string[] = [];
const unknown: string[] = [];
for (const c of cands) {
  const l = live.get(c.network_id);
  if (/^manual/.test(c.external_id)) { manual.push(`${c.name} (${c.network_id}/${c.external_id})`); continue; }
  if (!l) { unknown.push(`${c.name} (${c.network_id}: listing not readable)`); continue; }
  const st = l.get(c.external_id);
  if (st === 'approved') keep.push(`${c.name} (${c.network_id})`);
  else if (st === 'skipped') unknown.push(`${c.name} (${c.network_id}: listed, but skipped by the importer's PL filter — approval unknown)`);
  else ended.push(c);
}
// a campaign whose id is not a plain number for its network (e.g. CJ advertiser ids are numeric, own/manual ones are not) is checked above only when listed — be explicit about what we did
const lines = [
  `# Ended affiliate programmes — ${new Date().toISOString().slice(0, 10)} (${target})`,
  '',
  `Candidates (approved, not refreshed >2 d): ${cands.length}. Listing errors: ${errors.length ? errors.join('; ') : 'none'}.`,
  '',
  `## Ended — will be set to rejected (${ended.length})`,
  ...ended.map((c) => `- ${c.network_id} · ${c.name} · store ${c.slug ?? '-'} · last fetched ${c.fetched} · live status: ${live.get(c.network_id)!.get(c.external_id) ?? 'not listed'} · ${c.aff} affiliate offers`),
  '',
  `## Still joined at the network (kept) (${keep.length})`, ...keep.map((x) => `- ${x}`),
  '',
  `## Manual campaigns, no live listing to compare (${manual.length})`, ...manual.map((x) => `- ${x}`),
  '',
  `## Not checked (${unknown.length})`, ...unknown.map((x) => `- ${x}`),
];
console.log(lines.join('\n'));
if (reportPath) writeFileSync(reportPath, lines.join('\n') + '\n');
if (apply && ended.length) {
  for (const c of ended) {
    const lk = new Set<string>(JSON.parse(c.locked_fields || '[]'));
    lk.add('approval_status');
    await db.run("UPDATE campaigns SET approval_status = 'rejected', locked_fields = ?, updated_at = ? WHERE id = ?", [JSON.stringify([...lk]), now, c.id]);
  }
  await db.run("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [now]);
  console.log(`APPLIED: ${ended.length} campaigns set to rejected`);
} else console.log(apply ? 'nothing to apply' : 'DRY RUN');
