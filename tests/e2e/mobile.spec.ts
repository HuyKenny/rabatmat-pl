/** Scenario 15: mobile navigation and modal windows are operable (390 px, touch). */
import { expect, test } from '@playwright/test';
import { e2eDb } from './helpers';

const db = e2eDb();
const offer = db.prepare("SELECT o.id, s.slug FROM offers o JOIN stores s ON s.id = o.store_id WHERE o.publish_status = 'published' AND o.code IS NOT NULL AND (o.ends_at IS NULL OR o.ends_at > unixepoch()) AND (o.starts_at IS NULL OR o.starts_at <= unixepoch()) ORDER BY o.id LIMIT 1").get() as { id: number; slug: string };

test.beforeEach(async ({ context }) => {
  await context.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (r) => r.abort());
});

test('no horizontal scroll and the nav links are reachable', async ({ page }) => {
  for (const path of ['/', `/sklep/${offer.slug}/`, '/sklepy/', '/kody-rabatowe/']) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
  await page.goto('/');
  const nav = page.locator('.km-nav-list a', { hasText: 'Obchody' });
  await nav.scrollIntoViewIfNeeded();
  await nav.tap();
  await expect(page).toHaveURL(/\/sklepy\/$/);
});

test('code modal opens as a bottom sheet and closes with the close button', async ({ page }) => {
  await page.goto(`/sklep/${offer.slug}/#o-${offer.id}`);
  const modal = page.locator('#showCode');
  await expect(modal).toBeVisible();
  const box = await modal.locator('.modal-content').boundingBox();
  expect(box!.y + box!.height).toBeGreaterThan(700); // docked to the bottom
  await modal.locator('[data-km-close]').tap();
  await expect(modal).toBeHidden();
});

test('flyer viewer opens, swipes and closes', async ({ page }) => {
  await page.goto('/gazetka/testowa-gazetka/');
  await page.locator('.km-letak-strona').first().tap();
  const lb = page.locator('.km-lb');
  await expect(lb).toHaveClass(/is-open/);
  await expect(lb.locator('.km-lb-count')).toHaveText('1 / 3');
  await lb.locator('.km-lb-next').tap();
  await expect(lb.locator('.km-lb-count')).toHaveText('2 / 3');
  await lb.locator('.km-lb-close').tap();
  await expect(lb).not.toHaveClass(/is-open/);
});
