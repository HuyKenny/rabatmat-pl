/**
 * Display titles for offers. Feeds (CJ, eHUB, AffiliatePort, Awin) deliver raw merchant text:
 *   "Termin: 28 listopada – 1 grudnia - Warunki promocji: -35% - Kod rabatowy: CYBER35 - Minimalna wartość zakupów: 90 zł"
 *   "Dermacol.pl - Oferta Black Friday - 30% zniżki na wszystko", "BEZPŁATNA WYSYŁKA OD 129 zł", "Promocje" …
 * normalizeTitle() turns them into the site's voice (docs/COPY.md): "Rabat 35 % przy zakupach od 90 zł", "Black Friday: rabat 30 %
 * na wszystko", "Darmowa dostawa od 129 zł". Pure and deterministic; the stored title is never changed. Dates and codes are shown by
 * the expiry badge and the code button, so they are removed from titles.
 */
import { formatPercent, formatPln } from './money';

export interface TitleCtx {
  store?: string | null | undefined;
  kind?: string | null | undefined;
  value?: number | null | undefined;
  currency?: string | null | undefined;
  minOrderMinor?: number | null | undefined;
}

const NB = '\u00a0';
const UP = 'A-ZĄĆĘŁŃÓŚŹŻ';
const LOW = 'a-ząćęłńóśźż';
const EVENT_RX = '(black friday|black week|cyber monday|cyber week|czarny piątek)';
const KEEP = ['Black', 'Friday', 'Week', 'Cyber', 'Monday', 'Weekend'];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cap = (s: string) => (s ? s[0]!.toLocaleUpperCase('pl') + s.slice(1) : s);

function fix(s: string, store?: string | null): string {
  const keep = new Set([...KEEP, ...(store ? store.split(/\s+/) : [])]);
  const letters = s.replace(new RegExp(`[^${UP}${LOW}]`, 'g'), '');
  if (letters.length >= 8) {
    const upper = letters.replace(new RegExp(`[^${UP}]`, 'g'), '').length;
    const words = s.split(' ').filter((w) => new RegExp(`[${UP}${LOW}]{4,}`).test(w));
    const caps = words.filter((w) => new RegExp(`^[${UP}]`).test(w)).length;
    const allCaps = upper / letters.length > 0.7;
    const titleCase = !allCaps && words.length >= 4 && caps / words.length >= 0.75;
    if (allCaps) s = s.toLocaleLowerCase('pl');
    else if (titleCase) s = s.split(' ').map((w, i) => (i === 0 || keep.has(w.replace(/[^\p{L}]/gu, '')) || /\d/.test(w) ? w : w.toLocaleLowerCase('pl'))).join(' ');
    s = s.replace(/black friday/gi, 'Black Friday').replace(/cyber monday/gi, 'Cyber Monday').replace(/black week/gi, 'Black Week').replace(/cyber week/gi, 'Cyber Week');
  }
  // a single shouting word inside a normal sentence ("na WSZYSTKO", "EXTRA")
  return s.replace(new RegExp(`\\b[${UP}]{5,}\\b`, 'g'), (w) => (keep.has(cap(w.toLowerCase())) ? w : w.toLocaleLowerCase('pl')));
}

function discountPhrase(ctx: TitleCtx): string | null {
  if (ctx.kind === 'percent' && ctx.value) return `rabat ${formatPercent(ctx.value)}`;
  if (ctx.kind === 'amount' && ctx.value && ctx.currency === 'PLN') return `${formatPln(ctx.value)} rabatu`;
  if (ctx.kind === 'free_shipping') return ctx.minOrderMinor ? `darmowa dostawa od ${formatPln(ctx.minOrderMinor)}` : 'darmowa dostawa';
  return null;
}

