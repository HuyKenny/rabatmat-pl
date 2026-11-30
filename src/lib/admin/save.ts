/**
 * Generic admin save (runtime-agnostic, unit-tested): validates every field server-side, enforces business rules,
 * locks editor-changed importable fields, writes an audit diff, creates slug redirects and bumps data_version.
 */
import type { Db, Param } from '../db/types';
import type { Entity, Field } from './entities';
import { sanitizeHtml } from '../core/sanitize';
import { isSafeOutboundUrl } from '../core/affiliate';
import { normalize } from '../core/text';
import { parseAmountMinor } from '../core/money';
import { zonedToUnix } from '../core/dates';

export type Form = Record<string, string | string[] | undefined>;
export type SaveResult = { ok: true; id: number } | { ok: false; errors: Record<string, string> };

const NOT_NULL_INT = new Set(['priority', 'sort', 'page_count', 'featured', 'exclusive', 'hidden', 'disabled', 'noindex']);

function str(v: Form[string]): string {
  return (Array.isArray(v) ? v[0] ?? '' : v ?? '').toString();
}

export function parseDatetimeLocal(v: string): number | null | 'invalid' {
  if (!v.trim()) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(v.trim());
  if (!m) return 'invalid';
  return zonedToUnix(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0), 'Europe/Bratislava');
}

async function parseField(db: Db, f: Field, raw: string, form: Form, market: string): Promise<{ value: Param } | { error: string }> {
  const v = raw.trim();
  const empty = v === '';
  if (f.required && empty && f.type !== 'bool') return { error: 'Povinné pole.' };
  switch (f.type) {
    case 'text':
    case 'textarea':
      if (f.max && v.length > f.max) return { error: `Najviac ${f.max} znakov.` };
      return { value: empty ? null : v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '') };
    case 'html':
      if (v.length > 200_000) return { error: 'Text je príliš dlhý.' };
      return { value: empty ? (f.required ? '' : null) : sanitizeHtml(v) };
    case 'int':
      if (empty) return { value: NOT_NULL_INT.has(f.name) ? 0 : null };
      if (!/^-?\d{1,9}$/.test(v)) return { error: 'Celé číslo.' };
      return { value: Number(v) };
    case 'money': {
      if (empty) return { value: null };
      if (v === '0') return { value: 0 };
      const m = parseAmountMinor(v.replace(/(?:zł|€)/g, ''));
      return m === null ? { error: 'Suma v eurách, napr. 49,90.' } : { value: m };
    }
    case 'percent': {
      if (empty) return { value: null };
      const kind = str(form.discount_kind);
      if (kind === 'percent') {
        const n = Number(v.replace(',', '.'));
        return Number.isFinite(n) && n > 0 && n <= 100 ? { value: Math.round(n * 100) } : { error: 'Percentá 0–100.' };
      }
      if (kind === 'amount') {
        const m = parseAmountMinor(v);
        return m === null ? { error: 'Suma v eurách.' } : { value: m };
      }
      return { error: 'Najprv vyberte druh zľavy (percentá alebo suma).' };
    }
    case 'datetime': {
      const t = parseDatetimeLocal(v);
      return t === 'invalid' ? { error: 'Dátum a čas.' } : { value: t };
    }
    case 'date':
      if (empty) return { value: null };
      return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? { value: v } : { error: 'Dátum RRRR-MM-DD.' };
    case 'select':
      if (empty && !f.required) return { value: null };
      return f.options?.some(([k]) => k === v) ? { value: f.name === 'status' && /^\d+$/.test(v) ? Number(v) : v } : { error: 'Neplatná voľba.' };
    case 'bool':
      return { value: v === '1' || v === 'on' ? 1 : 0 };
    case 'json':
      if (empty) return { value: null };
      try {
        const parsed = JSON.parse(v);
        if (f.name === 'faq_json' && (!Array.isArray(parsed) || parsed.some((x) => typeof x?.q !== 'string' || typeof x?.a !== 'string'))) return { error: 'Očakávam [{"q":"…","a":"…"}].' };
        return { value: JSON.stringify(parsed) };
      } catch {
        return { error: 'Neplatný JSON.' };
      }
    case 'url':
      if (empty) return { value: null };
      return isSafeOutboundUrl(v) ? { value: v } : { error: 'Neplatná alebo nebezpečná URL (len http/https).' };
    case 'slug':
      return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v) && v.length <= 90 ? { value: v } : { error: 'Malé písmená, číslice a pomlčky.' };
    case 'ref': {
      if (empty) return f.ref?.nullable || !f.required ? { value: null } : { error: 'Povinné pole.' };
      if (!/^\d+$/.test(v)) return { error: 'Neplatné ID.' };
      const hasMarket = ['stores', 'categories', 'campaigns', 'articles', 'article_categories', 'flyer_chains', 'flyers', 'media'].includes(f.ref!.table);
      const row = await db.first<{ id: number }>(`SELECT id FROM ${f.ref!.table} WHERE id = ?${hasMarket ? ' AND market = ?' : ''}`, hasMarket ? [Number(v), market] : [Number(v)]);
      return row ? { value: row.id } : { error: 'Neexistuje.' };
    }
  }
}

