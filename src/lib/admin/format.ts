import { partsInTz } from '../core/dates';

const TS_COLS = new Set(['ends_at', 'starts_at', 'published_at', 'updated_at', 'verified_at', 'fetched_at', 'created_at', 'at', 'started_at', 'finished_at', 'last_success_at', 'last_full_success_at', 'next_run_at', 'lock_until']);

export function fmtTs(ts: unknown): string {
  if (typeof ts !== 'number' || !ts) return '—';
  const p = partsInTz(ts * 1000, 'Europe/Bratislava');
  return `${p.d}. ${p.m}. ${p.y} ${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}`;
}

/** unix → value for <input type="datetime-local"> in Bratislava time */
export function toLocalInput(ts: unknown): string {
  if (typeof ts !== 'number' || !ts) return '';
  const p = partsInTz(ts * 1000, 'Europe/Bratislava');
  const z = (n: number) => String(n).padStart(2, '0');
  return `${p.y}-${z(p.m)}-${z(p.d)}T${z(p.h)}:${z(p.mi)}`;
}

export function cell(col: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (TS_COLS.has(col)) return fmtTs(v);
  return String(v);
}

export function isPill(col: string): boolean {
  return /status$|^approval|^market_status|^verify/.test(col);
}
