/**
 * Import engine (runtime-agnostic: D1 in the import Worker, node:sqlite in tests and the CLI).
 *
 * Guarantees (docs/ARCHITECTURE.md → Import):
 *  - idempotent: offers upsert on dedup_key = network|account|campaign|market|external_id
 *  - one run per source at a time: lease lock on import_sources (lock_owner, lock_until)
 *  - resumable: cursor + current_run_id are checkpointed after every page; the next invocation continues
 *  - bounded: maxPages per invocation, adapter HTTP has timeouts and limited retries
 *  - safe retirement: offers missing from the feed are retired ONLY after a complete, error-free run of a
 *    full-listing source that fetched at least half of the previous complete run
 *  - editor wins: columns listed in locked_fields are never overwritten
 */
import type { Db, Param } from '../db/types';
import { fnv1a, hostOf, isBannerTitle, normalize, slugify } from '../core/text';
import { ADAPTERS } from './adapters';
import { Http, type Transport } from './http';
import type { Adapter, CampaignDraft, OfferDraft } from './types';
import { restrictedReason } from '../core/restricted';
import { isBlockedBrand } from '../core/blocked-brands';
import { displayName } from '../core/store-name';

export interface RunOptions {
  sourceId: string;
  trigger: 'cron' | 'manual' | 'test';
  actor?: string;
  owner: string;
  dryRun?: boolean;
  maxPages?: number;
  lockSeconds?: number;
  now?: () => number;
  transport: Transport;
  secrets: Record<string, string | undefined>;
  adapters?: Record<string, Adapter>;
  sleep?: (ms: number) => Promise<void>;
  /** HTTP timeout per request (default 15 s / 20 s); the nightly Actions run raises it because the CJ API is slow */
  timeoutMs?: number;
}

export interface RunReport {
  status: 'success' | 'partial' | 'failed' | 'locked' | 'disabled' | 'in_progress';
  runId: number | null;
  complete: boolean;
  pages: number;
  fetched: number;
  inserted: number;
  updated: number;
  unchanged: number;
  skipped: number;
  toReview: number;
  deactivated: number;
  errors: string[];
  message: string;
}

interface SourceRow {
  kind?: string;
  id: string;
  network_id: string;
  account_id: number;
  market: string;
  enabled: number;
  interval_min: number;
  lock_owner: string | null;
  lock_until: number | null;
  cursor_json: string | null;
  current_run_id: number | null;
  last_full_count: number | null;
}

interface CampaignRow {
  id: number;
  external_id: string;
  approval_status: string;
  coupon_allowed: string;
  store_id: number | null;
  locked_fields: string;
  deeplink_template: string | null;
}

interface StoreRow { id: number; status: string; domain: string | null; locked_fields: string }

interface OfferRow {
  id: number;
  dedup_key: string;
  raw_hash: string | null;
  publish_status: string;
  locked_fields: string;
  store_id: number | null;
}

const OFFER_FIELDS = ['store_id', 'type', 'title', 'description', 'conditions', 'code', 'discount_kind', 'discount_value', 'currency', 'min_order_minor', 'starts_at', 'ends_at', 'ends_date_only', 'source_tz', 'target_url', 'affiliate_url', 'link_status', 'exclusive', 'market_status', 'market_evidence', 'publish_status'] as const;
type OfferField = (typeof OFFER_FIELDS)[number];

export function locked(json: string | null | undefined): Set<string> {
  try {
    const v = JSON.parse(json ?? '[]');
    return new Set(Array.isArray(v) ? v.map(String) : []);
  } catch {
    return new Set();
  }
}

/**
 * Publication policy for imported offers. Published only when ALL hold:
 * PL confirmed, campaign approved, coupons not forbidden, tracked affiliate link, not expired.
 * Rejected-for-PL rows never reach the DB (adapters skip them); anything else waits for an editor.
 */
export function decidePublish(d: { market: string; approval: string; couponAllowed: string; linkStatus: string; endsAt: number | null; now: number }): 'published' | 'review' {
  if (d.market !== 'confirmed') return 'review';
  if (d.approval !== 'approved') return 'review';
  if (d.couponAllowed === 'no') return 'review';
  if (d.linkStatus !== 'affiliate') return 'review';
  if (d.endsAt !== null && d.endsAt <= d.now) return 'review';
  return 'published';
}

/** Store display name from the campaign: prefer a domain-looking token ("Footshop.pl"), drop country tags. */
export function storeNameFrom(camp: CampaignDraft, targetHost: string): string {
  return displayName(camp.name || targetHost || camp.externalId, targetHost);
}

function sqlIn(n: number): string {
  return Array.from({ length: n }, () => '?').join(',');
}

export { isBannerTitle };

