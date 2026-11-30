/**
 * Safe uploads to R2: only PNG/JPEG/WebP/GIF recognised by magic bytes (the declared type is ignored), ≤ 8 MB,
 * ≤ 6000 px per side, content-addressed key (sha256 prefix) → immutable caching, never executable (no SVG/HTML).
 */
import type { Db } from '../db/types';
import { imageDimensions, MIME, sniffImage } from '../core/image-size';
import { slugify } from '../core/text';

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

export type UploadResult = { ok: true; id: number; key: string; width: number | null; height: number | null } | { ok: false; error: string };

export async function storeUpload(db: Db, bucket: R2Bucket | undefined, file: File, opts: { market: string; purpose: 'logo' | 'article' | 'flyer' | 'other'; alt: string; actor: string; now: number; prefix?: string }): Promise<UploadResult> {
  if (!bucket) return { ok: false, error: 'R2 úložisko nie je pripojené.' };
  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) return { ok: false, error: 'Súbor je prázdny alebo väčší ako 8 MB.' };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind) return { ok: false, error: 'Povolené sú len obrázky PNG, JPEG, WebP a GIF.' };
  const dim = imageDimensions(bytes, kind);
  if (dim && (dim.width > 6000 || dim.height > 6000)) return { ok: false, error: 'Obrázok je väčší ako 6000 px.' };
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const base = slugify(file.name.replace(/\.[a-z0-9]+$/i, ''), 40);
  const key = `${opts.prefix ?? 'uploads'}/${hash.slice(0, 16)}-${base}.${kind}`;
  const existing = await db.first<{ id: number }>('SELECT id FROM media WHERE r2_key = ?', [key]);
  if (existing) return { ok: true, id: existing.id, key, width: dim?.width ?? null, height: dim?.height ?? null };
  await bucket.put(key, bytes, { httpMetadata: { contentType: MIME[kind], cacheControl: 'public, max-age=31536000, immutable' } });
  const r = await db.run('INSERT INTO media (market, r2_key, mime, bytes, width, height, alt, sha256, purpose, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [opts.market, key, MIME[kind], bytes.length, dim?.width ?? null, dim?.height ?? null, opts.alt.slice(0, 200), hash, opts.purpose, opts.actor, opts.now]);
  return { ok: true, id: r.lastRowId, key, width: dim?.width ?? null, height: dim?.height ?? null };
}