export function normalizeTitle(raw: string, ctx: TitleCtx = {}): string {
  let t = raw.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return t;
  const sec = /^Sekcja promocji\s+(.+)$/i.exec(t);
  if (sec) return `Promocje i wyprzedaż w ${sec[1]}`;

  // "Termin: … - Warunki promocji: … - Kod rabatowy: … - Minimalna wartość zakupów: …"
  const st = /(?:Termin:\s*.+?\s[-–]\s*)?Warunki promocji:\s*(.+?)(?:\s[-–]\s*Kod rabatowy:\s*\S+)?(?:\s[-–]\s*Minimalna wartość zakupów:\s*(.+))?$/i.exec(t);
  if (st) {
    const cond = st[1]!.trim();
    const pct = /(\d{1,2}(?:[.,]\d)?)\s*%/.exec(cond);
    t = pct ? `Rabat ${pct[1]!.replace('.', ',')} %` : cond;
    if (st[2]) t += ` przy zakupach od ${st[2].trim().replace(/\s*(pln|zł)\b/i, ' zł')}`;
  }

  t = fix(t, ctx.store);

  // store / domain / label prefixes
  if (ctx.store) t = t.replace(new RegExp(`^${esc(ctx.store)}(?:\\.[a-z]{2,3})?(?:\\s+PL)?\\s*(?:[-–:]\\s*|\\s+(?=${EVENT_RX}))`, 'i'), '');
  t = t.replace(/^\S+\.(?:pl|com|eu)\s*[-–:]\s*/i, '');
  t = t.replace(/^(?:kod rabatowy|kupon(?: rabatowy)?)\s*[-–:]\s*(?=\S)/i, '');

  // discount wording: "30% zniżki na …" / "zniżka do 30 %" / leading "-35% na …" → "rabat …"
  t = t.replace(/\b(?:aż\s+)?do\s+(\d{1,2}(?:[.,]\d)?)\s*%\s*zniżk\w+/gi, 'rabat do $1 %'); // "Do 25 % zniżki" must not become "Do rabat 25 %"
  t = t.replace(/\bdo\s*[-−–]\s?(\d{1,2}(?:[.,]\d)?)\s?%/gi, 'do $1 %'); // "do -90%" → "do 90 %"
  t = t.replace(/(\d{1,2}(?:[.,]\d)?)\s*%\s*zniżk\w+/gi, 'rabat $1 %');
  t = t.replace(/zniżk\w+\s*(do\s+)?(\d{1,2}(?:[.,]\d)?)\s*%/gi, (_m, d, n) => `rabat ${d ?? ''}${n} %`);
  t = t.replace(/^[-−–]\s?(\d{1,2}(?:[.,]\d)?)\s?%/, 'Rabat $1 %');
  t = t.replace(/^(?:aż\s+)?do\s+(\d{1,2}(?:[.,]\d)?)\s?%\s+(\p{Lu})/u, (_m, n, c) => `Rabat do ${n} % ${c.toLocaleLowerCase('pl')}`);
  t = t.replace(new RegExp(`(Week|Friday|Monday)\\s*-\\s*(\\d{1,2}(?:[.,]\\d)?)\\s?%`, 'gi'), '$1: rabat $2 %');
  t = t.replace(/(\d)\s?%/g, '$1 %').replace(/(\d)\s?(?:zł|pln)\b/gi, '$1 zł').replace(/\bpln\b/gi, 'zł');
  t = t.replace(/(?:bezpłatn\w+|darmow\w+)\s+(?:wysyłk\w+|dostaw\w+)/gi, 'darmowa dostawa');
  t = t.replace(/cała kategorie/gi, 'całą kategorię').replace(/niesobjęt/gi, 'nieobjęt');

  // event prefix: "Oferta Black Friday - rabat 30 %" → "Black Friday: rabat 30 %"
  t = t.replace(new RegExp(`^(?:oferta\\s+)?${EVENT_RX}\\s*[-–:]\\s*(?=\\S)`, 'i'), (_m, ev: string) => `${fix(ev)}: `);

  // codes, validity and banner leftovers belong to the badges, not to the title
  t = t.replace(/\s*Platnost\b.*$/i, '').replace(/\s*Kod:\s*\S+\.?$/i, '').replace(/\s*Bannery dostępne w interfejsie programu\.?$/i, '');
  t = t.replace(/\s+z kodem\s+[A-Z0-9]{3,}\b/g, '');
  t = t.replace(/(\d)-(\d)/g, '$1–$2');
  t = t.replace(/„([^”]*)”|"([^"]+)"/g, (_m, a, b) => `„${a ?? b}”`).replace(/(^|[\s(])([^„”]*?)”/g, (m, pre, mid) => (m.includes('„') ? m : `${pre}${mid}`));
  t = t.replace(/\s[-−]\s/g, ' – ').replace(/\s{2,}/g, ' ').replace(/[\s.,;:!?–-]+$/, '').trim();
  t = cap(t);

  // too thin or still messy → rebuild from the structured offer data (never invents anything)
  const dp = discountPhrase(ctx);
  const event = new RegExp(`^${EVENT_RX}(\\s+20\\d\\d)?$`, 'i').exec(t);
  if (event && dp) return `${fix(event[1]!)}: ${dp}`;
  if (/^promocj[ae]$/i.test(t) && ctx.store) return `Promocje w ${ctx.store}`;
  if (dp && (t.length > 80 || /oferujemy|warunki promocji|termin:|platnost/i.test(t))) {
    const ev = new RegExp(EVENT_RX, 'i').exec(raw);
    return `${ev ? `${fix(ev[1]!)}: ` : ''}${ev ? dp : cap(dp)}${ctx.kind === 'percent' && ctx.minOrderMinor ? ` przy zakupach od ${formatPln(ctx.minOrderMinor)}` : ''}`;
  }
  return t.replace(/ /g, NB.length ? ' ' : ' ');
}
