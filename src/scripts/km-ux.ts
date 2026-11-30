/**
 * Kuponmat UX (port of kuponmat.cz km-ux.js + the parts the Couponis parent theme provided):
 * 1) store autocomplete  2) code modal + copy with fallbacks  3) live expiry  4) flyer viewer
 * 5) mobile header hide-on-scroll  6) measurement (GA4 only with consent)
 * No dependencies, no inline handlers (CSP script-src 'self').
 *
 * Static site (Cloudflare Free plan, 2026-11): pages are prerendered files, so search runs in the browser over
 * /api/index.json, the code modal reads /api/offer/{id}.json, and ?strona=/?typ=/?kategoria= links map to
 * path pages (/kody-rabatowe/typ/kod/strona/2/), see scripts/static/freeze.py.
 */
import { compact, normalize, plural } from '../lib/core/text';
const PL = {
  found: (n: number) => `${n} ${plural(n, 'kupon', 'kupony', 'kuponów')}`,
  ended: (d: string) => `Zakończono ${d}`,
  inH: (h: string) => `Kończy się za ${h}`,
  today: 'Kończy się dzisiaj',
  tomorrow: 'Kończy się jutro',
  inDays: (n: number) => `Kończy się za ${n} ${plural(n, 'dzień', 'dni', 'dni')}`,
  until: (d: string) => `Ważny do ${d}`,
  endedBtn: 'Zakończone',
  copy: 'Skopiuj kod',
  copied: 'Skopiowano ✓',
  copiedHint: 'Kod skopiowany — wklej go w koszyku.',
  copyFailed: 'Nie udało się skopiować — zaznacz kod i skopiuj go ręcznie.',
  loadError: 'Nie udało się wczytać kodu. Spróbuj ponownie.',
  title: (s: string) => `Kod do sklepu ${s}`,
  dealTitle: (s: string) => `Rabat w sklepie ${s}`,
  go: (s: string) => `Przejdź do sklepu ${s}`,
  all: (s: string) => `Wszystkie kupony ${s}`,
  thanks: 'Dziękujemy za ocenę.',
  voteError: 'Nie udało się zapisać oceny.',
  used: (n: number) => `Użyto ${n} ${plural(n, 'raz', 'razy', 'razy')}`,
  worksFor: (up: number, total: number) => `Działa dla ${up} z ${total} osób`,
  conditions: 'Warunki',
  validity: 'Ważność',
  minOrder: 'Minimalne zamówienie',
};

const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector<T & Element>(sel) as T | null;

/* SEARCH INDEX (static JSON, loaded once) ------------------------------------------ */
interface IdxStore { n: string; s: string; l: string | null; c: number; d: string }
interface IdxOffer { i: number; t: string; s: string; n: string }
type Idx = { stores: IdxStore[]; offers: IdxOffer[] };
let idxPromise: Promise<Idx> | null = null;
function loadIndex(): Promise<Idx> {
  const p: Promise<Idx> = (idxPromise ??= fetch('/api/index.json')
    .then((r): Promise<Idx> | Idx => (r.ok ? (r.json() as Promise<Idx>) : { stores: [], offers: [] }))
    .catch((): Idx => {
      idxPromise = null;
      return { stores: [], offers: [] };
    }));
  return p;
}

/** Same ranking as src/lib/server/search.ts matchStores (prefix first, compact names like "drmax"). */
function matchStores(stores: IdxStore[], q: string, limit = 8): IdxStore[] {
  const nq = normalize(q);
  const cq = compact(q);
  if (nq.length < 2) return [];
  const scored: Array<[number, IdxStore]> = [];
  for (const s of stores) {
    const n = normalize(s.n);
    const c = compact(s.n);
    const dom = s.d.toLowerCase();
    let score = -1;
    if (n === nq || c === cq) score = 100;
    else if (n.startsWith(nq) || c.startsWith(cq)) score = 80;
    else if (n.split(' ').some((w) => w.startsWith(nq))) score = 60;
    else if (n.includes(nq) || c.includes(cq) || dom.includes(cq)) score = 40;
    if (score >= 0) scored.push([score + Math.min(s.c, 15), s]);
  }
  return scored.sort((a, b) => b[0] - a[0] || a[1].n.localeCompare(b[1].n, 'pl')).slice(0, limit).map((x) => x[1]);
}

