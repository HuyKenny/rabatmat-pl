/**
 * Declarative admin entities: one definition drives the list, the edit form, server-side validation,
 * field locking (feed vs. editor), audit diff, slug redirects and cache invalidation.
 */
import { BUCKETS } from '../core/buckets';

export type FieldType = 'text' | 'textarea' | 'html' | 'int' | 'money' | 'percent' | 'datetime' | 'date' | 'select' | 'bool' | 'json' | 'url' | 'slug' | 'ref';

export interface Field {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: Array<[string, string]>;
  /** ref: table + label column for <select> */
  ref?: { table: string; label: string; where?: string; nullable?: boolean };
  help?: string;
  max?: number;
  readonly?: boolean;
  /** shown only when editing an existing row */
  editOnly?: boolean;
}

export interface Entity {
  key: string;
  table: string;
  title: string;
  singular: string;
  fields: Field[];
  list: Array<{ col: string; label: string }>;
  listSql: string;
  order: string;
  search?: string[];
  filters?: Array<{ name: string; label: string; col: string; options: Array<[string, string]> }>;
  /** columns the import may write — editor changes to these get locked */
  lockable?: string[];
  slugPath?: (slug: string) => string;
  publicPath?: (row: Record<string, unknown>) => string | null;
  defaults?: Record<string, string | number | null>;
  allowCreate?: boolean;
}

const PUBLISH: Array<[string, string]> = [['draft', 'Koncept'], ['review', 'Na kontrolu'], ['published', 'Publikované'], ['hidden', 'Skryté']];

