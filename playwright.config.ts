import { defineConfig, devices } from '@playwright/test';

// Run `pnpm test:e2e:setup` first (build + fresh local D1/R2 with fixture data in tmp/e2e-state).
// Server 1 (8790): local env with the admin dev bypass. Server 2 (8792): same build/data but ENVIRONMENT=production
// (host allow-list, Access required, bypass ignored) — security checks only, never reachable from outside.
const WR = 'pnpm exec wrangler dev -c dist/server/wrangler.json --local --persist-to tmp/e2e-state';
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: { baseURL: 'http://localhost:8790', trace: 'retain-on-failure', screenshot: 'only-on-failure', locale: 'sk-SK' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } }, testIgnore: /mobile/ },
    { name: 'mobile', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } }, testMatch: /mobile/ },
  ],
  webServer: [
    { command: `${WR} --port 8790 --var ADMIN_DEV_BYPASS:1`, url: 'http://localhost:8790/robots.txt', reuseExistingServer: false, timeout: 120_000 },
    {
      command: `${WR} --port 8792 --inspector-port 9330 --var ENVIRONMENT:production --var SITE_URL:https://rabatmat.pl --var ALLOWED_HOSTS:rabatmat.pl --var ADMIN_DEV_BYPASS:1 --var ACCESS_TEAM_DOMAIN:example.cloudflareaccess.com --var ACCESS_AUD:test-aud`,
      port: 8792, // every host but rabatmat.pl gets 404 here, so wait for the port instead of a URL
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
