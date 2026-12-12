#!/usr/bin/env python3
"""Technical SEO regression gate for the frozen site (dist-static). Stdlib only.
  python3 scripts/static/seo-audit.py [--out dist-static] [--site https://rabatmat.pl]
Exit 1 on any ERROR (breaks the build before deploy); WARNs are printed but never fail.
ERRORS: wrong <html lang>, missing/duplicate-in-page title|canonical|h1, canonical not absolute/https, og:locale != pl_PL, unparsable JSON-LD,
        noindex page listed in a sitemap, sitemap URL that does not exist, internal link to a page that does not exist, Slovak/Czech words in
        visible text, robots.txt without Sitemap, indexable pages sharing the same <title>.
WARNS:  title/description length, more than one h1, <img> without alt or width/height, canonical that is not the page itself."""
import argparse, datetime, json, re, sys
from collections import defaultdict
from pathlib import Path
from urllib.parse import urlsplit

ap = argparse.ArgumentParser()
ap.add_argument('--out', default='dist-static')
ap.add_argument('--site', default='https://rabatmat.pl')
a = ap.parse_args()
OUT, SITE = Path(a.out), a.site.rstrip('/')
errors, warns = [], []
err = lambda p, m: errors.append(f'{p}: {m}')
warn = lambda p, m: warns.append(f'{p}: {m}')

BAD_WORDS = re.compile(r'\b(obchody|zľavy|zľava|zľavové|kupóny|kupón|zadarmo|ponuky|ponuka|nákup|objednávka|letáky|leták|slevy|sleva|kupóny)\b', re.I)
files = sorted(p for p in OUT.rglob('*.html') if p.name != '404.html' and not str(p.relative_to(OUT)).startswith(('go/', 'api/')))
def url_of(p):
    rel = p.relative_to(OUT).as_posix()
    return '/' if rel == 'index.html' else '/' + rel[:-len('index.html')] if rel.endswith('/index.html') else '/' + rel
def exists(path):
    path = urlsplit(path).path or '/'
    if path.startswith('/go/') or path.startswith('/api/'): return True
    t = OUT / path.lstrip('/')
    return t.is_file() or (t / 'index.html').is_file() or (OUT / 'index.html').is_file() and path == '/'
redirects = set()
rf = OUT / '_redirects'
if rf.exists():
    for l in rf.read_text().splitlines():
        if l.strip() and not l.startswith('#'): redirects.add(l.split()[0])

