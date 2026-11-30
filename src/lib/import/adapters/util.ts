import { decodeEntities } from '../../core/text';

/** First sentence (or the first `max` chars at a word boundary) for a coupon title. */
export function firstSentence(s: string, max: number): string {
  const m = /^(.{12,}?[.!?])(\s|$)/.exec(s);
  let out = m && m[1]!.length <= max ? m[1]! : s;
  if (out.length > max) {
    out = out.slice(0, max);
    const cut = out.lastIndexOf(' ');
    out = (cut > max * 0.6 ? out.slice(0, cut) : out).replace(/[,;:\s]+$/, '') + '…';
  }
  return out.replace(/\.$/, '');
}

/** Children of one XML element as a flat record (regex based — feeds are flat, no nesting needed). */
export function xmlRecords(xml: string, tag: string): Array<Record<string, string>> {
  const out: Array<Record<string, string>> = [];
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const rec: Record<string, string> = {};
    const inner = /<([a-zA-Z][\w-]*)(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/\1>)/g;
    let f: RegExpExecArray | null;
    while ((f = inner.exec(m[1]!))) {
      const raw = (f[2] ?? '').replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1');
      rec[f[1]!] = decodeEntities(raw).trim();
    }
    out.push(rec);
  }
  return out;
}
