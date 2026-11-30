/**
 * Per-request site context + small per-isolate caches keyed by data_version (bumped by every admin
 * change and every finished import) and a 5-minute time bucket (offers start/end on their own).
 */
import { D1Db } from '../db/types';
import { Repo, type CategoryView, type StoreView } from './repo';
import { getEnv, market, siteUrl, type AppEnv } from './env';

export interface Site { db: D1Db; repo: Repo; now: number; market: string; env: AppEnv; siteUrl: string }

export function site(): Site {
  const env = getEnv();
  const db = new D1Db(env.DB);
  const now = Math.floor(Date.now() / 1000);
  return { db, repo: new Repo(db, market(env), now), now, market: market(env), env, siteUrl: siteUrl(env) };
}

const memo = new Map<string, { at: number; value: unknown }>();
let versionMemo: { v: string; at: number } | null = null;
/** After an admin write: the next request in this isolate reads the new data_version at once (others within 30 s). */
export function invalidateVersionMemo(): void {
  versionMemo = null;
  memo.clear();
}
export async function dataVersion(s: Site): Promise<string> {
  if (versionMemo && Date.now() - versionMemo.at < 30_000) return versionMemo.v;
  const v = (await s.repo.setting('data_version')) ?? '0';
  versionMemo = { v, at: Date.now() };
  return v;
}

async function cached<T>(s: Site, name: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const key = `${name}|${await dataVersion(s)}|${Math.floor(s.now / 300)}`;
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await fn();
  if (memo.size > 200) memo.clear();
  memo.set(key, { at: Date.now(), value });
  return value;
}

export function storeIndex(s: Site): Promise<StoreView[]> {
  return cached(s, 'storeIndex', 300_000, () => s.repo.storeIndex());
}

export function categoriesCached(s: Site): Promise<CategoryView[]> {
  return cached(s, 'categories', 300_000, () => s.repo.categories());
}

/** Popular = editor's featured/priority first, then stores with most active offers. Logo required (CZ rule). */
export async function popularStores(s: Site, limit: number, requireLogo = true): Promise<StoreView[]> {
  const all = await storeIndex(s);
  return all
    .filter((x) => x.active > 0 && x.kind !== 'casino' && !x.adult && (!requireLogo || x.logo_key))
    .sort((a, b) => b.featured - a.featured || b.priority - a.priority || b.active - a.active || a.name.localeCompare(b.name, 'pl'))
    .slice(0, limit);
}

export async function footerData(s: Site): Promise<{ stores: StoreView[]; categories: CategoryView[]; chains: Array<{ slug: string; name: string }> }> {
  const [stores, cats, chains] = await Promise.all([popularStores(s, 8, false), categoriesCached(s), s.repo.flyerChains().catch(() => [])]);
  // chains with a running flyer first (these are the high-demand queries: "lidl gazetka", "biedronka gazetka", "kaufland gazetka")
  const flyerChains = chains.filter((c) => c.current > 0).slice(0, 8).map((c) => ({ slug: c.slug, name: c.name }));
  return { stores, categories: cats.filter((c) => !c.hidden && c.active > 0).sort((a, b) => b.active - a.active).slice(0, 8), chains: flyerChains };
}

/** key of the 480 px preview of a flyer page (feed pipeline: s-NN.webp → t-NN.webp) */
export function thumbKey(key: string): string {
  return key.replace('/s-', '/t-');
}

export function logoUrl(key: string | null | undefined): string | null {
  return key ? `/media/${key.split('/').map(encodeURIComponent).join('/')}` : null;
}

/** sqrt(aspect ratio) for the equal-area logo sizing used by the CZ CSS (--k). */
export function logoK(w: number | null | undefined, h: number | null | undefined): string {
  if (!w || !h) return '1.5';
  return Math.min(4, Math.max(0.6, Math.sqrt(w / h))).toFixed(3);
}

export function letterOf(name: string): string {
  const c = name.trim().normalize('NFKD').replace(/[̀-ͯ]/g, '').charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : '#';
}
