/** Small helpers shared by listing pages. */
export function pageParam(url: URL, key = 'strona'): number | null {
  const raw = url.searchParams.get(key);
  if (raw === null) return 1;
  if (!/^[1-9]\d{0,3}$/.test(raw)) return null; // invalid → 404, never an endless crawl space
  return Number(raw);
}

export function withParams(path: string, params: Record<string, string | number | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== '' && !(k === 'strona' && Number(v) === 1)) sp.set(k, String(v));
  const q = sp.toString();
  return q ? `${path}?${q}` : path;
}
