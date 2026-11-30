/**
 * IndexNow (Bing, Yandex, Seznam…): tells search engines which URLs are new/changed. Key file lives in public/<key>.txt.
 *   tsx scripts/indexnow.ts                      dry run: lists URLs from the sitemaps
 *   tsx scripts/indexnow.ts --submit [--only /gazetka/]   sends them (≤ 10 000 per request)
 */
import { readdirSync } from 'node:fs';

const argv = process.argv.slice(2);
const submit = argv.includes('--submit');
const only = argv[argv.indexOf('--only') + 1] && argv.includes('--only') ? argv[argv.indexOf('--only') + 1]! : '';
const HOST = 'rabatmat.pl';
const key = readdirSync(new URL('../public/', import.meta.url)).find((f) => /^[0-9a-f]{32}\.txt$/.test(f))?.slice(0, -4);
if (!key) throw new Error('IndexNow key file missing in public/');

async function locs(url: string): Promise<string[]> {
  const xml = await (await fetch(url)).text();
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);
}
const urls: string[] = [];
for (const idx of await locs(`https://${HOST}/sitemap.xml`)) urls.push(...(await locs(idx)));
const list = [...new Set(urls)].filter((u) => u.startsWith(`https://${HOST}/`) && (!only || u.includes(only))).slice(0, 10_000);
console.log(`${list.length} URLs${submit ? '' : ' (dry run)'}`);
if (submit) {
  const res = await fetch('https://www.bing.com/indexnow', {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: HOST, key, keyLocation: `https://${HOST}/${key}.txt`, urlList: list }),
  });
  console.log('IndexNow HTTP', res.status);
}