titles, noindex = defaultdict(list), set()
link_targets = defaultdict(set)
for p in files:
    h = p.read_text(encoding='utf-8', errors='replace'); u = url_of(p); head = h[:h.find('</head>')] if '</head>' in h else h
    robots = re.search(r'<meta name="robots" content="([^"]*)"', head); idx = not (robots and 'noindex' in robots.group(1))
    if not idx: noindex.add(SITE + u)
    if not re.search(r'<html[^>]*\blang="pl"', h[:400]): err(u, 'html lang is not "pl"')
    t = re.search(r'<title>([^<]*)</title>', head)
    if not t or not t.group(1).strip(): err(u, 'missing <title>')
    else:
        tt = t.group(1).strip()
        if idx and (not re.search(r'<link rel="canonical" href="([^"]*)"', head) or re.search(r'<link rel="canonical" href="([^"]*)"', head).group(1) == SITE + u): titles[tt].append(u)   # canonicalised variants are not duplicates
        if not 15 <= len(tt) <= 70: warn(u, f'title length {len(tt)}')
    d = re.search(r'<meta name="description" content="([^"]*)"', head)
    if idx and not d: warn(u, 'missing meta description')
    elif d and not 60 <= len(d.group(1)) <= 175: warn(u, f'description length {len(d.group(1))}')
    c = re.findall(r'<link rel="canonical" href="([^"]*)"', head)
    if idx:
        if len(c) != 1: err(u, f'{len(c)} canonical links')
        elif not c[0].startswith(SITE + '/'): err(u, f'canonical not absolute {SITE}: {c[0]}')
        elif c[0] != SITE + u: warn(u, f'canonical differs from the page: {c[0]}')
    if not re.search(r'<meta property="og:locale" content="pl_PL"', head): err(u, 'og:locale is not pl_PL')
    if idx and not re.search(r'<meta property="og:image" content="https://', head): warn(u, 'missing og:image')
    body = h[h.find('</head>'):]
    h1 = len(re.findall(r'<h1[\s>]', body))
    if h1 == 0: err(u, 'no <h1>')
    elif h1 > 1: warn(u, f'{h1} <h1>')
    for m in re.finditer(r'<script type="application/ld\+json"[^>]*>(.*?)</script>', h, re.S):
        try: json.loads(m.group(1))
        except Exception as e: err(u, f'invalid JSON-LD ({str(e)[:40]})')
    if u.startswith('/sklep/'):   # FAQ answers that promise a time-limited offer lapse silently: flag explicit dates in the past
        MON = {'stycznia': 1, 'lutego': 2, 'marca': 3, 'kwietnia': 4, 'maja': 5, 'czerwca': 6, 'lipca': 7, 'sierpnia': 8, 'września': 9, 'października': 10, 'listopada': 11, 'grudnia': 12}
        for m in re.finditer(r'"acceptedAnswer"[^}]*?"text":\s*"([^"]*)"', h):
            for d, mon, y in re.findall(r'(?:do|ważn\w+ do)\s+(\d{1,2})\.?\s+(' + '|'.join(MON) + r')\s+(20\d\d)', m.group(1)):
                if datetime.date(int(y), MON[mon], int(d)) < datetime.date.today(): warn(u, f'FAQ mentions a passed deadline: {d} {mon} {y}')
    for m in re.finditer(r'<img\b[^>]*>', body):
        tag = m.group(0)
        if ' alt=' not in tag: warn(u, 'img without alt')
        elif not re.search(r'width="\d', tag) or not re.search(r'height="\d', tag): warn(u, 'img without width/height')
    text = re.sub(r'<(script|style)[\s\S]*?</\1>|<[^>]+>', ' ', body)
    w = BAD_WORDS.search(text)
    if w: err(u, f'Slovak/Czech word in visible text: "{w.group(0)}"')
    for m in re.finditer(r'<a\b[^>]*\bhref="(/[^"#]*)"', body): link_targets[urlsplit(m.group(1)).path].add(u)

for t, us in titles.items():
    if len(us) > 1: err(us[0], f'duplicate <title> on {len(us)} indexable pages: {t[:60]}')
broken = {l: s for l, s in link_targets.items() if not exists(l) and l not in redirects and not re.search(r'\.[a-z0-9]{2,5}$', l)}
for l, s in sorted(broken.items())[:30]: err(sorted(s)[0], f'broken internal link {l} (+{len(s) - 1} pages)')

nurl = 0
for sm in sorted(OUT.glob('sitemap*.xml')):
    for loc in re.findall(r'<loc>([^<]+)</loc>', sm.read_text()):
        if sm.name == 'sitemap.xml': continue
        nurl += 1
        if loc in noindex: err(sm.name, f'noindex URL in sitemap: {loc}')
        elif not exists(urlsplit(loc).path): err(sm.name, f'sitemap URL without a page: {loc}')
rb = (OUT / 'robots.txt').read_text() if (OUT / 'robots.txt').exists() else ''
if 'Sitemap:' not in rb: err('robots.txt', 'no Sitemap line')

print(f'seo-audit: {len(files)} pages, {nurl} sitemap URLs, {len(errors)} errors, {len(warns)} warnings')
for m in errors[:40]: print('ERROR', m)
shown = defaultdict(int)
for m in warns:
    k = m.split(': ', 1)[1][:28]
    shown[k] += 1
    if shown[k] <= 3: print('warn ', m)
if any(v > 3 for v in shown.values()): print('warn  (more of the same kinds omitted:', {k: v for k, v in shown.items() if v > 3}, ')')
sys.exit(1 if errors else 0)
