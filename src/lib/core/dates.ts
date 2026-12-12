/**
 * Time zone handling without libraries (Intl only — works in workerd and Node).
 * All stored timestamps are UTC unix seconds. Display time zone: Europe/Warsaw.
 */
export const DISPLAY_TZ = 'Europe/Warsaw';

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function dtf(tz: string): Intl.DateTimeFormat {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    dtfCache.set(tz, f);
  }
  return f;
}

export interface Parts { y: number; m: number; d: number; h: number; mi: number; s: number }

/** Wall-clock parts of an instant (ms) in a time zone. */
export function partsInTz(ms: number, tz: string): Parts {
  const p: Record<string, number> = {};
  for (const x of dtf(tz).formatToParts(new Date(ms))) if (x.type !== 'literal') p[x.type] = Number(x.value);
  return { y: p.year!, m: p.month!, d: p.day!, h: p.hour! % 24, mi: p.minute!, s: p.second! };
}

/** Offset of tz from UTC at instant ms, in ms (CEST → +7 200 000). */
function offsetMs(ms: number, tz: string): number {
  const p = partsInTz(ms, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
}

/** Wall-clock time in tz → UTC unix seconds (handles DST by re-checking the offset). */
export function zonedToUnix(y: number, m: number, d: number, h: number, mi: number, s: number, tz: string): number {
  const guess = Date.UTC(y, m - 1, d, h, mi, s);
  let ms = guess - offsetMs(guess, tz);
  const off2 = offsetMs(ms, tz);
  ms = guess - off2;
  return Math.floor(ms / 1000);
}

export type ParsedDate = { ts: number; dateOnly: boolean } | null;

/**
 * Parses a feed date. `endOfDay`: a date without time means "valid through that day" (end bound);
 * otherwise midnight (start bound). Explicit offsets / Z are respected; naive times use `tz`.
 * Returns null for empty, unparsable or "no expiry" sentinels (year ≥ 2099).
 */
export function parseFeedDate(raw: unknown, tz: string, endOfDay: boolean): ParsedDate {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s || s === '0000-00-00' || s.startsWith('0000-00-00')) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) ?? /^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})$/.exec(s);
  if (m) {
    const [y, mo, d] = m[1]!.length === 4 ? [Number(m[1]), Number(m[2]), Number(m[3])] : [Number(m[3]), Number(m[2]), Number(m[1])];
    if (y >= 2099) return null;
    if (!validYmd(y, mo, d)) return null;
    return endOfDay ? { ts: zonedToUnix(y, mo, d, 23, 59, 59, tz), dateOnly: true } : { ts: zonedToUnix(y, mo, d, 0, 0, 0, tz), dateOnly: true };
  }
  m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/.exec(s);
  if (m) {
    const y = Number(m[1]);
    if (y >= 2099) return null;
    const [mo, d, h, mi, sec] = [Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)];
    if (!validYmd(y, mo, d) || h > 23 || mi > 59 || sec > 59) return null;
    if (m[7]) {
      const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${String(sec).padStart(2, '0')}${m[7] === 'Z' ? 'Z' : m[7].length === 5 ? m[7].slice(0, 3) + ':' + m[7].slice(3) : m[7]}`;
      const ms = Date.parse(iso);
      return Number.isFinite(ms) ? { ts: Math.floor(ms / 1000), dateOnly: false } : null;
    }
    return { ts: zonedToUnix(y, mo, d, h, mi, sec, tz), dateOnly: false };
  }
  return null;
}

function validYmd(y: number, m: number, d: number): boolean {
  if (y < 2000 || m < 1 || m > 12 || d < 1) return false;
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= dim;
}

/** 'YYYY-MM-DD' of an instant in the display time zone. */
export function localDay(ts: number, tz = DISPLAY_TZ): string {
  const p = partsInTz(ts * 1000, tz);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

/** Calendar days between today and ts in tz (0 = today, 1 = tomorrow). */
export function daysLeft(ts: number, now: number, tz = DISPLAY_TZ): number {
  const a = partsInTz(now * 1000, tz);
  const b = partsInTz(ts * 1000, tz);
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000);
}

/** "15. 10." in Polish style (day. month.). */
export function dm(ts: number, tz = DISPLAY_TZ): string {
  const p = partsInTz(ts * 1000, tz);
  return `${p.d}. ${p.m}.`;
}

/** "15. 10. 2026". */
export function dmy(ts: number, tz = DISPLAY_TZ): string {
  const p = partsInTz(ts * 1000, tz);
  return `${p.d}. ${p.m}. ${p.y}`;
}

/** 'YYYY-MM-DD' → "15. 10. 2026" (local dates of flyers). */
export function ymdToPl(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  return m ? `${Number(m[3])}. ${Number(m[2])}. ${m[1]}` : ymd;
}

export const PL_MONTHS_NOM = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];

export function monthYear(ts: number, tz = DISPLAY_TZ): string {
  const p = partsInTz(ts * 1000, tz);
  return `${PL_MONTHS_NOM[p.m - 1]} ${p.y}`;
}

export function nowUnix(): number {
  return Math.floor(Date.now() / 1000);
}

/** Flyer validity text: "14. 10. – 20. 10." or, when the chain gives only a start date (Lidl), "od 12. 10." — never an invented end. */
export function flyerSpan(from: string, to: string, derived: boolean | number): string {
  const dm = (ymd: string) => { const [, m, d] = ymd.split('-'); return `${Number(d)}. ${Number(m)}.`; };
  if (derived) return `od ${dm(from)}`;
  return from === to ? dm(from) : `${dm(from)} – ${dm(to)}`;
}
