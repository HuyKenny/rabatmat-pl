export {};
/** Warms the edge HTML cache after an import/deploy: GET every sitemap URL (3 in parallel, polite). The first visitor then never pays a cold TTFB.
 *   tsx scripts/warm-cache.ts [https://rabatmat.pl] */
const base = process.argv[2] ?? 'https://rabatmat.pl';
const ua = 'Mozilla/5.0 (compatible; RabatmatPL-warm/1.0)';
const text = async (u: string) => (await fetch(u, { headers: { 'user-agent': ua } })).text();
const maps = [...(await text(`${base}/sitemap.xml`)).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!).filter((u) => !u.includes('sitemap-letaky'));
const urls = new Set<string>([`${base}/`]);
for (const m of maps) for (const x of (await text(m)).matchAll(/<loc>([^<]+)<\/loc>/g)) urls.add(x[1]!);
const queue = [...urls];
let ok = 0;
let slow = 0;
await Promise.all(Array.from({ length: 3 }, async () => {
  while (queue.length) {
    const u = queue.shift()!;
    const t0 = Date.now();
    try {
      const r = await fetch(u, { headers: { 'user-agent': ua } });
      await r.arrayBuffer();
      if (r.ok) ok++;
      if (Date.now() - t0 > 1500) slow++;
    } catch {
      /* next */
    }
  }
}));
console.log(`warmed ${ok}/${urls.size} URLs (${slow} slower than 1.5 s on the first hit)`);
