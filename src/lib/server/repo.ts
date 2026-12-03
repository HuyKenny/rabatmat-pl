/**
 * Public read model. Every query is parameterised and filtered to the market and to what is visible:
 * published offer + published store + started + not ended. Expired rows are only read for the
 * "Nedávno skončené" sections (14 days).
 */
import type { Db, Param } from '../db/types';
import { normalize, compact, isBannerTitle } from '../core/text';

export interface OfferView {
  id: number;
  store_id: number;
  store_slug: string;
  store_name: string;
  store_kind: string;
  logo_key: string | null;
  logo_w: number | null;
  logo_h: number | null;
  type: 'code' | 'deal' | 'printable' | 'bonus';
  title: string;
  description: string | null;
  conditions: string | null;
  code_tail: string | null;
  has_code: number;
  discount_kind: string | null;
  discount_value: number | null;
  currency: string | null;
  min_order_minor: number | null;
  starts_at: number | null;
  ends_at: number | null;
  verify_status: string;
  verified_at: number | null;
  exclusive: number;
  featured: number;
  priority: number;
  network_id: string | null;
  campaign_id: number | null;
  published_at: number | null;
  created_at: number;
}

export interface StoreView {
  id: number;
  slug: string;
  name: string;
  kind: string;
  bucket: string | null;
  /** adult shop (published on purpose, but kept off the homepage, footer and popular lists) */
  adult: number;
  domain: string | null;
  homepage_url: string | null;
  logo_key: string | null;
  logo_w: number | null;
  logo_h: number | null;
  intro: string | null;
  description_html: string | null;
  seo_title: string | null;
  seo_description: string | null;
  faq_json: string | null;
  location: string | null;
  casino_license: string | null;
  free_shipping_from_minor: number | null;
  priority: number;
  featured: number;
  preferred_campaign_id: number | null;
  status: string;
  updated_at: number;
  published_at: number | null;
  created_at: number;
  active: number;
}

export interface CategoryView { id: number; slug: string; name: string; description_html: string | null; seo_title: string | null; seo_description: string | null; faq_json: string | null; hidden: number; updated_at: number; active: number }

const OFFER_COLS = `o.id, o.store_id, s.slug AS store_slug, s.name AS store_name, s.kind AS store_kind,
  COALESCE(s.logo_key, b.logo_key) AS logo_key, COALESCE(s.logo_w, b.logo_w) AS logo_w, COALESCE(s.logo_h, b.logo_h) AS logo_h,
  o.type, o.title, o.description, o.conditions,
  CASE WHEN o.code IS NOT NULL AND o.code != '' THEN substr(o.code, -3) END AS code_tail,
  CASE WHEN o.code IS NOT NULL AND o.code != '' THEN 1 ELSE 0 END AS has_code,
  o.discount_kind, o.discount_value, o.currency, o.min_order_minor, o.starts_at, o.ends_at, o.verify_status, o.verified_at,
  o.exclusive, o.featured, o.priority, o.network_id, o.campaign_id, o.published_at, o.created_at`;
const OFFER_FROM = `FROM offers o JOIN stores s ON s.id = o.store_id AND s.status = 'published' LEFT JOIN brands b ON b.id = s.brand_id`;
/** visible now: params [market, now, now] */
const VISIBLE = `o.market = ? AND o.publish_status = 'published' AND (o.starts_at IS NULL OR o.starts_at <= ?) AND (o.ends_at IS NULL OR o.ends_at > ?)`;
/**
 * Editor pins (featured/priority) first. Then the money offers: percentage and EUR-amount discounts on top (they bring the clicks), coupon codes before
 * code-less deals, bigger discount first within the same kind (percent and EUR are different units, so percent goes before EUR). Everything else
 * (free shipping, gifts, other) follows in the old order: codes first, then soonest-ending.
 */
export const OFFER_ORDER = `o.featured DESC, o.priority DESC,
  CASE WHEN (o.discount_kind = 'percent' AND o.discount_value > 0) OR (o.discount_kind = 'amount' AND o.currency = 'PLN' AND o.discount_value > 0) THEN 0 ELSE 1 END,
  CASE WHEN o.code IS NOT NULL AND o.code != '' THEN 0 ELSE 1 END,
  CASE WHEN o.discount_value > 0 AND o.discount_kind = 'percent' THEN 0 WHEN o.discount_value > 0 AND o.discount_kind = 'amount' AND o.currency = 'PLN' THEN 1 ELSE 2 END,
  CASE WHEN o.discount_kind IN ('percent', 'amount') THEN o.discount_value END DESC,
  CASE WHEN o.ends_at IS NULL THEN 1 ELSE 0 END, o.ends_at ASC, o.created_at DESC`;
