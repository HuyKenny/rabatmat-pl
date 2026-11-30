/**
 * Media from R2 (logos, flyer pages, article images). Keys are content-addressed (sha256 prefix), so responses
 * are immutable; the edge cache keeps them so R2 is read once per colo.
 */
import type { APIRoute } from 'astro';
import { site } from '../../lib/server/site';

export const prerender = false;

const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', gif: 'image/gif' };

export const GET: APIRoute = async ({ params, request, locals }) => {
  const key = params.key ?? '';
  if (!/^[a-z0-9][a-z0-9/_.-]{0,200}$/i.test(key) || key.includes('..')) return new Response('Not found', { status: 404 });
  const ext = key.split('.').pop()!.toLowerCase();
  const type = TYPES[ext];
  if (!type) return new Response('Not found', { status: 404 });
  const cache = typeof caches !== 'undefined' ? (caches as unknown as { default: Cache }).default : null;
  const cacheKey = new URL(request.url).origin + '/media/' + key;
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }
  const s = site();
  const obj = await s.env.MEDIA?.get(key);
  if (!obj) return new Response('Not found', { status: 404, headers: { 'cache-control': 'public, max-age=60' } });
  const headers = new Headers({
    'content-type': type,
    'cache-control': 'public, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff',
    // SVG logos can carry script: never let them run in our origin.
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    etag: obj.httpEtag,
  });
  const res = new Response(obj.body, { headers });
  if (cache) locals.cfContext?.waitUntil?.(cache.put(cacheKey, res.clone()));
  return res;
};
