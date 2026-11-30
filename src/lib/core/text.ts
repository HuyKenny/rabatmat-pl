/** Runtime-agnostic text helpers (Worker, Node scripts, tests). */

/** Lower-case, strip diacritics (incl. Polish ł, which NFKD does not decompose), collapse whitespace: "Łódź Żółć" → "lodz zolc". */
export function normalize(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Letters and digits only: "Dr.Max" → "drmax" (matches compact queries like CZ km_store_search). */
export function compact(s: string): string {
  return normalize(s).replace(/\s+/g, '');
}

export function slugify(s: string, max = 80): string {
  const out = normalize(s).replace(/\s+/g, '-').slice(0, max).replace(/-+$/g, '');
  return out || 'polozka';
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Plain text from feed HTML: tags dropped, entities decoded, whitespace collapsed. */
export function plainText(s: string | null | undefined, max = 2000): string {
  if (!s) return '';
  const t = decodeEntities(String(s).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' '))
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Store name without a TLD suffix ("Allegro.pl" → "Allegro"), used in hero "Často hľadané". */
export function stripTld(name: string): string {
  return name.replace(/\.(pl|sk|cz|com|eu|net|hu)$/i, '');
}

/** Polish plural: 1 kupon, 2–4 kupony (not 12–14), 5+ kuponów (0 uses the "many" form). */
export function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n);
  if (a === 1) return one;
  const last = a % 10;
  const last2 = a % 100;
  if (last >= 2 && last <= 4 && !(last2 >= 12 && last2 <= 14)) return few;
  return many;
}

/** Polish list join: "A, B i C". */
export function joinAnd(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return items.slice(0, -1).join(', ') + ' i ' + items[items.length - 1];
}

export function hostOf(url: string | null | undefined): string {
  if (!url) return '';
  try {
    return new URL(url.includes('://') ? url : 'https://' + url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function tldOf(host: string): string {
  const i = host.lastIndexOf('.');
  return i >= 0 ? host.slice(i + 1) : '';
}

/** Rough content hash (FNV-1a 32-bit hex) for change detection of raw feed rows. */
export function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** A banner/creative size in place of an offer title ("1080x1920", "… 300x250", "… banner …") — link feeds deliver these as "offers". */
export function isBannerTitle(title: string): boolean {
  const t = title.trim();
  return /\b\d{3,4}\s*[x×]\s*\d{2,4}\b/i.test(t) || /\bbanner\b/i.test(t);
}