function ga(name: string, params: Record<string, unknown>): void {
  const w = window as unknown as { gtag?: (...a: unknown[]) => void };
  if (typeof w.gtag === 'function') w.gtag('event', name, params);
}

/* 1) AUTOCOMPLETE ---------------------------------------------------------------- */
function initAutocomplete(): void {
  document.querySelectorAll<HTMLFormElement>('.km-search form.main-search').forEach((form) => {
    const input = form.querySelector<HTMLInputElement>('input[name="q"]');
    const results = form.querySelector<HTMLElement>('.store-search-results');
    const list = form.querySelector<HTMLUListElement>('.store-search-list');
    if (!input || !results || !list) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = -1;
    let last = '';
    const close = () => {
      results.classList.remove('active');
      list.textContent = '';
      active = -1;
    };
    const setActive = (i: number) => {
      list.querySelectorAll('li').forEach((li, j) => li.classList.toggle('is-active', i === j));
      active = i;
    };
    const render = (items: Array<{ name: string; url: string; logo: string | null; count: number }>) => {
      list.textContent = '';
      if (!items.length) return close();
      for (const it of items) {
        const li = document.createElement('li');
        const a = document.createElement('a');
        a.href = it.url;
        if (it.logo) {
          const img = document.createElement('img');
          img.src = it.logo;
          img.alt = '';
          img.loading = 'lazy';
          a.appendChild(img);
        }
        const span = document.createElement('span');
        span.textContent = it.name;
        a.appendChild(span);
        if (it.count > 0) {
          const small = document.createElement('small');
          small.className = 'km-ac-count';
          small.textContent = PL.found(it.count);
          a.appendChild(small);
        }
        li.appendChild(a);
        list.appendChild(li);
      }
      results.classList.add('active');
      active = -1;
    };
    input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 2) {
        last = '';
        return close();
      }
      if (q === last) return;
      timer = setTimeout(() => {
        last = q;
        void loadIndex().then((d) => {
          if (input.value.trim() === q) render(matchStores(d.stores, q).map((x) => ({ name: x.n, url: `/sklep/${x.s}/`, logo: x.l, count: x.c })));
        });
      }, 250);
    });
    input.addEventListener('keydown', (e) => {
      const items = list.querySelectorAll('li');
      if (!results.classList.contains('active') || !items.length) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive(active < items.length - 1 ? active + 1 : 0);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive(active > 0 ? active - 1 : items.length - 1);
      } else if (e.key === 'Enter' && active >= 0) {
        e.preventDefault();
        const a = items[active]!.querySelector('a');
        if (a) location.href = a.href;
      } else if (e.key === 'Escape') close();
    });
    document.addEventListener('click', (e) => {
      if (!form.contains(e.target as Node)) close();
    });
  });
}

/* 2) CODE MODAL -------------------------------------------------------------------- */
interface OfferApi {
  id: number;
  store: { name: string; slug: string; logo: string | null };
  type: string;
  title: string;
  code: string | null;
  conditions: string | null;
  minOrder: string | null;
  validity: string | null;
  goUrl: string;
}

let modalOfferId = 0;
let lastFocus: Element | null = null;

function modalEls() {
  const m = $<HTMLElement>('#showCode');
  const backdrop = $<HTMLElement>('[data-km-backdrop]');
  return { m, backdrop };
}

function closeModal(): void {
  const { m, backdrop } = modalEls();
  if (!m || m.hidden) return;
  m.hidden = true;
  if (backdrop) backdrop.hidden = true;
  document.documentElement.classList.remove('km-modal-open');
  if (location.hash.startsWith('#o-')) history.replaceState(null, '', location.pathname + location.search);
  (lastFocus as HTMLElement | null)?.focus?.();
}

