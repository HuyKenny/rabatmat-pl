/**
 * Main user paths against local wrangler dev with fixture data. External affiliate hosts are never contacted:
 * /go/ is checked without following the redirect, and the CTA flow blocks every non-local request.
 */
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { e2eDb, raw } from './helpers';

const db = e2eDb();
const offer = db.prepare("SELECT o.id, o.code, s.slug FROM offers o JOIN stores s ON s.id = o.store_id WHERE o.publish_status = 'published' AND o.code IS NOT NULL AND (o.ends_at IS NULL OR o.ends_at > unixepoch()) AND (o.starts_at IS NULL OR o.starts_at <= unixepoch()) ORDER BY o.id LIMIT 1").get() as { id: number; code: string; slug: string };

test.beforeEach(async ({ context }) => {
  // never reach real shops / networks from tests
  await context.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (r) => r.abort());
});

test('homepage renders real counts and PL texts', async ({ page }) => {
  const res = await page.goto('/');
  expect(res?.status()).toBe(200);
  await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
  await expect(page.locator('h1')).toContainText('kody rabatowe');
  const lead = await page.locator('.km-hero-lead').innerText();
  const live = (db.prepare("SELECT COUNT(*) n FROM offers o JOIN stores s ON s.id = o.store_id AND s.status = 'published' WHERE o.publish_status = 'published' AND (o.ends_at IS NULL OR o.ends_at > unixepoch()) AND (o.starts_at IS NULL OR o.starts_at <= unixepoch())").get() as { n: number }).n;
  expect(lead).toContain(String(live));
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/); // local env is never indexable
});

test('scenario 7: code modal shows the code and copies it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(`/sklep/${offer.slug}/#o-${offer.id}`);
  const modal = page.locator('#showCode');
  await expect(modal).toBeVisible();
  await expect(modal.locator('input.coupon-code-modal')).toHaveValue(offer.code);
  await modal.locator('[data-km-copy]').click();
  await expect(modal.locator('[data-km-copy]')).toHaveText(/Skopiowano/);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(offer.code);
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  // the code is not in the page HTML (only the last 3 characters on the button)
  const html = await (await page.request.get(`/sklep/${offer.slug}/`)).text();
  expect(html).not.toContain(`value="${offer.code}"`);
});

test('scenario 7b: copy falls back when the Clipboard API is missing', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await page.goto(`/sklep/${offer.slug}/#o-${offer.id}`);
  await page.locator('#showCode [data-km-copy]').click();
  await expect(page.locator('#showCode [data-km-copy]')).toHaveText(/Skopiowano|Skopiuj kod/);
  await expect(page.locator('#showCode [data-km-m="copied"]')).not.toHaveText('');
});

test('CTA click opens the code in a new tab and sends this tab through /go/', async ({ page, context }) => {
  await page.goto(`/sklep/${offer.slug}/`);
  const goRequest = page.waitForRequest((r) => r.url().includes(`/go/${offer.id}/`));
  const [popup] = await Promise.all([context.waitForEvent('page'), page.locator(`a.coupon-action-button[data-km-offer="${offer.id}"]`).first().click()]);
  await goRequest;
  await popup.waitForLoadState();
  expect(popup.url()).toContain(`#o-${offer.id}`);
  await expect(popup.locator('#showCode input.coupon-code-modal')).toHaveValue(offer.code);
});

test('scenarios 8 + 9: /go/ redirects only to the stored affiliate URL', async ({ request }) => {
  const row = db.prepare('SELECT affiliate_url, network_id FROM offers WHERE id = ?').get(offer.id) as { affiliate_url: string; network_id: string };
  const r = await request.get(`/go/${offer.id}/`, { maxRedirects: 0 });
  expect(r.status()).toBe(302);
  const loc = r.headers()['location']!;
  expect(loc.startsWith(row.affiliate_url.split('?')[0]!)).toBe(true);
  if (row.network_id === 'cj') expect(new URL(loc).searchParams.get('sid')).toBe(`ksk-${offer.id}`);
  expect(r.headers()['cache-control']).toMatch(/no-store/);
  expect(r.headers()['x-robots-tag']).toMatch(/noindex/);
  // no open redirect: query parameters are ignored, unknown ids are 404
  const evil = await request.get(`/go/${offer.id}/?url=https://evil.example/`, { maxRedirects: 0 });
  expect(evil.headers()['location']).not.toContain('evil.example');
  expect((await request.get('/go/999999/', { maxRedirects: 0 })).status()).toBe(404);
  expect((await request.get('/go/abc/', { maxRedirects: 0 })).status()).toBe(404);
  const noSlash = await raw(8790, '/go?url=https://evil.example/');
  expect(String(noSlash.headers.location ?? '').startsWith('/')).toBe(true); // only our own canonical path
  expect((await raw(8790, '/go/?url=https://evil.example/')).status).toBe(404);
});