export async function saveEntity(db: Db, ent: Entity, id: number | null, form: Form, ctx: { actor: string; market: string; now: number }): Promise<SaveResult> {
  const idCol = ent.table === 'redirects' ? 'rowid' : 'id';
  const current = id ? await db.first<Record<string, unknown>>(`SELECT ${idCol === 'rowid' ? 'rowid AS id, *' : '*'} FROM ${ent.table} WHERE ${idCol} = ? AND market = ?`, [id, ctx.market]) : null;
  if (id && !current) return { ok: false, errors: { _: 'Záznam neexistuje.' } };
  const values: Record<string, Param> = {};
  const errors: Record<string, string> = {};
  for (const f of ent.fields) {
    if (f.readonly) continue;
    const r = await parseField(db, f, str(form[f.name]), form, ctx.market);
    if ('error' in r) errors[f.name] = r.error;
    else values[f.name] = r.value;
  }
  // datetime-local has minute precision: an untouched field must not count as a change (and must not lock).
  for (const f of ent.fields) {
    if (f.type !== 'datetime' || !current) continue;
    const cur = current[f.name];
    const nv = values[f.name];
    if (typeof cur === 'number' && typeof nv === 'number' && Math.floor(cur / 60) === Math.floor(nv / 60)) values[f.name] = cur;
  }
  // slug uniqueness
  const slugField = ent.fields.find((f) => f.type === 'slug');
  if (slugField && values[slugField.name] && !errors[slugField.name] && ent.table !== 'product_deals') {
    const clash = await db.first<{ id: number }>(`SELECT id FROM ${ent.table} WHERE market = ? AND ${slugField.name} = ? AND id != ?`, [ctx.market, values[slugField.name]!, id ?? 0]);
    if (clash) errors[slugField.name] = 'Tento slug už existuje.';
  }
  // business rules
  if (ent.table === 'offers') {
    if (values.publish_status === 'published') {
      if (!values.store_id) errors.store_id = 'Publikovaná ponuka musí mať obchod.';
      if (values.market_status !== 'confirmed') errors.market_status = 'Publikovať možno len ponuku potvrdenú pre Slovensko.';
      if (values.link_status === 'affiliate' && !values.affiliate_url) errors.affiliate_url = 'Chýba affiliate URL.';
      if (values.link_status === 'non_affiliate_intentional' && !values.target_url) errors.target_url = 'Chýba cieľová URL.';
      if (values.link_status === 'missing' || values.link_status === 'unknown') errors.link_status = 'Publikovaná ponuka potrebuje funkčný odkaz.';
      if (values.store_id) {
        const st = await db.first<{ kind: string; casino_license: string | null }>('SELECT kind, casino_license FROM stores WHERE id = ?', [values.store_id]);
        if (st?.kind === 'casino' && !st.casino_license) errors.store_id = 'Kasíno bez slovenskej licencie nemožno publikovať.';
      }
    }
    if (values.type === 'code' && !values.code) errors.code = 'Typ „kód“ potrebuje kód.';
    if (values.discount_kind === 'amount' && values.currency !== 'PLN') errors.currency = 'Suma zľavy musí byť v PLN.';
    if (typeof values.starts_at === 'number' && typeof values.ends_at === 'number' && values.ends_at <= values.starts_at) errors.ends_at = 'Koniec musí byť po začiatku.';
  }
  if (ent.table === 'stores' && values.status === 'published' && values.kind === 'casino' && !values.casino_license) errors.casino_license = 'Kasíno bez SK licencie nemožno publikovať.';
  if (ent.table === 'flyers' && typeof values.valid_from === 'string' && typeof values.valid_to === 'string' && values.valid_to < values.valid_from) errors.valid_to = 'Koniec pred začiatkom.';
  if (ent.table === 'redirects') {
    for (const k of ['from_path', 'to_path'] as const) if (values[k] && !/^\/[a-z0-9/_.%-]*$/i.test(String(values[k])) ) errors[k] = 'Relatívna cesta začínajúca „/“.';
  }
  if (Object.keys(errors).length) return { ok: false, errors };

  // diff + locks
  const changed = Object.keys(values).filter((k) => !current || String(current[k] ?? '') !== String(values[k] ?? ''));
  let lockedJson: string | null = null;
  if (ent.lockable && 'locked_fields' in (current ?? { locked_fields: '[]' })) {
    const set = new Set<string>(current ? (JSON.parse(String(current.locked_fields ?? '[]')) as string[]) : []);
    for (const k of changed) if (ent.lockable.includes(k)) set.add(k);
    const unlock = form.unlock;
    for (const k of Array.isArray(unlock) ? unlock : unlock ? [unlock] : []) set.delete(k);
    lockedJson = JSON.stringify([...set].sort());
  }
  const extra: Record<string, Param> = { updated_at: ctx.now };
  if (ent.table === 'redirects' || ent.table === 'hreflang_pairs' || ent.table === 'article_categories') delete extra.updated_at;
  if (lockedJson !== null) extra.locked_fields = lockedJson;
  if (ent.table === 'offers') {
    extra.search_norm = normalize(`${values.title ?? ''} ${values.code ?? ''}`);
    if (changed.includes('verify_status') && values.verify_status !== 'unverified') {
      extra.verified_at = ctx.now;
      extra.verified_by = ctx.actor;
    }
    if (values.publish_status === 'published' && (!current || current.published_at == null)) extra.published_at = ctx.now;
  }
  if (ent.table === 'stores') {
    extra.search_norm = normalize(String(values.name ?? ''));
    if (values.status === 'published' && (!current || current.published_at == null)) extra.published_at = ctx.now;
  }
  if (ent.table === 'articles' && values.status === 'published' && !values.published_at) values.published_at = ctx.now;
  if (ent.table === 'hreflang_pairs' && values.status && String(values.status).startsWith('verified') && changed.includes('status')) extra.verified_at = ctx.now;

  const stmts: Array<{ sql: string; params: Param[] }> = [];
  let newId = id;
  if (!current) {
    const defaults = { ...(ent.defaults ?? {}) };
    const row: Record<string, Param> = { market: ctx.market, ...defaults, ...values, ...extra };
    if (ent.table !== 'redirects' && ent.table !== 'hreflang_pairs' && ent.table !== 'article_categories') row.created_at = ctx.now;
    if (ent.table === 'redirects') row.created_at = ctx.now;
    if (ent.table === 'offers') {
      row.source = 'manual';
      row.dedup_key = `manual:${crypto.randomUUID()}`;
    }
    const cols = Object.keys(row);
    const r = await db.run(`INSERT INTO ${ent.table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, cols.map((c) => row[c]!));
    newId = r.lastRowId;
  } else {
    const all = { ...Object.fromEntries(changed.map((k) => [k, values[k]!])), ...extra };
    const cols = Object.keys(all);
    if (cols.length) stmts.push({ sql: `UPDATE ${ent.table} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE ${idCol} = ?`, params: [...cols.map((c) => all[c]!), id!] });
    // slug changed → permanent redirect from the old public URL
    if (slugField && ent.slugPath && changed.includes(slugField.name) && current[slugField.name]) {
      const from = ent.slugPath(String(current[slugField.name]));
      const to = ent.slugPath(String(values[slugField.name]));
      stmts.push({ sql: 'INSERT INTO redirects (market, from_path, to_path, status, created_at) VALUES (?, ?, ?, 301, ?) ON CONFLICT (market, from_path) DO UPDATE SET to_path = excluded.to_path', params: [ctx.market, from, to, ctx.now] });
      stmts.push({ sql: 'UPDATE redirects SET to_path = ? WHERE market = ? AND to_path = ?', params: [to, ctx.market, from] });
    }
  }
  // store categories (multi-select)
  if (ent.table === 'stores' && form.categories !== undefined && newId) {
    const ids = (Array.isArray(form.categories) ? form.categories : [form.categories]).filter((x): x is string => !!x && /^\d+$/.test(x)).map(Number);
    stmts.push({ sql: 'DELETE FROM store_categories WHERE store_id = ?', params: [newId] });
    for (const c of ids) stmts.push({ sql: 'INSERT OR IGNORE INTO store_categories (store_id, category_id) SELECT ?, id FROM categories WHERE id = ? AND market = ?', params: [newId, c, ctx.market] });
  }
  const diff = Object.fromEntries(changed.map((k) => [k, [current ? current[k] ?? null : null, values[k] ?? null]]));
  stmts.push({ sql: 'INSERT INTO audit_log (at, actor, action, entity, entity_id, market, diff_json) VALUES (?, ?, ?, ?, ?, ?, ?)', params: [ctx.now, ctx.actor, current ? 'update' : 'create', ent.table, String(newId), ctx.market, JSON.stringify(diff).slice(0, 20000)] });
  stmts.push({ sql: "UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = ? AND key = 'data_version'", params: [ctx.now, ctx.market] });
  await db.batch(stmts);
  return { ok: true, id: newId! };
}

export async function deleteEntity(db: Db, ent: Entity, id: number, ctx: { actor: string; market: string; now: number }): Promise<boolean> {
  const idCol = ent.table === 'redirects' ? 'rowid' : 'id';
  const r = await db.run(`DELETE FROM ${ent.table} WHERE ${idCol} = ? AND market = ?`, [id, ctx.market]);
  if (!r.changes) return false;
  await db.batch([
    { sql: 'INSERT INTO audit_log (at, actor, action, entity, entity_id, market, diff_json) VALUES (?, ?, ?, ?, ?, ?, ?)', params: [ctx.now, ctx.actor, 'delete', ent.table, String(id), ctx.market, '{}'] },
    { sql: "UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = ? AND key = 'data_version'", params: [ctx.now, ctx.market] },
  ]);
  return true;
}

/**
 * Quick decision from the review queue. Publishing checks the same rules as the full form, plus the campaign
 * coupon restriction; it also publishes the offer's store if the store is still waiting for review.
 */
export async function decideOffer(db: Db, id: number, action: 'publish' | 'hide', confirmSk: boolean, ctx: { actor: string; market: string; now: number }): Promise<{ ok: true } | { ok: false; error: string }> {
  const o = await db.first<{ id: number; store_id: number | null; market_status: string; link_status: string; affiliate_url: string | null; target_url: string | null; ends_at: number | null; locked_fields: string; publish_status: string; coupon_allowed: string | null; store_status: string | null; store_kind: string | null; casino_license: string | null; store_locked: string | null }>(
    `SELECT o.id, o.store_id, o.market_status, o.link_status, o.affiliate_url, o.target_url, o.ends_at, o.locked_fields, o.publish_status, c.coupon_allowed,
            s.status AS store_status, s.kind AS store_kind, s.casino_license, s.locked_fields AS store_locked
     FROM offers o LEFT JOIN campaigns c ON c.id = o.campaign_id LEFT JOIN stores s ON s.id = o.store_id WHERE o.id = ? AND o.market = ?`,
    [id, ctx.market],
  );
  if (!o) return { ok: false, error: 'Ponuka neexistuje.' };
  const locked = new Set<string>(JSON.parse(o.locked_fields || '[]') as string[]);
  locked.add('publish_status');
  const stmts: Array<{ sql: string; params: Param[] }> = [];
  const diff: Record<string, [unknown, unknown]> = { publish_status: [o.publish_status, action === 'publish' ? 'published' : 'hidden'] };
  if (action === 'publish') {
    const market = confirmSk ? 'confirmed' : o.market_status;
    if (market !== 'confirmed') return { ok: false, error: 'Najprv potvrďte, že ponuka platí pre Slovensko.' };
    if (!o.store_id) return { ok: false, error: 'Ponuka nemá obchod.' };
    if (o.coupon_allowed === 'no') return { ok: false, error: 'Kampaň zakazuje kupónové weby.' };
    const linkOk = (o.link_status === 'affiliate' && o.affiliate_url) || (o.link_status === 'non_affiliate_intentional' && o.target_url);
    if (!linkOk) return { ok: false, error: 'Chýba funkčný odkaz do obchodu.' };
    if (o.ends_at !== null && o.ends_at <= ctx.now) return { ok: false, error: 'Ponuka už skončila.' };
    if (o.store_kind === 'casino' && !o.casino_license) return { ok: false, error: 'Kasíno bez SK licencie.' };
    if (confirmSk && o.market_status !== 'confirmed') {
      locked.add('market_status');
      diff.market_status = [o.market_status, 'confirmed'];
    }
    stmts.push({ sql: "UPDATE offers SET publish_status = 'published', market_status = ?, published_at = COALESCE(published_at, ?), locked_fields = ?, updated_at = ? WHERE id = ?", params: [market, ctx.now, JSON.stringify([...locked].sort()), ctx.now, id] });
    if (o.store_status === 'review' || o.store_status === 'draft') {
      stmts.push({ sql: "UPDATE stores SET status = 'published', published_at = COALESCE(published_at, ?), updated_at = ? WHERE id = ?", params: [ctx.now, ctx.now, o.store_id] });
      diff.store_status = [o.store_status, 'published'];
    }
  } else {
    stmts.push({ sql: "UPDATE offers SET publish_status = 'hidden', locked_fields = ?, updated_at = ? WHERE id = ?", params: [JSON.stringify([...locked].sort()), ctx.now, id] });
  }
  stmts.push({ sql: 'INSERT INTO audit_log (at, actor, action, entity, entity_id, market, diff_json) VALUES (?, ?, ?, ?, ?, ?, ?)', params: [ctx.now, ctx.actor, `review.${action}`, 'offers', String(id), ctx.market, JSON.stringify(diff)] });
  stmts.push({ sql: "UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = ? AND key = 'data_version'", params: [ctx.now, ctx.market] });
  await db.batch(stmts);
  return { ok: true };
}