async function openModal(id: number): Promise<void> {
  const { m, backdrop } = modalEls();
  if (!m) return;
  lastFocus = document.activeElement;
  modalOfferId = id;
  const set = (k: string) => m.querySelector<HTMLElement>(`[data-km-m="${k}"]`);
  set('title')!.textContent = '…';
  set('status')!.textContent = '';
  set('code-wrap')!.hidden = true;
  set('nocode')!.hidden = true;
  set('meta')!.textContent = '';
  set('logo')!.textContent = '';
  const prev = votedIds()[String(id)];
  m.querySelectorAll<HTMLButtonElement>('[data-km-vote]').forEach((b) => b.setAttribute('aria-pressed', String(prev !== undefined && Number(b.dataset.kmVote) === prev)));
  set('stat')!.hidden = true;
  m.hidden = false;
  if (backdrop) backdrop.hidden = false;
  document.documentElement.classList.add('km-modal-open');
  m.querySelector<HTMLElement>('[data-km-close]')?.focus();
  try {
    const r = await fetch(`/api/offer/${id}.json`);
    if (!r.ok) throw new Error(String(r.status));
    const o = (await r.json()) as OfferApi;
    if (modalOfferId !== id) return;
    set('title')!.textContent = o.title || (o.code ? PL.title(o.store.name) : PL.dealTitle(o.store.name)); // CZ shows the coupon title
    if (o.store.logo) {
      const img = document.createElement('img');
      img.src = o.store.logo;
      img.alt = `${o.store.name} logo`;
      set('logo')!.appendChild(img);
    }
    if (o.code) {
      set('code-wrap')!.hidden = false;
      (set('code') as HTMLInputElement).value = o.code;
      void postCounter('use', { o: id });
      void loadStats().then((all) => {
        const t = statText(all[String(id)], true);
        if (t && modalOfferId === id) {
          set('stat')!.textContent = t;
          set('stat')!.hidden = false;
        }
      });
    } else set('nocode')!.hidden = false;
    const go = set('go') as HTMLAnchorElement;
    go.href = o.goUrl;
    go.textContent = PL.go(o.store.name);
    const all = set('all') as HTMLAnchorElement;
    all.href = `/sklep/${o.store.slug}/`;
    all.textContent = PL.all(o.store.name);
    const meta = set('meta')!;
    const add = (dt: string, dd: string | null) => {
      if (!dd) return;
      const a = document.createElement('dt');
      a.textContent = dt;
      const b = document.createElement('dd');
      b.textContent = dd;
      meta.appendChild(a);
      meta.appendChild(b);
    };
    add(PL.validity, o.validity);
    add(PL.minOrder, o.minOrder);
    add(PL.conditions, o.conditions);
  } catch {
    set('title')!.textContent = PL.loadError;
    set('status')!.innerHTML = '';
    set('status')!.classList.add('km-modal-error');
  }
}

async function copyText(text: string, input: HTMLInputElement | null): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to execCommand */
  }
  if (!input) return false;
  input.focus();
  input.select();
  input.setSelectionRange(0, text.length);
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  }
}