export async function runImport(db: Db, opts: RunOptions): Promise<RunReport> {
  const now = opts.now ?? (() => Math.floor(Date.now() / 1000));
  const report: RunReport = { status: 'success', runId: null, complete: false, pages: 0, fetched: 0, inserted: 0, updated: 0, unchanged: 0, skipped: 0, toReview: 0, deactivated: 0, errors: [], message: '' };
  const source = await db.first<SourceRow>('SELECT * FROM import_sources WHERE id = ?', [opts.sourceId]);
  if (!source) return { ...report, status: 'failed', message: `unknown source ${opts.sourceId}` };
  if (!source.enabled && opts.trigger === 'cron') return { ...report, status: 'disabled', message: 'source disabled' };
  const adapter = (opts.adapters ?? ADAPTERS)[source.network_id];
  if (!adapter) return { ...report, status: 'failed', message: `no adapter for ${source.network_id}` };
  const missing = adapter.requiredSecrets.filter((s) => !opts.secrets[s]);
  if (missing.length) return { ...report, status: 'failed', message: `missing secrets: ${missing.join(', ')}` };
  if (source.kind === 'catalog') return runCatalog(db, source, adapter, opts);

  // Lease lock (atomic compare-and-set).
  const t0 = now();
  const lockFor = opts.lockSeconds ?? 600;
  const lock = await db.run('UPDATE import_sources SET lock_owner = ?, lock_until = ? WHERE id = ? AND (lock_until IS NULL OR lock_until < ? OR lock_owner = ?)', [opts.owner, t0 + lockFor, source.id, t0, opts.owner]);
  if (lock.changes === 0) return { ...report, status: 'locked', message: `locked by ${source.lock_owner ?? '?'} until ${source.lock_until ?? '?'}` };

  const write = !opts.dryRun;
  let cursor: string | null = null;
  let runId: number | null = null;
  try {
    // Resume an interrupted run (cursor checkpointed) or start a new one.
    if (source.current_run_id && source.cursor_json && !opts.dryRun) {
      const prev = await db.first<{ id: number; status: string }>('SELECT id, status FROM import_runs WHERE id = ?', [source.current_run_id]);
      if (prev?.status === 'running') {
        runId = prev.id;
        cursor = (JSON.parse(source.cursor_json) as { cursor: string | null }).cursor;
      }
    }
    if (runId === null && write) {
      const r = await db.run('INSERT INTO import_runs (source_id, market, trigger, triggered_by, dry_run, status, started_at) VALUES (?, ?, ?, ?, 0, ?, ?)', [source.id, source.market, opts.trigger, opts.actor ?? null, 'running', t0]);
      runId = r.lastRowId;
      await db.run('UPDATE import_sources SET current_run_id = ?, cursor_json = ? WHERE id = ?', [runId, JSON.stringify({ cursor: null }), source.id]);
    }
    report.runId = runId;

    const http = new Http(opts.transport, { allowedHosts: adapter.hosts, timeoutMs: opts.timeoutMs ?? 15_000, retries: 2, backoffMs: 800, ...(opts.sleep ? { sleep: opts.sleep } : {}) });
    const ctx = { http, secrets: opts.secrets, now: t0 };
    const maxPages = opts.maxPages ?? 10;
    let done = false;

    for (let i = 0; i < maxPages; i++) {
      const page = await adapter.fetchPage(ctx, cursor);
      // creative banners come through the link feeds as "offers" titled "1080x1920" / "TOUS PL - FALL - 300X250" — not a deal
      const banners = page.offers.filter((o) => isBannerTitle(o.title));
      if (banners.length) {
        page.offers = page.offers.filter((o) => !isBannerTitle(o.title));
        page.skipped = [...page.skipped, ...banners.map((o) => ({ externalId: o.externalId, reason: `banner creative, not an offer: ${o.title.slice(0, 80)}` }))];
      }
      // brands that asked to be left out (src/lib/core/blocked-brands.ts): no campaign, store or offer row, not even in review
      const blocked = page.offers.filter((o) => isBlockedBrand(o.campaign.name, o.campaign.webUrl, o.targetUrl));
      if (blocked.length) {
        page.offers = page.offers.filter((o) => !blocked.includes(o));
        page.skipped = [...page.skipped, ...blocked.map((o) => ({ externalId: o.externalId, reason: 'brand opted out (blocked-brands.ts)' }))];
      }
      if (page.campaigns?.length) page.campaigns = page.campaigns.filter((c) => !isBlockedBrand(c.name, c.webUrl));
      report.pages++;
      report.fetched += page.offers.length + page.skipped.length;
      report.skipped += page.skipped.length;
      const pageStats = await processPage(db, source, adapter, page.offers, page.campaigns ?? [], runId, now(), write);
      report.inserted += pageStats.inserted;
      report.updated += pageStats.updated;
      report.unchanged += pageStats.unchanged;
      report.toReview += pageStats.toReview;
      if (write && runId !== null) {
        const errStmts = page.skipped.slice(0, 50).map((s) => ({ sql: 'INSERT INTO import_errors (run_id, source_id, at, level, external_id, message) VALUES (?, ?, ?, ?, ?, ?)', params: [runId, source.id, now(), 'warn', s.externalId, s.reason.slice(0, 300)] as Param[] }));
        await db.batch([
          ...errStmts,
          { sql: 'UPDATE import_runs SET pages = pages + 1, fetched = fetched + ?, inserted = inserted + ?, updated = updated + ?, unchanged = unchanged + ?, skipped = skipped + ?, to_review = to_review + ? WHERE id = ?', params: [page.offers.length + page.skipped.length, pageStats.inserted, pageStats.updated, pageStats.unchanged, page.skipped.length, pageStats.toReview, runId] },
          { sql: 'UPDATE import_sources SET cursor_json = ?, lock_until = ? WHERE id = ? AND lock_owner = ?', params: [JSON.stringify({ cursor: page.nextCursor }), now() + lockFor, source.id, opts.owner] },
        ]);
      }
      cursor = page.nextCursor;
      if (cursor === null) {
        done = true;
        break;
      }
    }

    if (!done) {
      report.status = 'in_progress';
      report.message = 'page budget used, will continue next invocation';
      return report;
    }

    // Finished: totals of the whole run (may span invocations).
    const totals = runId !== null ? await db.first<{ fetched: number }>('SELECT fetched FROM import_runs WHERE id = ?', [runId]) : null;
    const fetchedTotal = totals?.fetched ?? report.fetched;
    const prevFull = source.last_full_count ?? 0;
    const enough = prevFull < 10 || fetchedTotal >= Math.ceil(prevFull * 0.5);
    report.complete = adapter.fullListing && enough && fetchedTotal > 0;
    if (adapter.fullListing && !enough) report.message = `incomplete: fetched ${fetchedTotal} < 50 % of last complete run (${prevFull}); nothing retired`;
    if (report.complete && write && runId !== null) {
      // Retire offers not seen in this complete run (unless an editor locked publish_status).
      const r = await db.run(
        `UPDATE offers SET publish_status = 'removed', missing_since = COALESCE(missing_since, ?), updated_at = ?
         WHERE source = 'feed' AND network_id = ? AND account_id = ? AND market = ?
           AND (last_seen_run_id IS NULL OR last_seen_run_id != ?) AND publish_status != 'removed'
           AND locked_fields NOT LIKE '%"publish_status"%'`,
        [now(), now(), source.network_id, source.account_id, source.market, runId],
      );
      report.deactivated = r.changes;
    }
    report.status = report.complete || !adapter.fullListing ? 'success' : 'partial';
    if (write && runId !== null) {
      await db.batch([
        { sql: 'UPDATE import_runs SET status = ?, complete = ?, finished_at = ?, deactivated = ?, message = ? WHERE id = ?', params: [report.status, report.complete ? 1 : 0, now(), report.deactivated, report.message || null, runId] },
        {
          sql: `UPDATE import_sources SET cursor_json = NULL, current_run_id = NULL, lock_owner = NULL, lock_until = NULL, last_error = NULL,
                last_success_at = ?, next_run_at = ?, last_full_success_at = CASE WHEN ? = 1 THEN ? ELSE last_full_success_at END,
                last_full_count = CASE WHEN ? = 1 THEN ? ELSE last_full_count END WHERE id = ?`,
          params: [now(), now() + source.interval_min * 60, report.complete ? 1 : 0, now(), report.complete ? 1 : 0, fetchedTotal, source.id],
        },
        { sql: "UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = ? AND key = 'data_version'", params: [now(), source.market] },
      ]);
    }
    return report;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    report.status = 'failed';
    report.errors.push(msg);
    report.message = msg;
    if (write && runId !== null) {
      // A failed page aborts the run: no retirement, cursor cleared, retry later with backoff.
      await db.batch([
        { sql: 'INSERT INTO import_errors (run_id, source_id, at, level, message) VALUES (?, ?, ?, ?, ?)', params: [runId, source.id, now(), 'error', msg.slice(0, 500)] },
        { sql: "UPDATE import_runs SET status = 'failed', finished_at = ?, errors = errors + 1, message = ? WHERE id = ?", params: [now(), msg.slice(0, 500), runId] },
        { sql: 'UPDATE import_sources SET cursor_json = NULL, current_run_id = NULL, lock_owner = NULL, lock_until = NULL, last_error = ?, next_run_at = ? WHERE id = ?', params: [msg.slice(0, 500), now() + 1800, source.id] },
      ]);
    }
    return report;
  } finally {
    if (report.status === 'in_progress' || opts.dryRun) {
      // keep the checkpoint; release the lease so the next invocation can continue
      await db.run('UPDATE import_sources SET lock_owner = NULL, lock_until = NULL WHERE id = ? AND lock_owner = ?', [source.id, opts.owner]);
    }
  }
}