test('scenario 5: expired and upcoming offers are not actionable', async ({ page }) => {
  const ended = db.prepare("SELECT o.id, s.slug FROM offers o JOIN stores s ON s.id = o.store_id WHERE o.publish_status = 'published' AND o.ends_at <= unixepoch() LIMIT 1").get() as { id: number; slug: string } | undefined;
  const upcoming = db.prepare("SELECT o.id, s.slug FROM offers o JOIN stores s ON s.id = o.store_id WHERE o.publish_status = 'published' AND o.starts_at > unixepoch() LIMIT 1").get() as { id: number; slug: string } | undefined;
  expect(ended && upcoming).toBeTruthy();
  const r1 = await page.request.get(`/go/${ended!.id}/`, { maxRedirects: 0 });
  expect(r1.status()).toBe(302);
  expect(r1.headers()['location']).toBe(`/sklep/${ended!.slug}/`); // back to the store, not to the shop
  await page.goto(`/sklep/${upcoming!.slug}/`);
  await expect(page.locator(`#kupon-${upcoming!.id} .km-cta-upcoming`)).toBeVisible();
  expect((await page.request.get(`/api/offer/${upcoming!.id}/`)).status()).toBe(404);
});

test('scenario 12: search works without diacritics', async ({ page }) => {
  for (const q of ['rabat', 'RABAT', 'rabát']) {
    await page.goto(`/szukaj/?q=${encodeURIComponent(q)}`);
    await expect(page.locator('.km-coupon-list .km-coupon-list-item').first()).toBeVisible();
  }
  await page.goto('/');
  await page.locator('#km-q-hero').fill('jeans');
  await expect(page.locator('.km-hero .store-search-list li').first()).toContainText(/Jeans/i);
  await page.goto('/szukaj/?q=xyzneexistuje');
  await expect(page.locator('.km-search-msg')).toContainText('nie znaleźliśmy');
});

test('scenario 13: sitemap lists published stores only', async ({ request }) => {
  const xml = await (await request.get('/sitemap-stores.xml')).text();
  const pub = db.prepare("SELECT slug FROM stores WHERE status = 'published' AND kind != 'casino'").all() as Array<{ slug: string }>;
  const hidden = db.prepare("SELECT slug FROM stores WHERE status != 'published'").all() as Array<{ slug: string }>;
  for (const p of pub) expect(xml).toContain(`/sklep/${p.slug}/`);
  for (const h of hidden) expect(xml).not.toContain(`/sklep/${h.slug}/`);
  expect((await request.get('/sklep/nieistniejacy-sklep/')).status()).toBe(404);
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain('Disallow: /'); // non-production
});

test('scenario 16: an admin edit shows up on the public page', async ({ page }) => {
  const st = db.prepare("SELECT id, slug FROM stores WHERE status = 'published' ORDER BY id LIMIT 1").get() as { id: number; slug: string };
  await page.goto(`/admin/e/sklepy/${st.id}/`);
  const intro = `Testovací úvod ${Date.now()}`;
  await page.locator('#f-intro').fill(intro);
  await page.locator('button[type=submit]', { hasText: 'Uložiť' }).click();
  await expect(page.locator('.adm-ok')).toBeVisible();
  // documented propagation: same isolate at once, other isolates within 30 s (data_version memo)
  await expect(async () => {
    await page.goto(`/sklep/${st.slug}/`);
    await expect(page.locator('.km-store-header-desc')).toHaveText(intro, { timeout: 1000 });
  }).toPass({ timeout: 40_000 });
});

test('admin forms reject missing CSRF tokens', async ({ request }) => {
  const r = await request.post('/admin/e/sklepy/1/', { form: { name: 'x' }, headers: { origin: 'http://localhost:8790' } });
  expect(r.status()).toBe(403);
});

test('basic accessibility: no critical axe violations on key pages', async ({ page }) => {
  for (const path of ['/', `/sklep/${offer.slug}/`, '/sklepy/', '/gazetka/testowa-gazetka/']) {
    await page.goto(path);
    if (path === '/') await page.locator('#km-q-hero').fill('jeans'); // also audit the open autocomplete
    if (path === '/') await page.locator('.km-hero .store-search-list li').first().waitFor();
    const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const critical = res.violations.filter((v) => v.impact === 'critical');
    expect(critical.map((v) => `${path}: ${v.id}`)).toEqual([]);
  }
});

test('security headers and staging noindex', async ({ request }) => {
  const r = await request.get('/');
  expect(r.headers()['content-security-policy']).toContain("default-src 'self'");
  expect(r.headers()['x-frame-options']).toBe('DENY');
  expect(r.headers()['x-robots-tag']).toContain('noindex');
});