/* USAGE COUNTERS + VOTES (own tiny Worker, /api/v/*; every failure is silent — the page just shows no numbers) ---- */
const STAT_MIN = 5; // shown only from 5 uses / 5 votes, so a new coupon never says "0"
type Stat = [uses: number, up: number, down: number];
let statsPromise: Promise<Record<string, Stat>> | null = null;
function loadStats(): Promise<Record<string, Stat>> {
  statsPromise ??= fetch('/api/v/stats/')
    .then((r) => (r.ok ? (r.json() as Promise<Record<string, Stat>>) : {}))
    .catch(() => ({}));
  return statsPromise;
}
function statText(s: Stat | undefined, withVotes: boolean): string {
  if (!s) return '';
  const parts: string[] = [];
  if (s[0] >= STAT_MIN) parts.push(PL.used(s[0]));
  if (withVotes && s[1] + s[2] >= STAT_MIN) parts.push(PL.worksFor(s[1], s[1] + s[2]));
  return parts.join(' · ');
}
function postCounter(kind: 'use' | 'vote', body: Record<string, number>): Promise<boolean> {
  return fetch(`/api/v/${kind}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true })
    .then((r) => r.ok)
    .catch(() => false);
}
function votedIds(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem('km_voted') ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}
function rememberVote(id: number, v: number): void {
  try {
    localStorage.setItem('km_voted', JSON.stringify({ ...votedIds(), [String(id)]: v }));
  } catch { /* private mode: the vote is still sent */ }
}
function initStats(): void {
  const els = document.querySelectorAll<HTMLElement>('[data-km-stat]');
  if (!els.length) return;
  const run = () =>
    void loadStats().then((all) =>
      els.forEach((el) => {
        const id = el.closest<HTMLElement>('[data-km-id]')?.dataset.kmId;
        const t = id ? statText(all[id], false) : '';
        if (t) {
          el.textContent = t;
          el.hidden = false;
        }
      }),
    );
  if ('requestIdleCallback' in window) (window as unknown as { requestIdleCallback: (cb: () => void) => void }).requestIdleCallback(run);
  else setTimeout(run, 1200);
}

function initModal(): void {
  const { m, backdrop } = modalEls();
  if (!m) return;
  // CTA click: reveal in a new tab, this tab goes through /go/ (CZ Couponis behaviour).
  document.addEventListener('click', (e) => {
    const btn = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a.coupon-action-button[data-km-offer]');
    if (!btn || btn.getAttribute('aria-disabled') === 'true') return;
    if ((e as MouseEvent).ctrlKey || (e as MouseEvent).metaKey || (e as MouseEvent).shiftKey || (e as MouseEvent).button === 1) return;
    e.preventDefault();
    const id = Number(btn.dataset.kmOffer);
    const placement = btn.dataset.kmPlacement ?? '';
    ga('coupon_reveal', { coupon_id: String(id), placement, merchant_slug: btn.closest<HTMLElement>('[data-km-store]')?.dataset.kmStore ?? '' });
    const tab = window.open(btn.href, '_blank');
    if (tab) {
      tab.opener = null;
      location.href = btn.dataset.kmGo!;
    } else {
      // pop-up blocked: show the code here; the store opens from the modal button
      void openModal(id);
    }
  });
  m.querySelector('[data-km-close]')?.addEventListener('click', closeModal);
  backdrop?.addEventListener('click', closeModal);
  m.addEventListener('click', (e) => {
    if (e.target === m) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
    if (e.key === 'Tab' && !m.hidden) {
      const f = [...m.querySelectorAll<HTMLElement>('a[href], button, input')].filter((x) => !x.closest('[hidden]'));
      if (!f.length) return;
      const first = f[0]!;
      const lastEl = f[f.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        e.preventDefault();
        first.focus();
      }
    }
  });
  const codeInput = m.querySelector<HTMLInputElement>('[data-km-m="code"]');
  const copyBtn = m.querySelector<HTMLButtonElement>('[data-km-copy]');
  const hint = m.querySelector<HTMLElement>('[data-km-m="copied"]');
  const doCopy = async () => {
    if (!codeInput?.value || !copyBtn) return;
    const ok = await copyText(codeInput.value, codeInput);
    if (ok) {
      copyBtn.textContent = PL.copied;
      copyBtn.classList.add('is-done');
      codeInput.classList.add('km-copied');
      if (hint) hint.textContent = PL.copiedHint;
      ga('code_copy', { coupon_id: String(modalOfferId) });
      setTimeout(() => {
        copyBtn.textContent = PL.copy;
        copyBtn.classList.remove('is-done');
      }, 2200);
    } else if (hint) hint.textContent = PL.copyFailed;
  };
  copyBtn?.addEventListener('click', doCopy);
  codeInput?.addEventListener('click', doCopy);
  // "works / does not work" votes: own counter + GA4 event; one vote per offer per browser
  m.querySelectorAll<HTMLButtonElement>('[data-km-vote]').forEach((b) =>
    b.addEventListener('click', () => {
      const v = Number(b.dataset.kmVote);
      const id = modalOfferId;
      const status = m.querySelector<HTMLElement>('[data-km-m="status"]')!;
      if (votedIds()[String(id)] !== undefined) {
        status.textContent = PL.thanks;
        return;
      }
      ga('coupon_vote', { coupon_id: String(id), vote: v });
      m.querySelectorAll('[data-km-vote]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      void postCounter('vote', { o: id, v }).then((ok) => {
        if (ok) rememberVote(id, v);
        status.textContent = ok ? PL.thanks : PL.voteError;
      });
    }),
  );
  const fromHash = /^#o-(\d+)$/.exec(location.hash);
  if (fromHash) void openModal(Number(fromHash[1]));
}

/* 3) LIVE EXPIRY -------------------------------------------------------------------- */
const TZ = 'Europe/Warsaw';
const dayFmt = new Intl.DateTimeFormat('pl-PL', { timeZone: TZ, day: 'numeric', month: 'numeric' });
const ymdFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const dm = (ts: number) => { const p = Object.fromEntries(dayFmt.formatToParts(new Date(ts * 1000)).map((x) => [x.type, x.value])); return `${p.day}. ${p.month}.`; };
const pad = (n: number) => String(n).padStart(2, '0');

function kill(span: HTMLElement): void {
  const card = span.closest<HTMLElement>('.km-coupon-list-item, .km-coupon-card, .km-hero-ticket');
  if (!card || card.classList.contains('km-coupon-expired')) return;
  card.classList.add('km-coupon-expired');
  card.querySelectorAll<HTMLElement>('.coupon-action-button').forEach((b) => {
    const dead = document.createElement('span');
    dead.className = 'coupon-action-button km-cta-dead';
    dead.setAttribute('aria-disabled', 'true');
    dead.innerHTML = `<span class="code-text-full">${PL.endedBtn}</span>`;
    b.replaceWith(dead);
  });
  const list = card.parentElement;
  if (list && !card.closest('.km-expired-section') && list.lastElementChild !== card && (list.classList.contains('km-coupon-list') || list.classList.contains('km-coupon-grid'))) list.appendChild(card);
}

function renderExpiry(span: HTMLElement, nowMs: number): boolean {
  const ts = Number(span.dataset.expireTs);
  if (!ts) return false;
  const diff = ts * 1000 - nowMs;
  span.classList.remove('soon', 'expired', 'km-expire--live');
  if (diff <= 0) {
    span.textContent = PL.ended(dm(ts));
    span.classList.add('expired');
    kill(span);
    return false;
  }
  if (diff < 86_400_000) {
    const s = Math.floor(diff / 1000);
    span.textContent = PL.inH(`${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`);
    span.classList.add('soon', 'km-expire--live');
    return true;
  }
  const days = Math.round((Date.parse(ymdFmt.format(new Date(ts * 1000))) - Date.parse(ymdFmt.format(new Date(nowMs)))) / 86_400_000);
  if (days <= 7) {
    span.textContent = days <= 0 ? PL.today : days === 1 ? PL.tomorrow : PL.inDays(days);
    span.classList.add('soon');
  } else span.textContent = PL.until(dm(ts));
  return false;
}

function initExpiry(): void {
  let live = [...document.querySelectorAll<HTMLElement>('.km-expire[data-expire-ts]')].filter((s) => renderExpiry(s, Date.now()));
  if (!live.length) return;
  const visible = new WeakSet<Element>();
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => entries.forEach((en) => (en.isIntersecting ? visible.add(en.target) : visible.delete(en.target))));
    live.forEach((s) => io.observe(s));
  }
  const timer = setInterval(() => {
    const n = Date.now();
    live = live.filter((s) => (!visible.has(s) ? true : renderExpiry(s, n)));
    if (!live.length) clearInterval(timer);
  }, 1000);
  setInterval(() => live.forEach((s) => renderExpiry(s, Date.now())), 60_000);
}

/* 4) FLYER VIEWER ------------------------------------------------------------------- */
function initLightbox(): void {
  const wrap = $('[data-km-lb]');
  if (!wrap) return;
  const links = [...wrap.querySelectorAll<HTMLAnchorElement>('a[data-km-lb-src]')];
  if (!links.length) return;
  let idx = 0;
  const lb = document.createElement('div');
  lb.className = 'km-lb';
  lb.setAttribute('role', 'dialog');
  lb.setAttribute('aria-modal', 'true');
  lb.setAttribute('aria-label', wrap.dataset.kmLbLabel ?? 'Przeglądanie gazetki');
  lb.innerHTML = '<img alt=""><button type="button" class="km-lb-close" aria-label="Zamknij">&times;</button><button type="button" class="km-lb-prev" aria-label="Poprzednia strona">&lsaquo;</button><button type="button" class="km-lb-next" aria-label="Następna strona">&rsaquo;</button><span class="km-lb-count"></span>';
  document.body.appendChild(lb);
  const img = lb.querySelector('img')!;
  const count = lb.querySelector('.km-lb-count')!;
  let back: Element | null = null;
  const show = (i: number) => {
    idx = (i + links.length) % links.length;
    const a = links[idx]!;
    img.src = a.dataset.kmLbSrc!;
    img.alt = a.querySelector('img')?.alt ?? '';
    count.textContent = `${idx + 1} / ${links.length}`;
    new Image().src = links[(idx + 1) % links.length]!.dataset.kmLbSrc!;
  };
  const open = (i: number) => {
    back = document.activeElement;
    show(i);
    lb.classList.add('is-open');
    document.documentElement.classList.add('km-lb-open');
    lb.querySelector<HTMLElement>('.km-lb-close')!.focus();
    history.replaceState(null, '', `#strona-${idx + 1}`);
  };
  const close = () => {
    lb.classList.remove('is-open');
    document.documentElement.classList.remove('km-lb-open');
    (back as HTMLElement | null)?.focus?.();
  };
  links.forEach((a, i) =>
    a.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
      e.preventDefault();
      open(i);
    }),
  );
  lb.querySelector('.km-lb-close')!.addEventListener('click', close);
  lb.querySelector('.km-lb-prev')!.addEventListener('click', () => show(idx - 1));
  lb.querySelector('.km-lb-next')!.addEventListener('click', () => show(idx + 1));
  lb.addEventListener('click', (e) => {
    if (e.target === lb) close();
  });
  document.addEventListener('keydown', (e) => {
    if (!lb.classList.contains('is-open')) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') show(idx + 1);
    else if (e.key === 'ArrowLeft') show(idx - 1);
  });
  let x0: number | null = null;
  lb.addEventListener('touchstart', (e) => (x0 = e.touches[0]!.clientX), { passive: true });
  lb.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0]!.clientX - x0;
    if (Math.abs(dx) > 40) show(idx + (dx < 0 ? 1 : -1));
    x0 = null;
  });
  const m = /^#strona-(\d+)$/.exec(location.hash);
  if (m) open(Number(m[1]) - 1);
}

