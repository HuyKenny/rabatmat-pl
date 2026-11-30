/**
 * Scenarios 10 + 11 against a server running with ENVIRONMENT=production settings (port 8792):
 * admin needs a verified Access JWT even though ADMIN_DEV_BYPASS=1 is set, and other hostnames are refused.
 */
import { expect, test } from '@playwright/test';
import { raw } from './helpers';

test('admin and admin API refuse unauthenticated requests on the real host', async () => {
  for (const path of ['/admin/', '/api/admin/export/', '/admin/e/ponuky/']) {
    const r = await raw(8792, path, { host: 'rabatmat.pl' });
    expect(r.status, path).toBe(401);
    expect(String(r.headers['cache-control'])).toMatch(/no-store/);
  }
  // an e-mail header without a signed token is not accepted
  const spoof = await raw(8792, '/admin/', { host: 'rabatmat.pl', headers: { 'cf-access-authenticated-user-email': 'admin@example.test' } });
  expect(spoof.status).toBe(401);
  // a forged token is rejected (JWKS of the fake team cannot verify it)
  const forged = await raw(8792, '/admin/', { host: 'rabatmat.pl', headers: { 'cf-access-jwt-assertion': 'eyJhbGciOiJSUzI1NiIsImtpZCI6IngifQ.eyJlbWFpbCI6ImFAYi5jIn0.c2ln' } });
  expect([403, 503]).toContain(forged.status);
});

test('other hostnames (workers.dev alias, foreign domains) get nothing', async () => {
  for (const host of ['rabatmat-pl.ACCOUNT.workers.dev', 'evil.example', 'localhost:8792']) {
    for (const path of ['/', '/admin/', '/api/admin/export/', '/sklepy/']) {
      const r = await raw(8792, path, { host });
      expect(r.status, `${host}${path}`).toBe(404);
    }
  }
});

test('public site works on the allowed host and is indexable in production', async () => {
  const r = await raw(8792, '/', { host: 'rabatmat.pl' });
  expect(r.status).toBe(200);
  expect(r.body).toContain('<meta name="robots" content="index, follow');
  expect(r.body).toContain('<link rel="canonical" href="https://rabatmat.pl/"');
  const robots = await raw(8792, '/robots.txt', { host: 'rabatmat.pl' });
  expect(robots.body).toContain('Sitemap: https://rabatmat.pl/sitemap.xml');
  expect(robots.body).toContain('Disallow: /admin/');
});