const ORDER = OFFER_ORDER;

const NETWORK_RANK: Record<string, number> = { ehub: 5, cj: 4, dognet: 4, affiliateport: 3, affial: 2 };

/**
 * The same offer can come from two networks (same store + same code, or same title without code).
 * Keep one: the store's preferred campaign, else the higher priority, else the network rank. Data stays in the DB.
 */
export function dedupeOffers<T extends Pick<OfferView, 'store_id' | 'title' | 'code_tail' | 'has_code' | 'campaign_id' | 'priority' | 'network_id'>>(rows: T[], preferred: Map<number, number | null> = new Map()): T[] {
  const best = new Map<string, T>();
  const order: string[] = [];
  for (const r of rows) {
    const key = `${r.store_id}|${r.has_code ? 'c:' + (r.code_tail ?? '') + ':' : ''}${compact(r.title)}`;
    const cur = best.get(key);
    if (!cur) {
      best.set(key, r);
      order.push(key);
      continue;
    }
    const pref = preferred.get(r.store_id) ?? null;
    const score = (x: T) => (pref && x.campaign_id === pref ? 1000 : 0) + x.priority * 10 + (NETWORK_RANK[x.network_id ?? ''] ?? 0);
    if (score(r) > score(cur)) best.set(key, r);
  }
  return order.map((k) => best.get(k)!);
}

export class Repo {
  constructor(private db: Db, readonly market: string, readonly now: number) {}

  private p(...extra: Param[]): Param[] {
    return [this.market, this.now, this.now, ...extra];
  }

  async setting(key: string): Promise<string | null> {
    const r = await this.db.first<{ value: string }>('SELECT value FROM settings WHERE market = ? AND key = ?', [this.market, key]);
    return r?.value ?? null;
  }