/* 5) MOBILE HEADER ------------------------------------------------------------------ */
function initHeader(): void {
  const head = $('.km-header');
  if (!head || !matchMedia('(max-width: 900px)').matches) return;
  let last = Math.max(0, scrollY);
  let run = 0;
  let ticking = false;
  addEventListener(
    'scroll',
    () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const y = Math.max(0, scrollY);
        const d = y - last;
        last = y;
        ticking = false;
        if (!d) return;
        if (d > 0 !== run > 0) run = 0;
        run += d;
        if (y < 120 || run < -48) head.classList.remove('km-header--compact');
        else if (run > 24) head.classList.add('km-header--compact');
      });
    },
    { passive: true },
  );
}

/* 6) CONSENT + ANALYTICS (off unless the environment enables it) ---------------------- */
function initConsent(): void {
  const id = document.body.dataset.analytics;
  const bar = $('[data-km-consent-bar]');
  const consent = /(?:^|;\s*)km_consent=([01])/.exec(document.cookie)?.[1];
  // the tag itself is loaded in <head> (public/assets/ga-init.js, Consent Mode v2: storage denied until the visitor agrees)
  const setConsent = (granted: boolean) => {
    const w = window as unknown as { gtag?: (...a: unknown[]) => void };
    if (id && typeof w.gtag === 'function') w.gtag('consent', 'update', { analytics_storage: granted ? 'granted' : 'denied' });
  };
  if (bar && id && consent === undefined) bar.hidden = false;
  document.querySelectorAll<HTMLElement>('[data-km-consent]').forEach((b) =>
    b.addEventListener('click', () => {
      const v = b.dataset.kmConsent === '1' ? '1' : '0';
      document.cookie = `km_consent=${v}; Max-Age=${180 * 86400}; Path=/; SameSite=Lax; Secure`;
      if (bar) bar.hidden = true;
      setConsent(v === '1');
    }),
  );
  document.querySelectorAll<HTMLElement>('[data-km-cookie-settings]').forEach((b) =>
    b.addEventListener('click', () => {
      if (bar) bar.hidden = false;
    }),
  );
}

