/**
 * The only script of the otherwise assets-only Worker `rabatmat-pl` (wrangler.static.jsonc). Cloudflare invokes it ONLY
 * for the paths in `assets.run_worker_first` — old URLs of brands that asked to be removed (src/lib/core/blocked-brands.ts) —
 * so every other request stays a free static-asset request. Those URLs answer 410 Gone, so search engines drop them.
 * Adding a brand: add its key to blocked-brands.ts, its paths here AND to run_worker_first, hide the store in D1.
 */
const GONE = ['/sklep/mixit/', '/go/s/mixit/'];

const BODY = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Strona usunięta – Rabatmat</title></head>
<body><h1>Strona została usunięta</h1><p>Tej strony już nie ma. <a href="/">Przejdź na stronę główną Rabatmat</a>.</p></body></html>`;

export function isGone(pathname: string): boolean {
  const p = pathname.toLowerCase();
  return GONE.some((g) => p === g.slice(0, -1) || p.startsWith(g));
}

export default {
  async fetch(request: Request, env: { ASSETS: { fetch: (r: Request) => Promise<Response> } }): Promise<Response> {
    if (isGone(new URL(request.url).pathname)) {
      return new Response(BODY, {
        status: 410,
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=3600', 'x-robots-tag': 'noindex' },
      });
    }
    return env.ASSETS.fetch(request);
  },
};
