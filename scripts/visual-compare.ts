/**
 * Visual comparison kuponmat.cz (live, public pages only) vs rabatmat.pl (staging through Access service token,
 * or the local dev server for content that staging does not have yet). Screenshots → docs/screenshots/.
 * External shops/networks are blocked; the CZ site is only read.
 *
 *   tsx scripts/visual-compare.ts
 */
import { chromium, type BrowserContext } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../', import.meta.url).pathname;
const OUT = join(ROOT, 'docs/screenshots');
mkdirSync(OUT, { recursive: true });
const env = Object.fromEntries(readFileSync('/home/kenny/ai/credentials/.rabatmat-pl-credentials.env', 'utf8').split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const STAGING = 'https://rabatmat-pl-staging.huy-kenny.workers.dev';
const LOCAL = process.env.LOCAL_BASE ?? 'http://localhost:8791';

type Shot = { name: string; cz: string; sk: string; skBase: 'staging' | 'local'; modal?: boolean };
const SHOTS: Shot[] = JSON.parse(process.argv[2] ?? '[]');

const browser = await chromium.launch();
async function ctx(kind: 'cz' | 'staging' | 'local', mobile: boolean): Promise<BrowserContext> {
  const c = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    isMobile: mobile,
    hasTouch: mobile,
    locale: kind === 'cz' ? 'cs-CZ' : 'pl-PL',
    ...(mobile ? { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' } : {}),
    extraHTTPHeaders: kind === 'staging' ? { 'CF-Access-Client-Id': env.ACCESS_CLIENT_ID_STAGING!, 'CF-Access-Client-Secret': env.ACCESS_CLIENT_SECRET_STAGING! } : {},
  });
  const allowed = kind === 'cz' ? /^https:\/\/(kuponmat\.cz|www\.kuponmat\.cz)\// : kind === 'staging' ? /^https:\/\/rabatmat-pl-staging\.huy-kenny\.workers\.dev\// : /^http:\/\/localhost/;
  await c.route('**/*', (r) => (allowed.test(r.request().url()) ? r.continue() : r.abort()));
  return c;
}
for (const mobile of [false, true]) {
  const vp = mobile ? 'mobile' : 'desktop';
  for (const s of SHOTS) {
    for (const side of ['cz', 'pl'] as const) {
      const kind = side === 'cz' ? 'cz' : s.skBase;
      const c = await ctx(kind, mobile);
      const page = await c.newPage();
      const url = side === 'cz' ? s.cz : (s.skBase === 'staging' ? STAGING : LOCAL) + s.sk;
      try {
        const res = await page.goto(url, { waitUntil: 'networkidle', timeout: 45_000 });
        await page.waitForTimeout(800);
        if (s.modal) await page.waitForSelector('#showCode', { state: 'visible', timeout: 8000 }).catch(() => {});
        const file = join(OUT, `${s.name}-${side}-${vp}.jpg`);
        await page.screenshot({ path: file, fullPage: !s.modal && !mobile, type: 'jpeg', quality: 55 });
        console.log(`${res?.status()} ${side} ${vp} ${s.name}`);
      } catch (e) {
        console.log(`ERR ${side} ${vp} ${s.name}: ${e instanceof Error ? e.message.split('\n')[0] : e}`);
      }
      await c.close();
    }
  }
}
await browser.close();