function initFilter(): void {
  const btns = document.querySelectorAll<HTMLButtonElement>('[data-km-filter]');
  btns.forEach((b) =>
    b.addEventListener('click', () => {
      const f = b.dataset.kmFilter;
      btns.forEach((x) => x.classList.toggle('is-active', x === b));
      document.querySelectorAll<HTMLElement>('.km-coupon-list-item[data-km-kind]').forEach((r) => {
        r.hidden = f !== 'all' && r.dataset.kmKind !== f;
      });
      document.querySelectorAll<HTMLElement>('.km-coupon-group-heading').forEach((h) => {
        const list = h.nextElementSibling;
        h.hidden = !!list && !list.querySelector('.km-coupon-list-item:not([hidden])');
      });
    }),
  );
}

/* QUERY LINKS → STATIC PATH PAGES ---------------------------------------------------- */
/** Old ?kategoria=/?typ=/?strona= URLs (bookmarks, search engines) → the prerendered path page. Same order as freeze.py. */
const QUERY_KEYS = ['kategoria', 'typ', 'strona'];
function queryToPath(): boolean {
  const sp = new URLSearchParams(location.search);
  let tail = '';
  for (const k of QUERY_KEYS) {
    const v = sp.get(k);
    if (v && /^[a-z0-9-]{1,40}$/i.test(v)) tail += `${k}/${v.toLowerCase()}/`;
  }
  if (!tail || !location.pathname.endsWith('/')) return false;
  location.replace(location.pathname + tail + location.hash);
  return true;
}