  async settingJson<T>(key: string, fallback: T): Promise<T> {
    try {
      const v = await this.setting(key);
      return v ? (JSON.parse(v) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  /** Counts shown on the homepage — computed from published data only. */
  async counts(): Promise<{ offers: number; stores: number }> {
    const r = await this.db.first<{ offers: number; stores: number }>(`SELECT COUNT(*) AS offers, COUNT(DISTINCT o.store_id) AS stores ${OFFER_FROM} WHERE ${VISIBLE}`, this.p());
    return { offers: r?.offers ?? 0, stores: r?.stores ?? 0 };
  }

  /** Earliest future start/end among published offers: bounds the edge-cache TTL. */
  async nextTransition(): Promise<number | null> {
    const r = await this.db.first<{ t: number | null }>(
      `SELECT MIN(t) AS t FROM (SELECT MIN(ends_at) AS t FROM offers WHERE market = ? AND publish_status = 'published' AND ends_at > ?
        UNION ALL SELECT MIN(starts_at) FROM offers WHERE market = ? AND publish_status = 'published' AND starts_at > ?)`,
      [this.market, this.now, this.market, this.now],
    );
    return r?.t ?? null;
  }

  async offers(where: string, params: Param[], limit: number, offset = 0, order = ORDER): Promise<OfferView[]> {
    return this.db.all<OfferView>(`SELECT ${OFFER_COLS} ${OFFER_FROM} WHERE ${VISIBLE} ${where ? 'AND ' + where : ''} ORDER BY ${order} LIMIT ? OFFSET ?`, [...this.p(...params), limit, offset]);
  }

  async countOffers(where: string, params: Param[]): Promise<number> {
    const r = await this.db.first<{ n: number }>(`SELECT COUNT(*) AS n ${OFFER_FROM} WHERE ${VISIBLE} ${where ? 'AND ' + where : ''}`, this.p(...params));
    return r?.n ?? 0;
  }

  async offerById(id: number): Promise<(OfferView & { code: string | null }) | null> {
    return this.db.first(`SELECT ${OFFER_COLS}, o.code ${OFFER_FROM} WHERE ${VISIBLE} AND o.id = ?`, this.p(id));
  }

  /** Offers of a store: active, upcoming (start in future), recently ended (≤ 14 days). */
  async storeOffers(storeId: number): Promise<{ active: OfferView[]; upcoming: OfferView[]; ended: OfferView[] }> {
    const active = await this.offers('o.store_id = ?', [storeId], 200);
    const upcoming = await this.db.all<OfferView>(`SELECT ${OFFER_COLS} ${OFFER_FROM} WHERE o.market = ? AND o.publish_status = 'published' AND o.starts_at > ? AND (o.ends_at IS NULL OR o.ends_at > ?) AND o.store_id = ? ORDER BY o.starts_at LIMIT 20`, this.p(storeId));
    const ended = await this.recentlyEnded('o.store_id = ?', [storeId]);
    return { active, upcoming, ended };
  }

  async recentlyEnded(where: string, params: Param[], limit = 6): Promise<OfferView[]> {
    const rows = await this.db.all<OfferView>(
      `SELECT ${OFFER_COLS} ${OFFER_FROM} WHERE o.market = ? AND o.publish_status IN ('published', 'removed') AND o.ends_at <= ? AND o.ends_at > ? AND o.title NOT GLOB '*[ľĺŕôäĽĹŔ]*' AND o.title NOT LIKE '%zdarma%' AND o.title NOT LIKE '%zadarmo%' AND o.title NOT LIKE '%sleva%' AND ${where} ORDER BY o.ends_at DESC LIMIT 60`,
      [this.market, this.now, this.now - 14 * 86400, ...params],
    );
    const seen = new Set<string>();
    const out: OfferView[] = [];
    for (const r of rows) {
      const k = normalize(r.title);
      if (seen.has(k) || isBannerTitle(r.title)) continue;
      seen.add(k);
      out.push(r);
      if (out.length >= limit) break;
    }
    return out;
  }

  // ---------- stores ----------
  private storeCols = `s.id, s.slug, s.name, s.kind, s.bucket, s.domain, s.homepage_url,
    COALESCE(s.logo_key, b.logo_key) AS logo_key, COALESCE(s.logo_w, b.logo_w) AS logo_w, COALESCE(s.logo_h, b.logo_h) AS logo_h,
    s.intro, s.description_html, s.seo_title, s.seo_description, s.faq_json, s.location, s.casino_license, s.free_shipping_from_minor,
    s.priority, s.featured, s.preferred_campaign_id, s.status, s.updated_at, s.published_at, s.created_at,
    (s.restricted_reason IS NOT NULL) AS adult`;
  private activeSub = `(SELECT COUNT(*) FROM offers o WHERE o.store_id = s.id AND o.publish_status = 'published' AND (o.starts_at IS NULL OR o.starts_at <= ?) AND (o.ends_at IS NULL OR o.ends_at > ?))`;

  async storeBySlug(slug: string): Promise<StoreView | null> {
    return this.db.first<StoreView>(`SELECT ${this.storeCols}, ${this.activeSub} AS active FROM stores s LEFT JOIN brands b ON b.id = s.brand_id WHERE s.market = ? AND s.slug = ? AND s.status = 'published'`, [this.now, this.now, this.market, slug]);
  }

  /** All published stores with active counts (directory, autocomplete, footer). One query, cached per isolate by the caller. */
  async storeIndex(): Promise<StoreView[]> {
    return this.db.all<StoreView>(`SELECT ${this.storeCols}, ${this.activeSub} AS active FROM stores s LEFT JOIN brands b ON b.id = s.brand_id WHERE s.market = ? AND s.status = 'published' ORDER BY s.name COLLATE NOCASE`, [this.now, this.now, this.market]);
  }

  async storesByIds(ids: number[]): Promise<StoreView[]> {
    if (!ids.length) return [];
    const rows = await this.db.all<StoreView>(`SELECT ${this.storeCols}, ${this.activeSub} AS active FROM stores s LEFT JOIN brands b ON b.id = s.brand_id WHERE s.market = ? AND s.status = 'published' AND s.id IN (${ids.map(() => '?').join(',')})`, [this.now, this.now, this.market, ...ids]);
    const by = new Map(rows.map((r) => [r.id, r]));
    return ids.map((i) => by.get(i)).filter((x): x is StoreView => !!x);
  }

  /** Approved campaign of a store that can produce a tracked link (store-level "Navštíviť obchod").
   *  Also campaigns that forbid coupon sites: the store page carries no coupons for them, and the editor wants the commission on plain visits (16. 10. 2026). */
  async storeCampaignLink(storeId: number, preferredId: number | null) {
    return this.db.first<{ id: number; network_id: string; tracking_url: string | null; deeplink_template: string | null }>(
      `SELECT id, network_id, tracking_url, deeplink_template FROM campaigns
       WHERE store_id = ? AND market = ? AND approval_status = 'approved' AND (tracking_url IS NOT NULL OR deeplink_template IS NOT NULL)
       ORDER BY (coupon_allowed != 'no') DESC, (id = ?) DESC, priority DESC, id LIMIT 1`,
      [storeId, this.market, preferredId ?? 0],
    );
  }

  /** Last real data change of a store page (offer or store edit) — not the import time. */
  async storeUpdatedAt(storeId: number): Promise<number | null> {
    const r = await this.db.first<{ t: number | null }>(`SELECT MAX(t) AS t FROM (SELECT MAX(updated_at) AS t FROM offers WHERE store_id = ? AND publish_status = 'published' UNION ALL SELECT updated_at FROM stores WHERE id = ?)`, [storeId, storeId]);
    return r?.t ?? null;
  }

  async storeCategories(storeId: number): Promise<CategoryView[]> {
    return this.db.all<CategoryView>(`SELECT c.id, c.slug, c.name, c.description_html, c.seo_title, c.seo_description, c.faq_json, c.hidden, c.updated_at, 0 AS active FROM categories c JOIN store_categories sc ON sc.category_id = c.id WHERE sc.store_id = ? AND c.status = 'published' AND c.hidden = 0 ORDER BY c.sort, c.name`, [storeId]);
  }

  async relatedStores(storeId: number, kind: string, limit = 24): Promise<StoreView[]> {
    return this.db.all<StoreView>(
      `SELECT ${this.storeCols}, ${this.activeSub} AS active FROM stores s LEFT JOIN brands b ON b.id = s.brand_id
       WHERE s.market = ? AND s.status = 'published' AND s.id != ? AND (s.kind = 'casino') = (? = 'casino')
         AND s.id IN (SELECT sc2.store_id FROM store_categories sc2 WHERE sc2.category_id IN (SELECT category_id FROM store_categories WHERE store_id = ?))
       ORDER BY active DESC, s.priority DESC, s.name LIMIT ?`,
      [this.now, this.now, this.market, storeId, kind, storeId, limit],
    );
  }

  // ---------- categories ----------
  async categories(): Promise<CategoryView[]> {
    return this.db.all<CategoryView>(
      `SELECT c.id, c.slug, c.name, c.description_html, c.seo_title, c.seo_description, c.faq_json, c.hidden, c.updated_at,
        (SELECT COUNT(*) FROM offers o JOIN store_categories sc ON sc.store_id = o.store_id JOIN stores s ON s.id = o.store_id AND s.status = 'published'
          WHERE sc.category_id = c.id AND ${VISIBLE}) AS active
       FROM categories c WHERE c.market = ? AND c.status = 'published' ORDER BY c.sort, c.name`,
      [this.market, this.now, this.now, this.market],
    );
  }

  async categoryBySlug(slug: string): Promise<CategoryView | null> {
    return this.db.first<CategoryView>(`SELECT id, slug, name, description_html, seo_title, seo_description, faq_json, hidden, updated_at, 0 AS active FROM categories WHERE market = ? AND slug = ? AND status = 'published'`, [this.market, slug]);
  }

  async categoryStores(categoryId: number, limit = 24): Promise<StoreView[]> {
    return this.db.all<StoreView>(
      `SELECT ${this.storeCols}, ${this.activeSub} AS active FROM stores s LEFT JOIN brands b ON b.id = s.brand_id JOIN store_categories sc ON sc.store_id = s.id
       WHERE s.market = ? AND s.status = 'published' AND sc.category_id = ? ORDER BY active DESC, s.priority DESC, s.name LIMIT ?`,
      [this.now, this.now, this.market, categoryId, limit],
    );
  }

  // ---------- content ----------
  async articles(limit: number, offset = 0, categoryId?: number) {
    return this.db.all<{ id: number; slug: string; title: string; excerpt: string | null; cover_key: string | null; cover_w: number | null; cover_h: number | null; published_at: number; updated_at: number; category_slug: string | null; category_name: string | null }>(
      `SELECT a.id, a.slug, a.title, a.excerpt, m.r2_key AS cover_key, m.width AS cover_w, m.height AS cover_h, a.published_at, a.updated_at, c.slug AS category_slug, c.name AS category_name
       FROM articles a LEFT JOIN media m ON m.id = a.cover_media_id LEFT JOIN article_categories c ON c.id = a.category_id
       WHERE a.market = ? AND a.status = 'published' AND a.published_at <= ? ${categoryId ? 'AND a.category_id = ?' : ''}
       ORDER BY a.published_at DESC LIMIT ? OFFSET ?`,
      categoryId ? [this.market, this.now, categoryId, limit, offset] : [this.market, this.now, limit, offset],
    );
  }

  async countArticles(categoryId?: number): Promise<number> {
    const r = await this.db.first<{ n: number }>(`SELECT COUNT(*) n FROM articles WHERE market = ? AND status = 'published' AND published_at <= ? ${categoryId ? 'AND category_id = ?' : ''}`, categoryId ? [this.market, this.now, categoryId] : [this.market, this.now]);
    return r?.n ?? 0;
  }

  async articleBySlug(slug: string) {
    return this.db.first<{ id: number; slug: string; title: string; excerpt: string | null; body_html: string; author: string | null; seo_title: string | null; seo_description: string | null; published_at: number; updated_at: number; cover_key: string | null; cover_w: number | null; cover_h: number | null; cover_alt: string | null; category_id: number | null; category_slug: string | null; category_name: string | null }>(
      `SELECT a.id, a.slug, a.title, a.excerpt, a.body_html, a.author, a.seo_title, a.seo_description, a.published_at, a.updated_at,
        m.r2_key AS cover_key, m.width AS cover_w, m.height AS cover_h, m.alt AS cover_alt, a.category_id, c.slug AS category_slug, c.name AS category_name
       FROM articles a LEFT JOIN media m ON m.id = a.cover_media_id LEFT JOIN article_categories c ON c.id = a.category_id
       WHERE a.market = ? AND a.slug = ? AND a.status = 'published' AND a.published_at <= ?`,
      [this.market, slug, this.now],
    );
  }

  async articleCategories() {
    return this.db.all<{ id: number; slug: string; name: string; n: number }>(
      `SELECT c.id, c.slug, c.name, (SELECT COUNT(*) FROM articles a WHERE a.category_id = c.id AND a.status = 'published' AND a.published_at <= ?) AS n FROM article_categories c WHERE c.market = ? ORDER BY c.name`,
      [this.now, this.market],
    );
  }

  async articleCategoryBySlug(slug: string) {
    return this.db.first<{ id: number; slug: string; name: string }>('SELECT id, slug, name FROM article_categories WHERE market = ? AND slug = ?', [this.market, slug]);
  }

  async pageBySlug(slug: string) {
    return this.db.first<{ id: number; slug: string; title: string; body_html: string; seo_title: string | null; seo_description: string | null; kind: string; noindex: number; updated_at: number }>(
      `SELECT id, slug, title, body_html, seo_title, seo_description, kind, noindex, updated_at FROM pages WHERE market = ? AND slug = ? AND status = 'published'`,
      [this.market, slug],
    );
  }

  async redirect(path: string): Promise<{ to_path: string; status: number } | null> {
    return this.db.first('SELECT to_path, status FROM redirects WHERE market = ? AND from_path = ?', [this.market, path]);
  }

  // ---------- flyers ----------
  async flyerChains() {
    return this.db.all<{ id: number; slug: string; name: string; store_id: number | null; current: number }>(
      `SELECT c.id, c.slug, c.name, c.store_id, (SELECT COUNT(*) FROM flyers f WHERE f.chain_id = c.id AND f.status = 'published' AND f.valid_from <= ? AND f.valid_to >= ?) AS current
       FROM flyer_chains c WHERE c.market = ? AND c.disabled = 0 ORDER BY c.name`,
      [this.today(), this.today(), this.market],
    );
  }

  today(): string {
    return localDayOf(this.now);
  }

  async flyers(where: string, params: Param[], limit = 24) {
    return this.db.all<FlyerView>(
      `SELECT f.id, f.slug, f.title, f.valid_from, f.valid_to, f.page_count, f.updated_at, c.slug AS chain_slug, c.name AS chain_name, (f.source LIKE '%:derived') AS end_derived, (f.source LIKE 'feed:%') AS has_thumbs,
        (SELECT m.r2_key FROM flyer_pages p JOIN media m ON m.id = p.media_id WHERE p.flyer_id = f.id ORDER BY p.page_no LIMIT 1) AS cover_key
       FROM flyers f JOIN flyer_chains c ON c.id = f.chain_id AND c.disabled = 0
       WHERE f.market = ? AND f.status = 'published' ${where ? 'AND ' + where : ''} ORDER BY f.valid_from DESC, f.id DESC LIMIT ?`,
      [this.market, ...params, limit],
    );
  }

  async flyerBySlug(slug: string) {
    return this.db.first<FlyerView & { chain_id: number; chain_store_id: number | null }>(
      `SELECT f.id, f.slug, f.title, f.valid_from, f.valid_to, f.page_count, f.updated_at, f.chain_id, c.slug AS chain_slug, c.name AS chain_name, c.store_id AS chain_store_id, NULL AS cover_key, (f.source LIKE '%:derived') AS end_derived, (f.source LIKE 'feed:%') AS has_thumbs
       FROM flyers f JOIN flyer_chains c ON c.id = f.chain_id AND c.disabled = 0 WHERE f.market = ? AND f.slug = ? AND f.status = 'published'`,
      [this.market, slug],
    );
  }

  async flyerPages(flyerId: number) {
    return this.db.all<{ page_no: number; r2_key: string; width: number | null; height: number | null }>('SELECT p.page_no, m.r2_key, m.width, m.height FROM flyer_pages p JOIN media m ON m.id = p.media_id WHERE p.flyer_id = ? ORDER BY p.page_no', [flyerId]);
  }

  async chainBySlug(slug: string) {
    return this.db.first<{ id: number; slug: string; name: string; website: string | null; store_id: number | null; intro: string | null; seo_title: string | null; seo_description: string | null; updated_at: number }>(
      'SELECT id, slug, name, website, store_id, intro, seo_title, seo_description, updated_at FROM flyer_chains WHERE market = ? AND slug = ? AND disabled = 0',
      [this.market, slug],
    );
  }

  async chainForStore(storeId: number) {
    return this.db.first<{ slug: string; name: string; current: number }>(
      `SELECT c.slug, c.name, (SELECT COUNT(*) FROM flyers f WHERE f.chain_id = c.id AND f.status = 'published' AND f.valid_from <= ? AND f.valid_to >= ?) AS current FROM flyer_chains c WHERE c.market = ? AND c.store_id = ? AND c.disabled = 0`,
      [this.today(), this.today(), this.market, storeId],
    );
  }

  // ---------- product deals ----------
  async productHub() {
    return this.db.all<{ product_slug: string; product_name: string; n: number; min_price: number }>(
      `SELECT product_slug, MAX(product_name) AS product_name, COUNT(*) AS n, MIN(price_minor) AS min_price FROM product_deals
       WHERE market = ? AND status = 'published' AND valid_to >= ? GROUP BY product_slug ORDER BY product_name`,
      [this.market, this.today()],
    );
  }

  async productDeals(productSlug: string) {
    return this.db.all<{ id: number; product_name: string; price_minor: number; old_price_minor: number | null; unit: string | null; valid_from: string; valid_to: string; note: string | null; chain_slug: string; chain_name: string; flyer_slug: string | null }>(
      `SELECT d.id, d.product_name, d.price_minor, d.old_price_minor, d.unit, d.valid_from, d.valid_to, d.note, c.slug AS chain_slug, c.name AS chain_name, f.slug AS flyer_slug
       FROM product_deals d JOIN flyer_chains c ON c.id = d.chain_id LEFT JOIN flyers f ON f.id = d.flyer_id AND f.status = 'published'
       WHERE d.market = ? AND d.product_slug = ? AND d.status = 'published' AND d.valid_to >= ? ORDER BY d.price_minor`,
      [this.market, productSlug, this.today()],
    );
  }
}

export interface FlyerView { id: number; slug: string; title: string; valid_from: string; valid_to: string; page_count: number; updated_at: number; chain_slug: string; chain_name: string; cover_key: string | null; /** end of validity is derived (the chain publishes only a start date) — show "od …" only */ end_derived: number; /** imported by the feed pipeline → 480 px previews (t-NN) exist next to the full pages (s-NN) */ has_thumbs: number }

import { localDay as localDayOf } from '../core/dates';
