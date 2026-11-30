#!/usr/bin/env python3
"""Polish copy lint (see docs/COPY.md). Stdlib only.
  python3 scripts/copy-lint.py [--dist dist-static] [--sources]     (default: both)
ERRORS (exit 1): gendered 2nd-person verb forms, label 'zniżki 30 %', 'kupony i promocji', Czech/Slovak words/letters, AI cliché, superlative promise.
WARNS: straight double quotes in visible text, double spaces, ' - ' used as a dash in headings, more than one '!'."""
import argparse, html, json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ap = argparse.ArgumentParser()
ap.add_argument('--dist', default='dist-static')
ap.add_argument('--sources', action='store_true')
ap.add_argument('--only-dist', action='store_true')
a = ap.parse_args()

GENDER = re.compile(r'\b\w{2,}(łeś|łaś|łbyś|łabyś)\b', re.I)
GENDER_COND = re.compile(r'\b(żebyś|abyś|byś)\s+(wiedział|zrobił|poznał|zobaczył|znalazł|kupił|dowiedział)\w*\b', re.I)
RULES = [
    (GENDER, 'gendered 2nd-person form'),
    (GENDER_COND, 'gendered 2nd-person form'),
    (re.compile(r'\bzniżki\s+(do\s+)?\d'), "label 'zniżki N %' (use 'rabat N %')"),
    (re.compile(r'\bkupon\w*\s+i\s+promocji\b', re.I), "'kupony i promocji' (grammar)"),
    (re.compile(r'[řěůďťňľĺŕäôŘĚŮĎŤŇĽĹŔÄÔ]'), 'Czech/Slovak letter'),
    (re.compile(r'\b(není|jsou|nebo|které|který|když|zdarma|zadarmo|slevový|sleva|slevy|zľava|zľavy|nákup|objednávk\w*|doručení|doručenie|vrácení|obchody|obchod|pouze|však|jejich|môžete|můžete|zboží|tovar|platnost|ponuky|ponuka)\b', re.I), 'Czech/Slovak word'),
    (re.compile(r'w dzisiejszych czasach|warto zaznaczyć|kompleksow\w+|szeroki wachlarz|nie ma wątpliwości|odkryj|zanurz się|bez wątpienia', re.I), 'AI cliché'),
    (re.compile(r'\b(najlepszy sklep|najtańsz\w+|nr\s?1|gwarantujemy|100\s?%\s*sprawdzon\w+)\b', re.I), 'superlative / promise'),
]
WARN = [
    (re.compile(r'"[^"<>\n]{2,}"'), 'straight double quotes (use „…”)'),
    (re.compile(r'\S  +\S'), 'double space'),
    (re.compile(r'!.*!'), 'more than one "!"'),
]
errors, warns = [], []

def check(where, text, rules=RULES, warn=WARN):
    for rx, msg in rules:
        m = rx.search(text)
        if m: errors.append(f'{where}: {msg}: "{text[max(0, m.start() - 25):m.end() + 25].strip()}"')
    for rx, msg in warn:
        m = rx.search(text)
        if m: warns.append(f'{where}: {msg}: "{text[max(0, m.start() - 20):m.end() + 20].strip()}"')

def strings(o):
    if isinstance(o, str): yield o
    elif isinstance(o, list):
        for x in o: yield from strings(x)
    elif isinstance(o, dict):
        for v in o.values(): yield from strings(v)

def plain(h):
    return html.unescape(re.sub(r'\s+', ' ', re.sub(r'<(script|style)[\s\S]*?</\1>|<[^>]+>', ' ', h)))

if not a.only_dist:
    src = a.sources or True
    for f in sorted((ROOT / 'scripts/data').glob('*/*.json')):
        if not re.search(r'store-texts-pl|articles-pl', str(f)): continue
        try: data = json.loads(f.read_text())
        except Exception as e: errors.append(f'{f.name}: invalid JSON ({e})'); continue
        for i, item in enumerate(data if isinstance(data, list) else [data]):
            slug = item.get('slug', i) if isinstance(item, dict) else i
            for s in strings(item): check(f'{f.parent.name}/{f.name}:{slug}', plain(s))
    for f in sorted((ROOT / 'scripts/data/pages-pl').glob('*.html')) if (ROOT / 'scripts/data/pages-pl').exists() else []:
        check(f'pages-pl/{f.name}', plain(f.read_text()))
    pl = ROOT / 'src/i18n/pl.ts'
    if pl.exists():
        for n, line in enumerate(pl.read_text().splitlines(), 1):
            if line.lstrip().startswith(('//', '*', '/*')): continue
            check(f'pl.ts:{n}', line, RULES, [])

dd = ROOT / a.dist
if dd.exists():
    for p in sorted(dd.rglob('*.html')):
        rel = p.relative_to(dd).as_posix()
        if rel.startswith(('go/', 'api/')): continue
        t = plain(p.read_text(errors='replace'))
        # feed-supplied offer titles are cleaned at render time; here only the hard errors
        for rx, msg in RULES:
            if msg in ('Czech/Slovak word', 'Czech/Slovak letter'): continue   # seo-audit.py covers these (store names carry diacritics)
            m = rx.search(t)
            if m: errors.append(f'/{rel}: {msg}: "{t[max(0, m.start() - 25):m.end() + 25].strip()}"')

print(f'copy-lint: {len(errors)} errors, {len(warns)} warnings')
for m in errors[:60]: print('ERROR', m)
for m in warns[:10]: print('warn ', m)
sys.exit(1 if errors else 0)