/* SEARCH PAGE (/szukaj/?q=) ------------------------------------------------------------ */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function initSearchPage(): void {
  const out = document.querySelector<HTMLElement>('[data-km-search-out]');
  if (!out) return;
  const q = (new URLSearchParams(location.search).get('q') ?? '').trim().slice(0, 80);
  const nq = normalize(q);
  if (nq.length < 2) return;
  const input = document.querySelector<HTMLInputElement>('#km-q-search');
  if (input) input.value = q;
  const title = `Wyniki wyszukiwania „${q}”`;
  const h1 = document.querySelector('h1.km-page-title');
  if (h1) h1.textContent = title;
  document.title = document.title.replace(/^[^|–-]*/, `${title} `);
  out.textContent = '';
  out.appendChild(el('p', 'km-search-msg', '…'));
  void loadIndex().then(({ stores, offers }) => {
    const st = matchStores(stores, q, 24);
    if (st.length === 1 && normalize(st[0]!.n) === nq) {
      location.replace(`/sklep/${st[0]!.s}/`);
      return;
    }
    const words = nq.split(' ').filter((w) => w.length >= 2).slice(0, 4);
    const of = words.length ? offers.filter((o) => {
      const hay = normalize(`${o.t} ${o.n}`);
      return words.every((w) => hay.includes(w));
    }).slice(0, 30) : [];
    out.textContent = '';
    if (!st.length && !of.length) {
      const box = el('div', 'km-search-msg');
      box.appendChild(el('p', undefined, `Dla „${q}” nie znaleźliśmy żadnego sklepu ani kuponu.`));
      box.appendChild(el('p', undefined, 'Spróbuj krótszej frazy albo nazwy sklepu bez końcówki (.pl).'));
      out.appendChild(box);
      return;
    }
    const wrap = el('div', 'km-search-results');
    if (st.length) {
      const sec = el('section', 'km-section');
      const head = el('div', 'km-section-header');
      head.appendChild(el('h2', undefined, 'Sklepy'));
      sec.appendChild(head);
      const grid = el('div', 'km-store-grid');
      for (const x of st) {
        const a = el('a', 'km-store-card');
        a.href = `/sklep/${x.s}/`;
        if (x.l) {
          const img = el('img', 'km-logo');
          img.src = x.l;
          img.alt = `${x.n} logo`;
          img.loading = 'lazy';
          img.style.setProperty('--k', '1.5');
          a.appendChild(img);
        } else a.appendChild(el('span', 'km-store-initial', x.n.trim().charAt(0).toUpperCase()));
        const d = el('div');
        d.appendChild(el('div', 'store-name', x.n));
        d.appendChild(el('div', 'store-count', x.c > 0 ? `${x.c} ${plural(x.c, 'kupon', 'kupony', 'kuponów')}` : 'Śledzimy oferty'));
        a.appendChild(d);
        grid.appendChild(a);
      }
      sec.appendChild(grid);
      wrap.appendChild(sec);
    }
    if (of.length) {
      const sec = el('section', 'km-section');
      const head = el('div', 'km-section-header');
      head.appendChild(el('h2', undefined, 'Kupony i promocje'));
      sec.appendChild(head);
      const ul = el('ul', 'km-search-offers');
      for (const o of of) {
        const li = el('li');
        const a = el('a', undefined, o.t);
        a.href = `/sklep/${o.s}/#o-${o.i}`;
        li.appendChild(a);
        li.appendChild(el('small', undefined, ` — ${o.n}`));
        ul.appendChild(li);
      }
      sec.appendChild(ul);
      wrap.appendChild(sec);
    }
    out.appendChild(wrap);
  });
}

function init(): void {
  if (queryToPath()) return;
  initSearchPage();
  initFilter();
  initAutocomplete();
  initModal();
  initStats();
  initExpiry();
  initLightbox();
  initHeader();
  initConsent();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
