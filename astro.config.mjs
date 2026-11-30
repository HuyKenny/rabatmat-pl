// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';

export default defineConfig({
  site: process.env.SITE_URL ?? 'https://rabatmat.pl',
  // Pages render on demand from D1 (data changes without a rebuild); legal/info pages opt into prerender.
  output: 'server',
  adapter: cloudflare({
    // Logos and flyer pages come from R2 / the import as-is: no Cloudflare Images binding.
    imageService: 'passthrough',
  }),
  // No Astro sessions: they would provision a KV namespace we do not need.
  session: false,
  // 'ignore' so /media/x.png works; pages get their canonical trailing slash via a 301 in src/middleware.ts.
  trailingSlash: 'ignore',
  build: { format: 'directory', inlineStylesheets: 'never' },
  // Same-origin checks for POST are done in our own middleware (CSRF token + Origin), see src/lib/server/csrf.ts.
  security: { checkOrigin: false },
  vite: {
    build: { assetsInlineLimit: 0 },
    // Part of every edge-cache key: a deploy never serves HTML rendered by the previous build.
    define: { __BUILD_ID__: JSON.stringify(process.env.BUILD_ID ?? String(Date.now())) },
  },
});
