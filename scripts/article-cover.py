#!/usr/bin/env python3
"""Pexels cover photos for Magazyn articles. Phase `fetch`: download 1200px WebP candidates to tmp/covers/<slug>-<n>.webp
and write tmp/covers/meta.json (photographer, url). Phase `pick` is done by the caller (see apply-articles.ts)."""
import json, glob, os, io, sys, urllib.request, urllib.parse
from PIL import Image
KEY = [l.split('=', 1)[1].strip().strip('"\'') for l in open('/home/kenny/ai/credentials/.alkoholicky-credentials.env') if l.startswith('PEXELS_API_KEY=')][0]
OUT = 'tmp/covers'; os.makedirs(OUT, exist_ok=True)
meta = {}
for f in sorted(glob.glob('scripts/data/articles-pl/*.json')):
    if len(sys.argv) > 1 and not f.endswith(sys.argv[1]): continue
    for a in json.load(open(f)):
        q = urllib.parse.quote(a['cover_query'])
        req = urllib.request.Request(f'https://api.pexels.com/v1/search?query={q}&per_page=4&orientation=landscape&size=large', headers={'Authorization': KEY, 'User-Agent': 'rabatmat-pl'})
        res = json.load(urllib.request.urlopen(req, timeout=30))
        for i, p in enumerate(res.get('photos', [])):
            data = urllib.request.urlopen(urllib.request.Request(p['src']['large'], headers={'User-Agent': 'rabatmat-pl'}), timeout=60).read()
            im = Image.open(io.BytesIO(data)).convert('RGB'); im.thumbnail((1200, 1200))
            fn = f"{OUT}/{a['slug']}-{i}.webp"; im.save(fn, 'WEBP', quality=80)
            meta[f"{a['slug']}-{i}"] = {'photographer': p['photographer'], 'url': p['url'], 'w': im.width, 'h': im.height, 'alt': p.get('alt', '')}
json.dump(meta, open(f'{OUT}/meta.json', 'w'), indent=1, ensure_ascii=False)
print(len(meta), 'candidates')