interface PageStats { inserted: number; updated: number; unchanged: number; toReview: number }

async function processPage(db: Db, source: SourceRow, adapter: Adapter, offers: OfferDraft[], extraCampaigns: CampaignDraft[], runId: number | null, now: number, write: boolean): Promise<PageStats> {
  const stats: PageStats = { inserted: 0, updated: 0, unchanged: 0, toReview: 0 };
  // 1) campaigns
  const camps = new Map<string, CampaignDraft>();
  for (const c of [...extraCampaigns, ...offers.map((o) => o.campaign)]) if (c.externalId) camps.set(c.externalId, { ...camps.get(c.externalId), ...c });
  const campRows = new Map<string, CampaignRow>();
  const ids = [...camps.keys()];
  for (let i = 0; i < ids.length; i += 80) {
    const chunk = ids.slice(i, i + 80);
    const rows = await db.all<CampaignRow>(`SELECT id, external_id, approval_status, coupon_allowed, store_id, locked_fields, deeplink_template FROM campaigns WHERE network_id = ? AND account_id = ? AND market = ? AND external_id IN (${sqlIn(chunk.length)})`, [source.network_id, source.account_id, source.market, ...chunk]);
    for (const r of rows) campRows.set(r.external_id, r);
  }
  const campStmts: Array<{ sql: string; params: Param[] }> = [];
  for (const c of camps.values()) {
    const row = campRows.get(c.externalId);
    if (!row) {
      campStmts.push({ sql: 'INSERT INTO campaigns (network_id, account_id, market, external_id, name, web_url, country, approval_status, coupon_allowed, restrictions_text, tracking_url, deeplink_template, fetched_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (network_id, account_id, market, external_id) DO NOTHING', params: [source.network_id, source.account_id, source.market, c.externalId, c.name, c.webUrl, c.country, c.approval, c.couponAllowed, c.restrictions, c.trackingUrl, c.deeplinkTemplate, now, now] });
      continue;
    }
    const lk = locked(row.locked_fields);
    const sets: string[] = ['fetched_at = ?'];
    const params: Param[] = [now];
    const put = (col: string, v: Param) => {
      if (!lk.has(col)) {
        sets.push(`${col} = ?`);
        params.push(v);
      }
    };
    put('name', c.name);
    put('web_url', c.webUrl);
    put('country', c.country);
    // 'unknown' from a public feed must not erase an approval an editor or another source recorded.
    if (c.approval !== 'unknown') put('approval_status', c.approval);
    if (c.couponAllowed !== 'unknown') put('coupon_allowed', c.couponAllowed);
    put('restrictions_text', c.restrictions);
    put('tracking_url', c.trackingUrl);
    if (c.deeplinkTemplate) put('deeplink_template', c.deeplinkTemplate);
    campStmts.push({ sql: `UPDATE campaigns SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, params: [...params, now, row.id] });
  }
  if (write && campStmts.length) await db.batch(campStmts);
  if (write) {
    for (let i = 0; i < ids.length; i += 80) {
      const chunk = ids.slice(i, i + 80);
      const rows = await db.all<CampaignRow>(`SELECT id, external_id, approval_status, coupon_allowed, store_id, locked_fields, deeplink_template FROM campaigns WHERE network_id = ? AND account_id = ? AND market = ? AND external_id IN (${sqlIn(chunk.length)})`, [source.network_id, source.account_id, source.market, ...chunk]);
      for (const r of rows) campRows.set(r.external_id, r);
    }
  }
  if (!offers.length) return stats;

  // 2) existing offers of this page
  const keyOf = (o: OfferDraft) => `${source.network_id}|${source.account_id}|${o.campaign.externalId}|${source.market}|${o.externalId}`;
  const keys = offers.map(keyOf);
  const existing = new Map<string, OfferRow>();
  for (let i = 0; i < keys.length; i += 80) {
    const chunk = keys.slice(i, i + 80);
    const rows = await db.all<OfferRow>(`SELECT id, dedup_key, raw_hash, publish_status, locked_fields, store_id FROM offers WHERE dedup_key IN (${sqlIn(chunk.length)})`, chunk);
    for (const r of rows) existing.set(r.dedup_key, r);
  }

  // 3) stores for campaigns without one (match by domain, else create)
  const storeCache = new Map<string, StoreRow>();
  async function storeFor(o: OfferDraft, camp: CampaignRow | undefined, publishable: boolean): Promise<number | null> {
    if (camp?.store_id) {
      if (publishable && write) await db.run("UPDATE stores SET status = 'published', published_at = COALESCE(published_at, ?), updated_at = ? WHERE id = ? AND status = 'review' AND locked_fields NOT LIKE '%\"status\"%'", [now, now, camp.store_id]);
      return camp.store_id;
    }
    const host = hostOf(o.targetUrl) || hostOf(o.campaign.webUrl);
    if (!host) return null;
    let st = storeCache.get(host) ?? (await db.first<StoreRow>('SELECT id, status, domain, locked_fields FROM stores WHERE market = ? AND domain = ?', [source.market, host]));
    if (!st && write) {
      const name = storeNameFrom(o.campaign, host);
      let slug = slugify(name);
      const clash = await db.first<{ id: number }>('SELECT id FROM stores WHERE market = ? AND slug = ?', [source.market, slug]);
      if (clash) slug = `${slug}-${slugify(host).slice(0, 20)}`;
      const brandKey = host.replace(/\.[a-z]{2,4}$/, '').split('.').pop() ?? host;
      const brand = await db.first<{ id: number }>('SELECT id FROM brands WHERE root_domain = ?', [brandKey]);
      const r = await db.run(
        `INSERT INTO stores (market, brand_id, slug, name, domain, homepage_url, status, search_norm, created_at, updated_at, published_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT (market, slug) DO NOTHING`,
        [source.market, brand?.id ?? null, slug, name, host, `https://${host}/`, publishable ? 'published' : 'review', normalize(name), now, now, publishable ? now : null],
      );
      st = r.changes ? { id: r.lastRowId, status: publishable ? 'published' : 'review', domain: host, locked_fields: '[]' } : await db.first<StoreRow>('SELECT id, status, domain, locked_fields FROM stores WHERE market = ? AND slug = ?', [source.market, slug]);
    } else if (st && publishable && st.status === 'review' && write && !locked(st.locked_fields).has('status')) {
      await db.run("UPDATE stores SET status = 'published', published_at = COALESCE(published_at, ?), updated_at = ? WHERE id = ?", [now, now, st.id]);
      st = { ...st, status: 'published' };
    }
    if (!st) return null;
    storeCache.set(host, st);
    if (camp && write && !locked(camp.locked_fields).has('store_id')) {
      await db.run('UPDATE campaigns SET store_id = ? WHERE id = ? AND store_id IS NULL', [st.id, camp.id]);
      camp.store_id = st.id;
    }
    return st.id;
  }

  // 4) upserts
  const stmts: Array<{ sql: string; params: Param[] }> = [];
  for (const o of offers) {
    const key = keyOf(o);
    const camp = campRows.get(o.campaign.externalId);
    const approval = camp?.approval_status ?? o.campaign.approval;
    const couponAllowed = camp?.coupon_allowed ?? o.campaign.couponAllowed;
    const linkStatus = o.affiliateUrl ? 'affiliate' : 'missing';
    const decided = decidePublish({ market: o.market.status, approval, couponAllowed, linkStatus, endsAt: o.endsAt, now });
    const storeId = await storeFor(o, camp, decided === 'published');
    const publish = storeId ? decided : 'review';
    const rawJson = JSON.stringify(o.raw ?? null);
    const values: Record<OfferField, Param> = {
      store_id: storeId,
      type: o.type,
      title: o.title,
      description: o.description,
      conditions: o.conditions,
      code: o.code,
      discount_kind: o.discount?.kind ?? null,
      discount_value: o.discount?.currency && o.discount.currency !== 'PLN' ? null : (o.discount?.value ?? null),
      currency: o.discount?.kind === 'amount' ? (o.discount.currency ?? null) : null,
      min_order_minor: o.minOrderMinor,
      starts_at: o.startsAt,
      ends_at: o.endsAt,
      ends_date_only: o.endsDateOnly ? 1 : 0,
      source_tz: o.sourceTz,
      target_url: o.targetUrl,
      affiliate_url: o.affiliateUrl,
      link_status: linkStatus,
      exclusive: o.exclusive ? 1 : 0,
      market_status: o.market.status,
      market_evidence: JSON.stringify(o.market.reasons),
      publish_status: publish,
    };
    const hash = fnv1a(JSON.stringify([values, approval, couponAllowed]));
    const prev = existing.get(key);
    if (publish === 'review') stats.toReview++;
    if (!prev) {
      stats.inserted++;
      const cols = [...OFFER_FIELDS, 'market', 'source', 'network_id', 'account_id', 'campaign_id', 'external_id', 'dedup_key', 'fetched_at', 'last_seen_run_id', 'raw_hash', 'raw_json', 'search_norm', 'created_at', 'updated_at', 'published_at'];
      const vals: Param[] = [...OFFER_FIELDS.map((f) => values[f]), source.market, 'feed', source.network_id, source.account_id, camp?.id ?? null, o.externalId, key, now, runId, hash, rawJson, normalize(`${o.title} ${o.code ?? ''}`), now, now, publish === 'published' ? now : null];
      stmts.push({ sql: `INSERT INTO offers (${cols.join(', ')}) VALUES (${sqlIn(cols.length)}) ON CONFLICT (dedup_key) DO NOTHING`, params: vals });
      continue;
    }
    if (prev.raw_hash === hash && prev.publish_status !== 'removed') {
      stats.unchanged++;
      stmts.push({ sql: 'UPDATE offers SET fetched_at = ?, last_seen_run_id = ?, missing_since = NULL WHERE id = ?', params: [now, runId, prev.id] });
      continue;
    }
    stats.updated++;
    const lk = locked(prev.locked_fields);
    const sets: string[] = [];
    const params: Param[] = [];
    for (const f of OFFER_FIELDS) {
      if (lk.has(f)) continue;
      // An editor-hidden offer (publish_status hidden) is always locked by the admin; never resurrect it here.
      if (f === 'publish_status' && prev.publish_status === 'hidden') continue;
      sets.push(`${f} = ?`);
      params.push(values[f]);
    }
    sets.push('campaign_id = ?', 'fetched_at = ?', 'last_seen_run_id = ?', 'missing_since = NULL', 'raw_hash = ?', 'raw_json = ?', 'updated_at = ?');
    params.push(camp?.id ?? null, now, runId, hash, rawJson, now);
    if (!lk.has('title')) {
      sets.push('search_norm = ?');
      params.push(normalize(`${o.title} ${o.code ?? ''}`));
    }
    if (publish === 'published' && !lk.has('publish_status')) {
      sets.push('published_at = COALESCE(published_at, ?)');
      params.push(now);
    }
    stmts.push({ sql: `UPDATE offers SET ${sets.join(', ')} WHERE id = ?`, params: [...params, prev.id] });
  }
  if (write) {
    for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  }
  void adapter;
  return stats;
}

/** Sources due now (cron): enabled, next_run_at passed or a run in progress. */
export async function dueSources(db: Db, market: string, now: number): Promise<string[]> {
  const rows = await db.all<{ id: string }>('SELECT id FROM import_sources WHERE market = ? AND enabled = 1 AND (next_run_at <= ? OR current_run_id IS NOT NULL) ORDER BY next_run_at LIMIT 5', [market, now]);
  return rows.map((r) => r.id);
}

/**
 * Catalog run: every PL shop of a network becomes a campaign + store (+ brand with a logo source), coupons or not.
 * Published only when the campaign is approved, has a tracking link, is a confirmed PL shop and is not
 * adult/gambling/dating; everything else waits in review. Stores are never removed by absence.
 * All reads happen up front and writes go in batches (bounded number of D1 calls).
 */
async function runCatalog(db: Db, source: SourceRow, adapter: Adapter, opts: RunOptions): Promise<RunReport> {
  const now = opts.now ?? (() => Math.floor(Date.now() / 1000));
  const t0 = now();
  const report: RunReport = { status: 'success', runId: null, complete: false, pages: 1, fetched: 0, inserted: 0, updated: 0, unchanged: 0, skipped: 0, toReview: 0, deactivated: 0, errors: [], message: '' };
  if (!adapter.fetchCatalog) return { ...report, status: 'success', message: 'adapter has no catalog' };
  const lock = await db.run('UPDATE import_sources SET lock_owner = ?, lock_until = ? WHERE id = ? AND (lock_until IS NULL OR lock_until < ? OR lock_owner = ?)', [opts.owner, t0 + (opts.lockSeconds ?? 600), source.id, t0, opts.owner]);
  if (lock.changes === 0) return { ...report, status: 'locked', message: 'locked' };
  const write = !opts.dryRun;
  let runId: number | null = null;
  try {
    if (write) runId = (await db.run('INSERT INTO import_runs (source_id, market, trigger, triggered_by, dry_run, status, started_at) VALUES (?, ?, ?, ?, 0, ?, ?)', [source.id, source.market, opts.trigger, opts.actor ?? null, 'running', t0])).lastRowId;
    report.runId = runId;
    const http = new Http(opts.transport, { allowedHosts: adapter.hosts, timeoutMs: opts.timeoutMs ?? 20_000, retries: 2, backoffMs: 800, ...(opts.sleep ? { sleep: opts.sleep } : {}) });
    const { entries, skipped } = await adapter.fetchCatalog({ http, secrets: opts.secrets, now: t0 });
    report.fetched = entries.length + skipped.length;
    report.skipped = skipped.length;

    const camps = new Map((await db.all<CampaignRow>('SELECT id, external_id, approval_status, coupon_allowed, store_id, locked_fields, deeplink_template FROM campaigns WHERE network_id = ? AND account_id = ? AND market = ?', [source.network_id, source.account_id, source.market])).map((c) => [c.external_id, c]));
    const stores = new Map((await db.all<StoreRow & { slug: string }>('SELECT id, slug, status, domain, locked_fields FROM stores WHERE market = ?', [source.market])).map((x) => [x.domain ?? `#${x.id}`, x]));
    const slugs = new Set([...stores.values()].map((x) => x.slug));
    const brands = new Map((await db.all<{ root_domain: string; logo_key: string | null }>('SELECT root_domain, logo_key FROM brands')).map((b) => [b.root_domain, b]));
    const stmts: Array<{ sql: string; params: Param[] }> = [];

    for (const e of entries) {
      const host = hostOf(e.homepage);
      if (!host) continue;
      if (isBlockedBrand(e.name, host, e.campaign.name, e.campaign.webUrl)) { report.skipped++; continue; } // brand opted out (blocked-brands.ts)
      const ex = camps.get(e.campaign.externalId);
      const lk = ex ? locked(ex.locked_fields) : new Set<string>();
      const approval = ex && (lk.has('approval_status') || e.campaign.approval === 'unknown') ? ex.approval_status : e.campaign.approval;
      const couponAllowed = ex && (lk.has('coupon_allowed') || e.campaign.couponAllowed === 'unknown') ? ex.coupon_allowed : e.campaign.couponAllowed;
      const link = e.campaign.trackingUrl ? 'affiliate' : 'missing';
      const restricted = restrictedReason(e.name, host, e.categories);
      const publishable = !restricted && decidePublish({ market: e.market.status, approval, couponAllowed, linkStatus: link, endsAt: null, now: t0 }) === 'published';
      if (!publishable) report.toReview++;

      // campaign
      if (!ex) {
        const c = e.campaign;
        stmts.push({ sql: 'INSERT INTO campaigns (network_id, account_id, market, external_id, name, web_url, country, approval_status, coupon_allowed, restrictions_text, tracking_url, deeplink_template, fetched_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (network_id, account_id, market, external_id) DO NOTHING', params: [source.network_id, source.account_id, source.market, c.externalId, c.name, c.webUrl, c.country, c.approval, c.couponAllowed, c.restrictions, c.trackingUrl, c.deeplinkTemplate, t0, t0] });
        report.inserted++;
      } else {
        const sets = ['fetched_at = ?'];
        const params: Param[] = [t0];
        const put = (col: string, v: Param) => { if (!lk.has(col)) { sets.push(`${col} = ?`); params.push(v); } };
        put('name', e.campaign.name); put('web_url', e.campaign.webUrl); put('country', e.campaign.country); put('restrictions_text', e.campaign.restrictions);
        if (e.campaign.approval !== 'unknown') put('approval_status', e.campaign.approval);
        if (e.campaign.couponAllowed !== 'unknown') put('coupon_allowed', e.campaign.couponAllowed);
        if (e.campaign.trackingUrl) put('tracking_url', e.campaign.trackingUrl);
        if (e.campaign.deeplinkTemplate) put('deeplink_template', e.campaign.deeplinkTemplate);
        stmts.push({ sql: `UPDATE campaigns SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, params: [...params, t0, ex.id] });
        report.updated++;
      }

      // store: the campaign's own store (created by the coupon import) wins over a domain match
      const own = ex?.store_id ? [...stores.values()].find((x) => x.id === ex.store_id) : undefined;
      if (own) {
        if (publishable && (own.status === 'review' || own.status === 'draft') && !locked(own.locked_fields).has('status')) {
          own.status = 'published';
          stmts.push({ sql: "UPDATE stores SET status = 'published', published_at = COALESCE(published_at, ?), updated_at = ? WHERE id = ?", params: [t0, t0, own.id] });
          report.updated++;
        }
        stmts.push({ sql: 'UPDATE stores SET restricted_reason = ?, homepage_url = COALESCE(homepage_url, ?) WHERE id = ?', params: [restricted, e.homepage, own.id] });
      }
      const st = own ? own : stores.get(host);
      if (own) {
        // fall through to the brand/logo part below
      } else if (!st) {
        const name = storeNameFrom(e.campaign, host);
        let slug = slugify(name);
        if (slugs.has(slug)) slug = `${slug}-${slugify(host).slice(0, 20)}`;
        slugs.add(slug);
        stores.set(host, { id: -1, slug, status: publishable ? 'published' : 'review', domain: host, locked_fields: '[]' });
        stmts.push({ sql: `INSERT INTO stores (market, slug, name, domain, homepage_url, status, restricted_reason, search_norm, created_at, updated_at, published_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (market, slug) DO NOTHING`, params: [source.market, slug, name, host, e.homepage, publishable ? 'published' : 'review', restricted, normalize(name), t0, t0, publishable ? t0 : null] });
        report.inserted++;
      } else if (publishable && (st.status === 'review' || st.status === 'draft') && !locked(st.locked_fields).has('status')) {
        st.status = 'published';
        stmts.push({ sql: "UPDATE stores SET status = 'published', published_at = COALESCE(published_at, ?), updated_at = ? WHERE market = ? AND domain = ?", params: [t0, t0, source.market, host] });
        report.updated++;
      }
      if (!own) {
        stmts.push({ sql: 'UPDATE stores SET restricted_reason = ?, homepage_url = COALESCE(homepage_url, ?) WHERE market = ? AND domain = ?', params: [restricted, e.homepage, source.market, host] });
        stmts.push({ sql: 'UPDATE campaigns SET store_id = (SELECT id FROM stores WHERE market = ? AND domain = ?) WHERE network_id = ? AND account_id = ? AND market = ? AND external_id = ? AND store_id IS NULL', params: [source.market, host, source.network_id, source.account_id, source.market, e.campaign.externalId] });
      }

      // brand + logo source
      const key = host.replace(/\.[a-z]{2,4}$/, '').split('.').pop() ?? host;
      if (key) {
        if (!brands.has(key)) {
          brands.set(key, { root_domain: key, logo_key: null });
          stmts.push({ sql: 'INSERT OR IGNORE INTO brands (name, slug, root_domain, created_at, updated_at) VALUES (?,?,?,?,?)', params: [e.name.replace(/\.(pl|cz|sk|com|eu)$/i, ''), slugify(key), key, t0, t0] });
        }
        if (e.logoUrl && !brands.get(key)!.logo_key) stmts.push({ sql: 'UPDATE brands SET logo_source_url = COALESCE(logo_source_url, ?) WHERE root_domain = ? AND logo_key IS NULL', params: [e.logoUrl, key] });
        stmts.push({ sql: own ? 'UPDATE stores SET brand_id = (SELECT id FROM brands WHERE root_domain = ?) WHERE id = ? AND brand_id IS NULL' : 'UPDATE stores SET brand_id = (SELECT id FROM brands WHERE root_domain = ?) WHERE market = ? AND domain = ? AND brand_id IS NULL', params: own ? [key, own.id] : [key, source.market, host] });
      }
    }
    if (write) {
      for (let i = 0; i < stmts.length; i += 100) await db.batch(stmts.slice(i, i + 100));
      const errs = skipped.slice(0, 80).map((x) => ({ sql: 'INSERT INTO import_errors (run_id, source_id, at, level, external_id, message) VALUES (?, ?, ?, ?, ?, ?)', params: [runId, source.id, now(), 'warn', x.externalId, x.reason.slice(0, 300)] as Param[] }));
      await db.batch([
        ...errs,
        { sql: "UPDATE import_runs SET status = 'success', complete = 0, finished_at = ?, pages = 1, fetched = ?, inserted = ?, updated = ?, skipped = ?, to_review = ?, message = 'catalog' WHERE id = ?", params: [now(), report.fetched, report.inserted, report.updated, report.skipped, report.toReview, runId] },
        { sql: 'UPDATE import_sources SET lock_owner = NULL, lock_until = NULL, last_error = NULL, last_success_at = ?, next_run_at = ? WHERE id = ?', params: [now(), now() + source.interval_min * 60, source.id] },
        { sql: "UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = ? AND key = 'data_version'", params: [now(), source.market] },
      ]);
    }
    return report;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    report.status = 'failed';
    report.errors.push(msg);
    report.message = msg;
    if (write && runId !== null) {
      await db.batch([
        { sql: "UPDATE import_runs SET status = 'failed', finished_at = ?, errors = 1, message = ? WHERE id = ?", params: [now(), msg.slice(0, 500), runId] },
        { sql: 'UPDATE import_sources SET lock_owner = NULL, lock_until = NULL, last_error = ?, next_run_at = ? WHERE id = ?', params: [msg.slice(0, 500), now() + 1800, source.id] },
      ]);
    }
    return report;
  } finally {
    if (opts.dryRun) await db.run('UPDATE import_sources SET lock_owner = NULL, lock_until = NULL WHERE id = ? AND lock_owner = ?', [source.id, opts.owner]);
  }
}
