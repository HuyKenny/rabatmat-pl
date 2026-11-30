#!/usr/bin/env python3
"""rabatmat.pl: brand logos → WebP, fitted into 360×144 px (2× the largest display slot, never upscaled). Idempotent: a logo that is already
.webp is left alone. For each logo the smaller of lossy (q90) and lossless WebP is kept, but only if it stays visually identical
(mean abs difference on white < 4/255); otherwise the logo is kept as it is. New immutable R2 key + brands.logo_key/logo_w/logo_h updated.
  python3 -I scripts/logos-webp.py [--apply]       (production D1 + R2; auth from CLOUDFLARE_API_TOKEN or CLOUDFLARE_EMAIL + CLOUDFLARE_API_KEY)
Run it after fetch-logos.ts / manual logo uploads (new logos arrive as PNG/JPEG)."""
import hashlib, io, json, os, sys, time, urllib.request
from PIL import Image, ImageChops, ImageStat

apply = '--apply' in sys.argv
env = {}
for line in open('/home/kenny/ai/credentials/.rabatmat-pl-credentials.env'):
    if '=' in line and not line.startswith('#'):
        k, v = line.strip().split('=', 1); env[k] = v.strip('"\'')
ACC, DB, BUCKET = env['CF_ACCOUNT_ID'], env['CF_D1_PRODUCTION_ID'], 'rabatmat-pl-media'
HDR = {'Authorization': f"Bearer {os.environ['CLOUDFLARE_API_TOKEN']}"} if os.environ.get('CLOUDFLARE_API_TOKEN') else {'X-Auth-Email': os.environ['CLOUDFLARE_EMAIL'], 'X-Auth-Key': os.environ['CLOUDFLARE_API_KEY']}
API = f'https://api.cloudflare.com/client/v4/accounts/{ACC}'
MAXW, MAXH = 360, 144

def d1(sql, params=None):
    req = urllib.request.Request(f'{API}/d1/database/{DB}/query', data=json.dumps({'sql': sql, 'params': params or []}).encode(), headers={**HDR, 'Content-Type': 'application/json'})
    r = json.load(urllib.request.urlopen(req, timeout=60))
    if not r.get('success'): raise SystemExit(r)
    return r['result'][0]['results']
def r2_get(key): return urllib.request.urlopen(urllib.request.Request(f'{API}/r2/buckets/{BUCKET}/objects/{key}', headers=HDR), timeout=60).read()
def r2_put(key, data):
    urllib.request.urlopen(urllib.request.Request(f'{API}/r2/buckets/{BUCKET}/objects/{key}', data=data, method='PUT', headers={**HDR, 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=31536000, immutable'}), timeout=60).read()
def flat(i):
    bg = Image.new('RGBA', i.size, (255, 255, 255, 255)); bg.alpha_composite(i.convert('RGBA')); return bg.convert('RGB')
def diff(a, b): return sum(ImageStat.Stat(ImageChops.difference(flat(a), flat(b))).mean) / 3
def webp(img, **kw):
    buf = io.BytesIO(); img.save(buf, 'WEBP', method=6, **kw); return buf.getvalue()

rows = d1("SELECT id, root_domain, logo_key FROM brands WHERE logo_key IS NOT NULL AND logo_key NOT LIKE '%.webp'")
before = after = changed = 0
for b in rows:
    try:
        raw = r2_get(b['logo_key']); img = Image.open(io.BytesIO(raw)); img.load(); img = img.convert('RGBA')
        w, h = img.size; scale = min(1.0, MAXW / w, MAXH / h)
        small = img.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS) if scale < 1 else img
        best = None
        for kw in ({'quality': 90}, {'lossless': True}):
            out = webp(small, **kw)
            if diff(small, Image.open(io.BytesIO(out))) < 4 and (best is None or len(out) < len(best)): best = out
        before += len(raw)
        if best is None or len(best) >= len(raw):
            after += len(raw); print(f"= {b['root_domain']}: kept ({len(raw)//1024} KB)"); continue
        after += len(best); changed += 1
        print(f"{'→' if apply else '·'} {b['root_domain']}: {w}x{h} {len(raw)//1024 or '<1'} KB → {small.size[0]}x{small.size[1]} {len(best)//1024 or '<1'} KB")
        if apply:
            key = f"logos/w{hashlib.sha256(best).hexdigest()[:12]}-{b['root_domain']}.webp"
            r2_put(key, best)
            d1('UPDATE brands SET logo_key = ?, logo_w = ?, logo_h = ?, updated_at = ? WHERE id = ?', [key, small.size[0], small.size[1], int(time.time()), b['id']])
    except Exception as e:
        print(f"! {b['root_domain']}: {e}")
if apply and changed:
    d1("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'pl' AND key = 'data_version'", [int(time.time())])
print(f"{'APPLIED' if apply else 'DRY RUN'}: {len(rows)} logos, changed {changed}, total {before//1024} KB → {after//1024} KB")