export const ENTITIES: Record<string, Entity> = {
  ponuky: {
    key: 'ponuky',
    table: 'offers',
    title: 'Kupóny a akcie',
    singular: 'ponuka',
    allowCreate: true,
    listSql: `SELECT o.id, o.title, o.code, o.publish_status, o.market_status, o.verify_status, o.network_id, s.name AS store, o.ends_at, o.votes_down, o.locked_fields
              FROM offers o LEFT JOIN stores s ON s.id = o.store_id WHERE o.market = ?`,
    order: 'o.updated_at DESC',
    search: ['o.title', 'o.code', 's.name'],
    filters: [
      { name: 'stav', label: 'Publikácia', col: 'o.publish_status', options: [...PUBLISH, ['removed', 'Vypadlo z feedu']] },
      { name: 'trh', label: 'SK trh', col: 'o.market_status', options: [['confirmed', 'Potvrdené'], ['unclear', 'Nejasné'], ['rejected', 'Zamietnuté']] },
      { name: 'siet', label: 'Sieť', col: 'o.network_id', options: [['ehub', 'eHUB'], ['cj', 'CJ'], ['affiliateport', 'AffiliatePort'], ['affial', 'Affial'], ['dognet', 'Dognet']] },
      { name: 'zdroj', label: 'Zdroj', col: 'o.source', options: [['feed', 'Feed'], ['manual', 'Ručne']] },
    ],
    list: [
      { col: 'id', label: 'ID' }, { col: 'store', label: 'Obchod' }, { col: 'title', label: 'Názov' }, { col: 'code', label: 'Kód' },
      { col: 'publish_status', label: 'Stav' }, { col: 'market_status', label: 'SK' }, { col: 'verify_status', label: 'Overenie' }, { col: 'network_id', label: 'Sieť' }, { col: 'ends_at', label: 'Koniec' }, { col: 'votes_down', label: '👎' },
    ],
    lockable: ['store_id', 'type', 'title', 'description', 'conditions', 'code', 'discount_kind', 'discount_value', 'currency', 'min_order_minor', 'starts_at', 'ends_at', 'target_url', 'affiliate_url', 'link_status', 'exclusive', 'market_status', 'publish_status'],
    publicPath: (r) => (r.store_slug ? `/sklep/${r.store_slug}/#kupon-${r.id}` : null),
    defaults: { source: 'manual', type: 'code', publish_status: 'draft', market_status: 'confirmed', link_status: 'missing', currency: 'PLN' },
    fields: [
      { name: 'store_id', label: 'Obchod', type: 'ref', ref: { table: 'stores', label: 'name', nullable: true }, required: true },
      { name: 'title', label: 'Názov ponuky (slovensky)', type: 'text', required: true, max: 200 },
      { name: 'description', label: 'Popis', type: 'textarea', max: 2000 },
      { name: 'conditions', label: 'Podmienky použitia', type: 'textarea', max: 2000 },
      { name: 'type', label: 'Typ', type: 'select', options: [['code', 'Zľavový kód'], ['deal', 'Akcia bez kódu'], ['printable', 'Kupón do predajne'], ['bonus', 'Bonus (kasíno)']], required: true },
      { name: 'code', label: 'Kód', type: 'text', max: 80 },
      { name: 'discount_kind', label: 'Druh zľavy', type: 'select', options: [['', '—'], ['percent', 'Percentá'], ['amount', 'Suma'], ['free_shipping', 'Doprava zadarmo'], ['gift', 'Darček'], ['other', 'Iné']] },
      { name: 'discount_value', label: 'Výška zľavy (napr. 15 = 15 % alebo 10,50 = 10,50 zł)', type: 'percent', help: 'Pri percentách číslo percent, pri sume suma v zlotých.' },
      { name: 'currency', label: 'Mena sumy', type: 'select', options: [['PLN', 'PLN'], ['', '—']] },
      { name: 'min_order_minor', label: 'Minimálna objednávka (zł)', type: 'money' },
      { name: 'starts_at', label: 'Platí od (čas Bratislava)', type: 'datetime' },
      { name: 'ends_at', label: 'Platí do (čas Bratislava)', type: 'datetime' },
      { name: 'target_url', label: 'Cieľová URL obchodu', type: 'url' },
      { name: 'affiliate_url', label: 'Affiliate URL (od siete)', type: 'url' },
      { name: 'link_status', label: 'Stav odkazu', type: 'select', options: [['affiliate', 'Affiliate'], ['non_affiliate_intentional', 'Zámerne bez affiliate'], ['missing', 'Chýba'], ['unknown', 'Neznámy']] },
      { name: 'market_status', label: 'Platí pre SK', type: 'select', options: [['confirmed', 'Potvrdené'], ['unclear', 'Nejasné'], ['rejected', 'Nie']] },
      { name: 'publish_status', label: 'Publikácia', type: 'select', options: [...PUBLISH, ['removed', 'Vypadlo z feedu']] },
      { name: 'verify_status', label: 'Overenie kódu človekom', type: 'select', options: [['unverified', 'Neoverené'], ['verified', 'Overené (kód funguje)'], ['failed', 'Nefunguje']] },
      { name: 'verify_note', label: 'Poznámka k overeniu', type: 'text', max: 300 },
      { name: 'priority', label: 'Priorita (vyššie = vyššie v zozname)', type: 'int' },
      { name: 'featured', label: 'Zvýraznená', type: 'bool' },
      { name: 'exclusive', label: 'Exkluzívna', type: 'bool' },
      { name: 'market_evidence', label: 'Dôkazy SK trhu (z importu)', type: 'json', readonly: true, editOnly: true },
      { name: 'source', label: 'Zdroj', type: 'text', readonly: true, editOnly: true },
      { name: 'fetched_at', label: 'Naposledy videné v importe (nie overenie!)', type: 'datetime', readonly: true, editOnly: true },
      { name: 'votes_up', label: 'Hlasy „funguje“', type: 'int', readonly: true, editOnly: true },
      { name: 'votes_down', label: 'Hlasy „nefunguje“', type: 'int', readonly: true, editOnly: true },
    ],
  },
  obchody: {
    key: 'obchody',
    table: 'stores',
    title: 'Obchody',
    singular: 'obchod',
    allowCreate: true,
    listSql: `SELECT s.id, s.name, s.slug, s.domain, s.status, s.kind, s.bucket, s.priority, s.featured,
              (SELECT COUNT(*) FROM offers o WHERE o.store_id = s.id AND o.publish_status = 'published') AS offers,
              (SELECT COUNT(*) FROM offers o WHERE o.store_id = s.id AND o.publish_status = 'review') AS review
              FROM stores s WHERE s.market = ?`,
    order: 's.name COLLATE NOCASE',
    search: ['s.name', 's.slug', 's.domain'],
    filters: [{ name: 'stav', label: 'Stav', col: 's.status', options: PUBLISH }, { name: 'druh', label: 'Druh', col: 's.kind', options: [['eshop', 'E-shop'], ['service', 'Služba'], ['finance', 'Financie'], ['travel', 'Cestovanie'], ['software', 'Softvér'], ['casino', 'Kasíno']] }],
    list: [{ col: 'id', label: 'ID' }, { col: 'name', label: 'Názov' }, { col: 'slug', label: 'Slug' }, { col: 'domain', label: 'Doména' }, { col: 'status', label: 'Stav' }, { col: 'offers', label: 'Publ.' }, { col: 'review', label: 'Kontrola' }, { col: 'priority', label: 'Prior.' }],
    lockable: ['status', 'name', 'slug'],
    slugPath: (slug) => `/sklep/${slug}/`,
    publicPath: (r) => `/sklep/${r.slug}/`,
    defaults: { status: 'draft', kind: 'eshop', bucket: 'eshop' },
    fields: [
      { name: 'name', label: 'Názov', type: 'text', required: true, max: 120 },
      { name: 'slug', label: 'Slug (URL)', type: 'slug', required: true, help: 'Zmena slugu vytvorí 301 presmerovanie zo starej adresy.' },
      { name: 'domain', label: 'Doména (napr. notino.sk)', type: 'text', max: 120 },
      { name: 'homepage_url', label: 'Web obchodu (bez affiliate)', type: 'url' },
      { name: 'status', label: 'Publikácia', type: 'select', options: PUBLISH },
      { name: 'kind', label: 'Druh', type: 'select', options: [['eshop', 'E-shop'], ['service', 'Služba'], ['finance', 'Financie'], ['travel', 'Cestovanie'], ['software', 'Softvér'], ['casino', 'Kasíno (18+)']] },
      { name: 'bucket', label: 'Skupina v adresári', type: 'select', options: Object.entries(BUCKETS) },
      { name: 'brand_id', label: 'Značka (logo)', type: 'ref', ref: { table: 'brands', label: 'name', nullable: true } },
      { name: 'intro', label: 'Krátky popis pod nadpisom', type: 'textarea', max: 600 },
      { name: 'description_html', label: 'Text obchodu (HTML, overené fakty pre SK)', type: 'html' },
      { name: 'seo_title', label: 'SEO title', type: 'text', max: 70 },
      { name: 'seo_description', label: 'Meta description', type: 'textarea', max: 170 },
      { name: 'faq_json', label: 'FAQ (JSON [{"q":"…","a":"…"}])', type: 'json' },
      { name: 'location', label: 'Sídlo „lat,lng“ (mapa)', type: 'text', max: 60 },
      { name: 'casino_license', label: 'Licencia SK (povinné pre kasíno)', type: 'text', max: 200 },
      { name: 'free_shipping_from_minor', label: 'Doprava zadarmo od (zł, overené pre PL)', type: 'money' },
      { name: 'preferred_campaign_id', label: 'Preferovaná kampaň', type: 'ref', ref: { table: 'campaigns', label: 'name', nullable: true } },
      { name: 'priority', label: 'Priorita', type: 'int' },
      { name: 'featured', label: 'Obľúbený (homepage)', type: 'bool' },
    ],
  },
  kategorie: {
    key: 'kategorie',
    table: 'categories',
    title: 'Kategórie',
    singular: 'kategória',
    allowCreate: true,
    listSql: `SELECT c.id, c.name, c.slug, c.status, c.hidden, c.sort, (SELECT COUNT(*) FROM store_categories sc WHERE sc.category_id = c.id) AS stores FROM categories c WHERE c.market = ?`,
    order: 'c.sort, c.name',
    search: ['c.name', 'c.slug'],
    list: [{ col: 'id', label: 'ID' }, { col: 'name', label: 'Názov' }, { col: 'slug', label: 'Slug' }, { col: 'status', label: 'Stav' }, { col: 'hidden', label: 'Skrytá' }, { col: 'stores', label: 'Obchody' }],
    slugPath: (slug) => `/kategoria/${slug}/`,
    publicPath: (r) => `/kategoria/${r.slug}/`,
    defaults: { status: 'published', sort: 100, hidden: 0 },
    fields: [
      { name: 'name', label: 'Názov', type: 'text', required: true, max: 100 },
      { name: 'slug', label: 'Slug', type: 'slug', required: true },
      { name: 'status', label: 'Stav', type: 'select', options: [['draft', 'Koncept'], ['published', 'Publikované'], ['hidden', 'Skryté']] },
      { name: 'hidden', label: 'Skryť zo zoznamov', type: 'bool' },
      { name: 'sort', label: 'Poradie', type: 'int' },
      { name: 'description_html', label: 'Text kategórie (HTML)', type: 'html' },
      { name: 'seo_title', label: 'SEO title', type: 'text', max: 70 },
      { name: 'seo_description', label: 'Meta description', type: 'textarea', max: 170 },
      { name: 'faq_json', label: 'FAQ (JSON)', type: 'json' },
    ],
  },
  kampane: {
    key: 'kampane',
    table: 'campaigns',
    title: 'Kampane a schválenia',
    singular: 'kampaň',
    listSql: `SELECT c.id, c.network_id, c.name, c.country, c.approval_status, c.coupon_allowed, s.name AS store, c.priority,
              (SELECT COUNT(*) FROM offers o WHERE o.campaign_id = c.id) AS offers FROM campaigns c LEFT JOIN stores s ON s.id = c.store_id WHERE c.market = ?`,
    order: 'c.network_id, c.name',
    search: ['c.name', 's.name'],
    filters: [
      { name: 'schvalenie', label: 'Schválenie', col: 'c.approval_status', options: [['approved', 'Schválené'], ['pending', 'Čaká'], ['rejected', 'Zamietnuté'], ['not_joined', 'Neprihlásené'], ['unknown', 'Neznáme']] },
      { name: 'siet', label: 'Sieť', col: 'c.network_id', options: [['ehub', 'eHUB'], ['cj', 'CJ'], ['affiliateport', 'AffiliatePort'], ['affial', 'Affial'], ['dognet', 'Dognet']] },
    ],
    list: [{ col: 'id', label: 'ID' }, { col: 'network_id', label: 'Sieť' }, { col: 'name', label: 'Kampaň' }, { col: 'country', label: 'Krajina' }, { col: 'approval_status', label: 'Schválenie' }, { col: 'coupon_allowed', label: 'Kupóny povolené' }, { col: 'store', label: 'Obchod' }, { col: 'offers', label: 'Ponuky' }],
    lockable: ['approval_status', 'coupon_allowed', 'store_id', 'name', 'tracking_url', 'deeplink_template'],
    fields: [
      { name: 'name', label: 'Názov', type: 'text', required: true, max: 200 },
      { name: 'network_id', label: 'Sieť', type: 'text', readonly: true },
      { name: 'external_id', label: 'ID v sieti', type: 'text', readonly: true },
      { name: 'country', label: 'Krajina (sieť)', type: 'text', readonly: true },
      { name: 'approval_status', label: 'Schválenie v sieti', type: 'select', options: [['approved', 'Schválené'], ['pending', 'Čaká'], ['rejected', 'Zamietnuté'], ['not_joined', 'Neprihlásené'], ['unknown', 'Neznáme']], help: 'Ručné „Schválené“ povolí automatickú publikáciu potvrdených SK ponúk tejto kampane.' },
      { name: 'coupon_allowed', label: 'Kupónové weby povolené', type: 'select', options: [['yes', 'Áno'], ['no', 'Nie'], ['unknown', 'Neznáme']] },
      { name: 'restrictions_text', label: 'Obmedzenia (sieť)', type: 'textarea', readonly: true },
      { name: 'store_id', label: 'Obchod', type: 'ref', ref: { table: 'stores', label: 'name', nullable: true } },
      { name: 'tracking_url', label: 'Trackovací odkaz', type: 'url' },
      { name: 'deeplink_template', label: 'Šablóna deeplinku ({url})', type: 'text', max: 500 },
      { name: 'priority', label: 'Priorita', type: 'int' },
    ],
  },
  clanky: {
    key: 'clanky',
    table: 'articles',
    title: 'Články',
    singular: 'článok',
    allowCreate: true,
    listSql: `SELECT a.id, a.title, a.slug, a.status, a.published_at, c.name AS rubrika FROM articles a LEFT JOIN article_categories c ON c.id = a.category_id WHERE a.market = ?`,
    order: 'a.published_at DESC, a.id DESC',
    search: ['a.title', 'a.slug'],
    list: [{ col: 'id', label: 'ID' }, { col: 'title', label: 'Názov' }, { col: 'slug', label: 'Slug' }, { col: 'rubrika', label: 'Rubrika' }, { col: 'status', label: 'Stav' }, { col: 'published_at', label: 'Publikované' }],
    slugPath: (slug) => `/${slug}/`,
    publicPath: (r) => `/${r.slug}/`,
    defaults: { status: 'draft', author: 'Redakcia Kuponmat' },
    fields: [
      { name: 'title', label: 'Názov', type: 'text', required: true, max: 160 },
      { name: 'slug', label: 'Slug', type: 'slug', required: true },
      { name: 'excerpt', label: 'Perex', type: 'textarea', max: 400 },
      { name: 'body_html', label: 'Text (HTML)', type: 'html', required: true },
      { name: 'category_id', label: 'Rubrika', type: 'ref', ref: { table: 'article_categories', label: 'name', nullable: true } },
      { name: 'cover_media_id', label: 'Titulný obrázok (ID média)', type: 'ref', ref: { table: 'media', label: 'r2_key', where: "purpose IN ('article','other')", nullable: true } },
      { name: 'author', label: 'Autor', type: 'text', max: 80 },
      { name: 'seo_title', label: 'SEO title', type: 'text', max: 70 },
      { name: 'seo_description', label: 'Meta description', type: 'textarea', max: 170 },
      { name: 'status', label: 'Stav', type: 'select', options: [['draft', 'Koncept'], ['published', 'Publikované'], ['hidden', 'Skryté']] },
      { name: 'published_at', label: 'Dátum publikácie', type: 'datetime' },
    ],
  },
  rubriky: {
    key: 'rubriky',
    table: 'article_categories',
    title: 'Rubriky magazínu',
    singular: 'rubrika',
    allowCreate: true,
    listSql: 'SELECT r.id, r.name, r.slug FROM article_categories r WHERE r.market = ?',
    order: 'r.name',
    list: [{ col: 'id', label: 'ID' }, { col: 'name', label: 'Názov' }, { col: 'slug', label: 'Slug' }],
    slugPath: (slug) => `/blog/rubrika/${slug}/`,
    fields: [{ name: 'name', label: 'Názov', type: 'text', required: true, max: 80 }, { name: 'slug', label: 'Slug', type: 'slug', required: true }],
  },
  stranky: {
    key: 'stranky',
    table: 'pages',
    title: 'Informačné a právne stránky',
    singular: 'stránka',
    allowCreate: true,
    listSql: 'SELECT p.id, p.title, p.slug, p.kind, p.status, p.updated_at FROM pages p WHERE p.market = ?',
    order: 'p.title',
    list: [{ col: 'id', label: 'ID' }, { col: 'title', label: 'Názov' }, { col: 'slug', label: 'Slug' }, { col: 'kind', label: 'Druh' }, { col: 'status', label: 'Stav' }, { col: 'updated_at', label: 'Upravené' }],
    slugPath: (slug) => `/${slug}/`,
    publicPath: (r) => `/${r.slug}/`,
    defaults: { status: 'draft', kind: 'info' },
    fields: [
      { name: 'title', label: 'Názov', type: 'text', required: true, max: 120 },
      { name: 'slug', label: 'Slug', type: 'slug', required: true },
      { name: 'kind', label: 'Druh', type: 'select', options: [['info', 'Informačná'], ['legal', 'Právna']] },
      { name: 'body_html', label: 'Obsah (HTML)', type: 'html', required: true },
      { name: 'seo_title', label: 'SEO title', type: 'text', max: 70 },
      { name: 'seo_description', label: 'Meta description', type: 'textarea', max: 170 },
      { name: 'noindex', label: 'Neindexovať', type: 'bool' },
      { name: 'status', label: 'Stav', type: 'select', options: [['draft', 'Koncept'], ['published', 'Publikované'], ['hidden', 'Skryté']] },
    ],
  },
  retazce: {
    key: 'retazce',
    table: 'flyer_chains',
    title: 'Reťazce (letáky)',
    singular: 'reťazec',
    allowCreate: true,
    listSql: 'SELECT c.id, c.name, c.slug, c.disabled, (SELECT COUNT(*) FROM flyers f WHERE f.chain_id = c.id) AS flyers FROM flyer_chains c WHERE c.market = ?',
    order: 'c.name',
    list: [{ col: 'id', label: 'ID' }, { col: 'name', label: 'Názov' }, { col: 'slug', label: 'Slug' }, { col: 'disabled', label: 'Vypnutý' }, { col: 'flyers', label: 'Letáky' }],
    slugPath: (slug) => `/gazetki/${slug}/`,
    publicPath: (r) => `/gazetki/${r.slug}/`,
    fields: [
      { name: 'name', label: 'Názov', type: 'text', required: true, max: 80 },
      { name: 'slug', label: 'Slug', type: 'slug', required: true },
      { name: 'website', label: 'Web reťazca', type: 'url' },
      { name: 'store_id', label: 'Prepojený obchod (kupóny)', type: 'ref', ref: { table: 'stores', label: 'name', nullable: true } },
      { name: 'intro', label: 'Úvodný text', type: 'textarea', max: 800 },
      { name: 'seo_title', label: 'SEO title', type: 'text', max: 70 },
      { name: 'seo_description', label: 'Meta description', type: 'textarea', max: 170 },
      { name: 'disabled', label: 'Vypnúť (stránky vrátia 404)', type: 'bool' },
    ],
  },
  letaky: {
    key: 'letaky',
    table: 'flyers',
    title: 'Letáky',
    singular: 'leták',
    allowCreate: true,
    listSql: 'SELECT f.id, f.title, f.slug, c.name AS chain, f.valid_from, f.valid_to, f.page_count, f.status FROM flyers f JOIN flyer_chains c ON c.id = f.chain_id WHERE f.market = ?',
    order: 'f.valid_from DESC',
    search: ['f.title', 'c.name'],
    list: [{ col: 'id', label: 'ID' }, { col: 'title', label: 'Názov' }, { col: 'chain', label: 'Reťazec' }, { col: 'valid_from', label: 'Od' }, { col: 'valid_to', label: 'Do' }, { col: 'page_count', label: 'Strany' }, { col: 'status', label: 'Stav' }],
    slugPath: (slug) => `/gazetka/${slug}/`,
    publicPath: (r) => `/gazetka/${r.slug}/`,
    defaults: { status: 'draft', source: 'manual' },
    fields: [
      { name: 'chain_id', label: 'Reťazec', type: 'ref', ref: { table: 'flyer_chains', label: 'name' }, required: true },
      { name: 'title', label: 'Názov (napr. Leták Lidl 20. – 26. 10.)', type: 'text', required: true, max: 140 },
      { name: 'slug', label: 'Slug', type: 'slug', required: true },
      { name: 'valid_from', label: 'Platí od', type: 'date', required: true },
      { name: 'valid_to', label: 'Platí do (vrátane)', type: 'date', required: true },
      { name: 'status', label: 'Stav', type: 'select', options: [['draft', 'Koncept'], ['published', 'Publikované'], ['hidden', 'Skryté']] },
      { name: 'page_count', label: 'Počet strán', type: 'int', readonly: true, editOnly: true },
    ],
  },
  akcie: {
    key: 'akcie',
    table: 'product_deals',
    title: 'Akcie podľa produktu',
    singular: 'akcia',
    allowCreate: true,
    listSql: 'SELECT d.id, d.product_name, d.product_slug, c.name AS chain, d.price_minor, d.valid_to, d.status FROM product_deals d JOIN flyer_chains c ON c.id = d.chain_id WHERE d.market = ?',
    order: 'd.valid_to DESC',
    search: ['d.product_name'],
    list: [{ col: 'id', label: 'ID' }, { col: 'product_name', label: 'Produkt' }, { col: 'chain', label: 'Reťazec' }, { col: 'price_minor', label: 'Cena (centy)' }, { col: 'valid_to', label: 'Do' }, { col: 'status', label: 'Stav' }],
    publicPath: (r) => `/promocje/${r.product_slug}/`,
    defaults: { status: 'published' },
    fields: [
      { name: 'product_name', label: 'Produkt', type: 'text', required: true, max: 120 },
      { name: 'product_slug', label: 'Slug produktu (spoločný pre rovnaký produkt)', type: 'slug', required: true },
      { name: 'chain_id', label: 'Reťazec', type: 'ref', ref: { table: 'flyer_chains', label: 'name' }, required: true },
      { name: 'flyer_id', label: 'Leták', type: 'ref', ref: { table: 'flyers', label: 'title', nullable: true } },
      { name: 'price_minor', label: 'Akciová cena (zł)', type: 'money', required: true },
      { name: 'old_price_minor', label: 'Pôvodná cena (zł)', type: 'money' },
      { name: 'unit', label: 'Balenie', type: 'text', max: 40 },
      { name: 'valid_from', label: 'Platí od', type: 'date', required: true },
      { name: 'valid_to', label: 'Platí do', type: 'date', required: true },
      { name: 'note', label: 'Poznámka', type: 'text', max: 200 },
      { name: 'status', label: 'Stav', type: 'select', options: [['draft', 'Koncept'], ['published', 'Publikované'], ['hidden', 'Skryté']] },
    ],
  },
  presmerovania: {
    key: 'presmerovania',
    table: 'redirects',
    title: 'Presmerovania',
    singular: 'presmerovanie',
    allowCreate: true,
    listSql: 'SELECT r.rowid AS id, r.from_path, r.to_path, r.status FROM redirects r WHERE r.market = ?',
    order: 'r.from_path',
    search: ['r.from_path', 'r.to_path'],
    list: [{ col: 'from_path', label: 'Z' }, { col: 'to_path', label: 'Na' }, { col: 'status', label: 'Kód' }],
    fields: [
      { name: 'from_path', label: 'Stará cesta (/x/)', type: 'text', required: true, max: 300 },
      { name: 'to_path', label: 'Nová cesta (/y/)', type: 'text', required: true, max: 300 },
      { name: 'status', label: 'HTTP kód', type: 'select', options: [['301', '301 trvalé'], ['302', '302 dočasné'], ['410', '410 zrušené']] },
    ],
  },
  hreflang: {
    key: 'hreflang',
    table: 'hreflang_pairs',
    title: 'Hreflang CZ ↔ SK',
    singular: 'pár',
    allowCreate: true,
    listSql: 'SELECT h.id, h.sk_path, h.cz_url, h.status, h.verified_at FROM hreflang_pairs h WHERE h.market = ?',
    order: 'h.sk_path',
    list: [{ col: 'sk_path', label: 'SK cesta' }, { col: 'cz_url', label: 'CZ URL' }, { col: 'status', label: 'Stav' }, { col: 'verified_at', label: 'Overené' }],
    defaults: { status: 'proposed' },
    fields: [
      { name: 'sk_path', label: 'SK cesta', type: 'text', required: true, max: 300 },
      { name: 'cz_url', label: 'Zodpovedajúca CZ URL', type: 'url', required: true },
      { name: 'status', label: 'Stav', type: 'select', options: [['proposed', 'Návrh'], ['verified_sk_only', 'Overené len SK strona'], ['verified_both', 'Overené obe strany (vypíše sa)'], ['rejected', 'Zamietnuté']], help: '„Obe strany“ len ak kuponmat.cz vracia odkaz späť na SK — inak Google pár ignoruje.' },
      { name: 'note', label: 'Poznámka', type: 'text', max: 300 },
    ],
  },
};

export const NAV: Array<[string, string]> = [
  ['/admin/', 'Prehľad'],
  ['/admin/kontrola/', 'Na kontrolu'],
  ['/admin/e/ponuky/', 'Kupóny'],
  ['/admin/e/sklepy/', 'Obchody'],
  ['/admin/e/kategorie/', 'Kategórie'],
  ['/admin/e/kampane/', 'Kampane'],
  ['/admin/importy/', 'Importy'],
  ['/admin/e/clanky/', 'Články'],
  ['/admin/e/rubriky/', 'Rubriky'],
  ['/admin/media/', 'Médiá'],
  ['/admin/e/retazce/', 'Reťazce'],
  ['/admin/e/gazetki/', 'Letáky'],
  ['/admin/e/promocje/', 'Akcie'],
  ['/admin/e/stranky/', 'Stránky'],
  ['/admin/statistiky/', 'Prekliky'],
  ['/admin/nastavenia/', 'Nastavenia'],
  ['/admin/e/presmerovania/', 'Presmerovania'],
  ['/admin/e/hreflang/', 'Hreflang'],
  ['/admin/audit/', 'Audit'],
];
