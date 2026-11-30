#!/usr/bin/env python3
"""rabatmat.pl — weekly Search Console report (read-only, service account like scripts/uverko/gsc.py).

    python3 scripts/gsc-weekly.py [--days 28]   →  /home/kenny/ai/reports/rabatmat-pl/gsc-YYYY-MM-DD.md

Totals, clicks/impressions by page type, queries in the top 10 with no clicks (snippet problem), and URL Inspection
of the brands we most want indexed.
"""
import argparse, datetime, importlib.util, os, urllib.parse
import requests

spec = importlib.util.spec_from_file_location('g', '/home/kenny/ai/scripts/uverko/gsc.py')
g = importlib.util.module_from_spec(spec); spec.loader.exec_module(g)
SITE = 'sc-domain:rabatmat.pl'
BRANDS = 'alza notino decathlon about-you temu allegro jysk dr-max eobuv zalando reserved sinsay bistro 4home etabletka nay grizly hebe ikea mobelix answear gymbeam bonprix douglas footshop'.split()

ap = argparse.ArgumentParser(); ap.add_argument('--days', type=int, default=28); a = ap.parse_args()
H = {'Authorization': 'Bearer ' + g.token()}
U = 'https://www.googleapis.com/webmasters/v3/sites/' + urllib.parse.quote(SITE, safe='')
end = datetime.date.today() - datetime.timedelta(days=2)  # GSC data settles ~2 days
start = end - datetime.timedelta(days=a.days - 1)

def q(dims, n=1000):
    r = requests.post(U + '/searchAnalytics/query', headers=H, json={'startDate': str(start), 'endDate': str(end), 'dimensions': dims, 'rowLimit': n}, timeout=60)
    r.raise_for_status(); return r.json().get('rows', [])

def kind(url):
    p = urllib.parse.urlparse(url).path
    for pre, k in (('/sklep/', 'obchod'), ('/letak', 'letáky'), ('/kategoria/', 'kategória'), ('/black-friday', 'black friday')):
        if p.startswith(pre): return k
    return 'domov' if p == '/' else 'ostatné'

tot = (q([]) or [{'clicks': 0, 'impressions': 0, 'position': 0}])[0]
by = {}
for r in q(['page']):
    k = kind(r['keys'][0]); c, i = by.get(k, (0, 0)); by[k] = (c + r['clicks'], i + r['impressions'])
zero = sorted([r for r in q(['query']) if r['position'] <= 10 and r['clicks'] == 0 and r['impressions'] >= 10], key=lambda r: -r['impressions'])[:25]
insp = []
for b in BRANDS:
    u = f'https://rabatmat.pl/sklep/{b}/'
    r = requests.post('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', headers=H, json={'inspectionUrl': u, 'siteUrl': SITE}, timeout=60).json()
    insp.append((b, r.get('inspectionResult', {}).get('indexStatusResult', {}).get('coverageState', r.get('error', {}).get('message', '?'))))

out = [f'# rabatmat.pl — GSC {start} až {end}', '', f"**{tot['clicks']} kliknutí, {tot['impressions']} zobrazení, CTR {tot['clicks'] / max(tot['impressions'], 1):.1%}, priem. pozícia {tot.get('position', 0):.1f}**", '',
       '## Podľa typu stránky', '| typ | kliky | zobrazenia | CTR |', '|---|---|---|---|']
out += [f'| {k} | {c} | {i} | {c / max(i, 1):.1%} |' for k, (c, i) in sorted(by.items(), key=lambda x: -x[1][1])]
out += ['', '## Top 10 bez kliknutia (oprav snippet)', '| dopyt | zobrazenia | pozícia |', '|---|---|---|']
out += [f"| {r['keys'][0]} | {r['impressions']} | {r['position']:.1f} |" for r in zero]
out += ['', '## Indexácia hlavných značiek', '| obchod | stav |', '|---|---|'] + [f'| {b} | {s} |' for b, s in insp]
indexed = sum(1 for _, s in insp if s.startswith('Submitted and indexed') or s.startswith('Indexed'))
out += ['', f'Indexovaných {indexed}/{len(insp)}.']
os.makedirs('/home/kenny/ai/reports/rabatmat-pl', exist_ok=True)
path = f'/home/kenny/ai/reports/rabatmat-pl/gsc-{datetime.date.today()}.md'
open(path, 'w').write('\n'.join(out) + '\n')
print(path); print('\n'.join(out[:3])); print(f'indexed {indexed}/{len(insp)}')
