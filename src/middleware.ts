/**
 * Runs for every on-demand request (static files are served by Workers Static Assets directly).
 *  1. host allow-list: anything but ALLOWED_HOSTS (workers.dev alias in production, other zones) → 404
 *  2. staging: every request needs a valid Cloudflare Access JWT (REQUIRE_ACCESS_EVERYWHERE)
 *  3. admin + admin API: Access JWT (fail closed), private no-store
 *  4. editorial redirects (old slugs) from D1
 *  5. edge cache (Cache API) for public GET HTML: key = host + path + whitelisted params + data_version + build;
 *     TTL ≤ 300 s and never past the next offer start/end, so an expired coupon cannot stay "active" in cache
 *  6. security + robots headers
 */
import { defineMiddleware } from 'astro:middleware';
import { authenticateAdmin } from './lib/server/access';
import { allowedHosts, getEnv, isLocal } from './lib/server/env';
import { clientIp, error } from './lib/server/http';
import { dataVersion, invalidateVersionMemo, site } from './lib/server/site';
import { securityHeaders } from './lib/security';

const PARAMS: Record<string, string[]> = {
  '/kody-rabatowe/': ['typ', 'strona'],
  '/sklepy/': ['kategoria', 'strona', 'litera'],
  '/szukaj/': ['q'],
};
const NO_CACHE = [/^\/admin\b/, /^\/api\//, /^\/go\//, /^\/media\//];

let transitionMemo: { at: number; t: number | null; v: string } | null = null;

function cacheKey(url: URL, version: string): string | null {
  const allowed = PARAMS[url.pathname] ?? (/^\/(kategoria|sklep|blog)\//.test(url.pathname) ? ['strona'] : []);
  const sp = new URLSearchParams();
  for (const k of allowed) {
    const v = url.searchParams.get(k);
    if (v === null || v === '') continue;
    if (v.length > 80) return null;
    sp.set(k, k === 'q' ? v.trim().toLowerCase() : v);
  }
  // Unknown parameters (utm_…, fbclid) do not split the cache.
  sp.set('__v', version);
  sp.set('__b', __BUILD_ID__);
  return `https://${url.host}${url.pathname}?${sp.toString()}`;
}

function finish(res: Response, url: URL, extra: Record<string, string> = {}): Response {
  const out = new Response(res.body, res);
  const env = getEnv();
  for (const [k, v] of Object.entries(securityHeaders(env.ANALYTICS_ENABLED === '1'))) if (!out.headers.has(k)) out.headers.set(k, v);
  for (const [k, v] of Object.entries(extra)) out.headers.set(k, v);
  if (env.ENVIRONMENT !== 'production' || url.pathname.startsWith('/admin') || url.pathname.startsWith('/api/') || url.pathname.startsWith('/go/')) {
    out.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }
  return out;
}

export const onRequest = defineMiddleware(async (ctx, next) => {
  const url = ctx.url;
  if (ctx.isPrerendered) return next();
  const env = getEnv();

  // 1) host allow-list
  const hosts = allowedHosts(env);
  if (!isLocal(env) && hosts.length && !hosts.includes(url.hostname.toLowerCase())) {
    return finish(new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } }), url);
  }

  // canonical trailing slash for pages (files like /media/x.png, /sitemap.xml and /robots.txt keep theirs)
  if ((ctx.request.method === 'GET' || ctx.request.method === 'HEAD') && !url.pathname.endsWith('/') && !/\.[a-z0-9]{2,5}$/i.test(url.pathname)) {
    return finish(new Response(null, { status: 301, headers: { location: url.pathname + '/' + url.search } }), url);
  }

  const isAdmin = url.pathname.startsWith('/admin') || url.pathname.startsWith('/api/admin');

  // 2) staging: whole host behind Access (defence in depth on top of the Access application)
  if (env.REQUIRE_ACCESS_EVERYWHERE === '1' && !isAdmin) {
    const auth = await authenticateAdmin(ctx.request, env);
    if (!auth.ok) return finish(new Response('Prístup len pre prihlásených.', { status: auth.status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } }), url);
  }

  // 3) admin
  if (isAdmin) {
    const auth = await authenticateAdmin(ctx.request, env);
    if (!auth.ok) {
      return finish(url.pathname.startsWith('/api/') ? error(auth.status, auth.reason) : new Response(`<!doctype html><meta charset="utf-8"><title>Administrácia</title><p>${auth.reason}</p>`, { status: auth.status, headers: { 'content-type': 'text/html; charset=utf-8' } }), url, { 'Cache-Control': 'private, no-store' });
    }
    if (ctx.request.method !== 'GET' && env.RL_ADMIN && !(await env.RL_ADMIN.limit({ key: auth.email })).success) {
      return finish(error(429, 'Príliš veľa požiadaviek.'), url);
    }
    ctx.locals.adminEmail = auth.email;
    const res = await next();
    if (ctx.request.method !== 'GET') invalidateVersionMemo();
    return finish(res, url, { 'Cache-Control': 'private, no-store' });
  }

  const s = site();
  // 4) editorial redirects (slug changes) — exact path match
  if (ctx.request.method === 'GET' && !NO_CACHE.some((r) => r.test(url.pathname))) {
    try {
      const r = await s.repo.redirect(url.pathname);
      if (r) {
        if (r.status === 410) return finish(new Response('Gone', { status: 410 }), url);
        return finish(new Response(null, { status: r.status, headers: { location: r.to_path + url.search } }), url);
      }
    } catch {
      /* DB hiccup must not break pages */
    }
  }

  // 5) edge cache
  const cacheable = ctx.request.method === 'GET' && !NO_CACHE.some((r) => r.test(url.pathname)) && !ctx.request.headers.has('authorization') && env.REQUIRE_ACCESS_EVERYWHERE !== '1';
  const cache = cacheable && typeof caches !== 'undefined' ? (caches as unknown as { default: Cache }).default : null;
  let key: string | null = null;
  let version = '0';
  if (cache) {
    try {
      version = await dataVersion(s);
      key = cacheKey(url, version);
      if (key) {
        const hit = await cache.match(key);
        if (hit) return finish(hit, url, { 'X-Km-Cache': 'HIT' });
      }
    } catch {
      key = null;
    }
  }

  // affiliate exits: a person does not click 40 coupons a minute — protects the networks' click stats from scripted traffic
  if (url.pathname.startsWith('/go/') && env.RL_GO && !(await env.RL_GO.limit({ key: clientIp(ctx.request) })).success) {
    return finish(new Response('Príliš veľa požiadaviek, skúste to o chvíľu.', { status: 429, headers: { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '60', 'cache-control': 'no-store' } }), url);
  }

  if (url.pathname === '/szukaj/' && env.RL_SEARCH && !(await env.RL_SEARCH.limit({ key: clientIp(ctx.request) })).success) {
    return finish(new Response('Príliš veľa vyhľadávaní, skúste to o chvíľu.', { status: 429, headers: { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '30' } }), url);
  }

  const res = await next();
  const cc = res.headers.get('cache-control') ?? '';
  const isHtml = (res.headers.get('content-type') ?? '').includes('text/html');
  if (cache && key && res.status === 200 && isHtml && !res.headers.has('set-cookie') && !/private|no-store/.test(cc)) {
    let ttl = 300;
    try {
      if (!transitionMemo || transitionMemo.v !== version || Date.now() - transitionMemo.at > 30_000) transitionMemo = { at: Date.now(), t: await s.repo.nextTransition(), v: version };
      if (transitionMemo.t) ttl = Math.max(15, Math.min(ttl, transitionMemo.t - Math.floor(Date.now() / 1000)));
    } catch {
      ttl = 60;
    }
    const toStore = new Response(res.clone().body, res);
    toStore.headers.set('Cache-Control', `public, s-maxage=${ttl}`);
    ctx.locals.cfContext?.waitUntil?.(cache.put(key, toStore));
    return finish(res, url, { 'X-Km-Cache': 'MISS', 'Cache-Control': 'public, max-age=0, must-revalidate' });
  }
  if (isHtml && !res.headers.has('cache-control')) return finish(res, url, { 'Cache-Control': 'public, max-age=0, must-revalidate' });
  return finish(res, url);
});
