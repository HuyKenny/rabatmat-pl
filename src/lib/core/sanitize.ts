/**
 * Allow-list HTML sanitiser for editorial and imported HTML (articles, store texts, legal pages).
 * Pure string tokenizer so it runs identically in workerd, Node scripts and tests.
 * Output contains only listed tags/attributes; script/style/iframe/object bodies are dropped entirely.
 * Links to affiliate networks get rel="sponsored nofollow noopener".
 */
import { escapeHtml, decodeEntities } from './text';
import { isAffiliateUrl } from './affiliate';

const ALLOWED: Record<string, string[]> = {
  p: [], br: [], strong: [], b: [], em: [], i: [], u: [], s: [], small: [], sup: [], sub: [], mark: [],
  ul: [], ol: ['start'], li: [], h2: ['id'], h3: ['id'], h4: ['id'], blockquote: [], hr: [], code: [], pre: [],
  a: ['href', 'title'], img: ['src', 'alt', 'width', 'height', 'loading'],
  figure: [], figcaption: [], table: [], thead: [], tbody: [], tr: [], th: ['scope', 'colspan', 'rowspan'], td: ['colspan', 'rowspan'],
  caption: [], div: [], span: [], details: [], summary: [], dl: [], dt: [], dd: [], section: [],
};
const VOID = new Set(['br', 'hr', 'img']);
const DROP_WITH_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template', 'svg', 'math', 'form', 'textarea', 'select', 'button', 'title', 'head']);

function safeUrl(v: string, kind: 'href' | 'src'): string | null {
  const s = decodeEntities(v).trim().replace(/[\u0000-\u001f\u007f\s]+/g, '');
  if (!s) return null;
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  if (s.startsWith('#') && kind === 'href') return s;
  if (/^https?:\/\//i.test(s)) return s;
  if (kind === 'href' && /^mailto:[^@\s]+@[^@\s]+$/i.test(s)) return s;
  return null;
}

function parseAttrs(src: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) out.push([m[1]!.toLowerCase(), m[2] ?? m[3] ?? m[4] ?? '']);
  return out;
}

export function sanitizeHtml(input: string | null | undefined): string {
  if (!input) return '';
  let html = String(input).replace(/<!--[\s\S]*?-->/g, '');
  // Drop dangerous elements together with their content.
  for (const tag of DROP_WITH_CONTENT) {
    html = html.replace(new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}\\s*>`, 'gi'), '').replace(new RegExp(`<${tag}\\b[^>]*>`, 'gi'), '');
  }
  const out: string[] = [];
  const stack: string[] = [];
  const re = /<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>|([^<]+)|(<)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[3] !== undefined) {
      out.push(escapeHtml(decodeEntities(m[3])));
      continue;
    }
    if (m[4] !== undefined) {
      out.push('&lt;');
      continue;
    }
    const tag = m[1]!.toLowerCase();
    const closing = m[0].startsWith('</');
    const allowed = ALLOWED[tag];
    if (!allowed) continue;
    if (closing) {
      if (VOID.has(tag)) continue;
      const idx = stack.lastIndexOf(tag);
      if (idx === -1) continue;
      while (stack.length > idx) out.push(`</${stack.pop()}>`);
      continue;
    }
    const attrs: string[] = [];
    let href: string | null = null;
    for (const [name, value] of parseAttrs(m[2] ?? '')) {
      if (!allowed.includes(name) && name !== 'class') continue;
      if (name === 'href' || name === 'src') {
        const u = safeUrl(value, name);
        if (!u) continue;
        if (name === 'href') href = u;
        attrs.push(`${name}="${escapeHtml(u)}"`);
      } else if (['width', 'height', 'start', 'colspan', 'rowspan'].includes(name)) {
        if (/^\d{1,4}$/.test(value)) attrs.push(`${name}="${value}"`);
      } else if (name === 'loading') {
        if (value === 'lazy' || value === 'eager') attrs.push(`loading="${value}"`);
      } else if (name === 'scope') {
        if (/^(row|col|rowgroup|colgroup)$/.test(value)) attrs.push(`scope="${value}"`);
      } else if (name === 'class') {
        // only our own design classes (km-*) — no arbitrary styling hooks from imported HTML
        if (/^km-[a-z0-9-]+(?:\s+km-[a-z0-9-]+)*$/.test(value.trim())) attrs.push(`class="${value.trim()}"`);
      } else if (name === 'id') {
        if (/^[a-z][a-z0-9-]{0,60}$/i.test(value)) attrs.push(`id="${value}"`);
      } else {
        attrs.push(`${name}="${escapeHtml(decodeEntities(value)).slice(0, 300)}"`);
      }
    }
    if (tag === 'a' && href && /^https?:/i.test(href)) {
      attrs.push(isAffiliateUrl(href) ? 'rel="sponsored nofollow noopener"' : 'rel="noopener"');
    }
    if (tag === 'img' && !attrs.some((a) => a.startsWith('src='))) continue;
    out.push(`<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}>`);
    if (!VOID.has(tag)) stack.push(tag);
  }
  while (stack.length) out.push(`</${stack.pop()}>`);
  return out.join('');
}
