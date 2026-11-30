#!/usr/bin/env python3
"""Trims empty margins (transparent or solid background colour) around every brand logo so the equal-area sizing in the CSS (--k = sqrt(w/h))
gives all logos a similar visual weight. Re-uploads the trimmed PNG under a new immutable key and updates brands.logo_key/w/h.
Idempotent (a trimmed logo yields no further change). Run:  python3 -I scripts/trim-logos.py --target production [--apply]
Credentials come from the environment (CLOUDFLARE_EMAIL, CLOUDFLARE_API_KEY, CLOUDFLARE_ACCOUNT_ID), the D1 id from credentials/.rabatmat-pl-credentials.env."""
import hashlib, io, json, os, sys, time, urllib.request
from PIL import Image, ImageChops

target = sys.argv[sys.argv.index('--target') + 1] if '--target' in sys.argv else 'staging'
apply = '--apply' in sys.argv
if apply and target == 'production' and os.environ.get('KSK_PRODUCTION_APPROVED') != 'yes':
    sys.exit('production needs KSK_PRODUCTION_APPROVED=yes')
env = {}
for line in open('/home/kenny/ai/credentials/.rabatmat-pl-credentials.env'):
    if '=' in line and not line.startswith('#'):
        k, v = line.strip().split('=', 1); env[k] = v.strip('"\'')
ACC = os.environ.get('CLOUDFLARE_ACCOUNT_ID') or env['CF_ACCOUNT_ID']
DB = env['D1_PRODUCTION_ID'] if target == 'production' else env['D1_STAGING_ID']
BUCKET = 'rabatmat-pl-media' if target == 'production' else 'rabatmat-pl-media-staging'
HDR = {'X-Auth-Email': os.environ['CLOUDFLARE_EMAIL'], 'X-Auth-Key': os.environ['CLOUDFLARE_API_KEY']}
API = f'https://api.cloudflare.com/client/v4/accounts/{ACC}'

def d1(sql, params=None):
    req = urllib.request.Request(f'{API}/d1/database/{DB}/query', data=json.dumps({'sql': sql, 'params': params or []}).encode(), headers={**HDR, 'Content-Type': 'application/json'})
    r = json.load(urllib.request.urlopen(req, timeout=60))
    if not r.get('success'): raise SystemExit(r)
    return r['result'][0]['results']

def r2_get(key):
    req = urllib.request.Request(f'{API}/r2/buckets/{BUCKET}/objects/{key}', headers=HDR)
    return urllib.request.urlopen(req, timeout=60).read()

def r2_put(key, data):
    req = urllib.request.Request(f'{API}/r2/buckets/{BUCKET}/objects/{key}', data=data, method='PUT', headers={**HDR, 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable'})
    urllib.request.urlopen(req, timeout=60).read()

def trim(img):
    img = img.convert('RGBA')
    w, h = img.size
    alpha = img.getchannel('A')
    if alpha.getextrema()[0] < 250:          # real transparency: trim on alpha
        mask = alpha.point(lambda a: 255 if a > 12 else 0)
    else:                                     # opaque: trim solid background taken from the corners
        px = [img.getpixel(p) for p in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1))]
        bg = max(set(px), key=px.count)
        diff = ImageChops.difference(img.convert('RGB'), Image.new('RGB', img.size, bg[:3])).convert('L')
        mask = diff.point(lambda d: 255 if d > 28 else 0)
    box = mask.getbbox()
    if not box: return None
    l, t, r, b = box
    pad = max(2, round(0.03 * max(r - l, b - t)))
    box = (max(0, l - pad), max(0, t - pad), min(w, r + pad), min(h, b + pad))
    if (box[2] - box[0]) * (box[3] - box[1]) > 0.9 * w * h: return None   # < 10 % margin: leave as is
    out = img.crop(box)
    if out.width < 24 or out.height < 12: return None
    return out

rows = d1("SELECT id, root_domain, logo_key, logo_w, logo_h FROM brands WHERE logo_key IS NOT NULL")
changed = skipped = failed = 0
for b in rows:
    try:
        data = r2_get(b['logo_key'])
        img = Image.open(io.BytesIO(data)); img.load()
        out = trim(img)
        if out is None: skipped += 1; continue
        buf = io.BytesIO(); out.save(buf, 'PNG', optimize=True); png = buf.getvalue()
        key = f"logos/t{hashlib.sha256(png).hexdigest()[:12]}-{b['root_domain']}.png"
        print(f"{'→' if apply else '·'} {b['root_domain']}: {img.size[0]}x{img.size[1]} → {out.size[0]}x{out.size[1]}")
        if apply:
            r2_put(key, png)
            d1('UPDATE brands SET logo_key = ?, logo_w = ?, logo_h = ?, updated_at = ? WHERE id = ?', [key, out.size[0], out.size[1], int(time.time()), b['id']])
        changed += 1
    except Exception as e:
        failed += 1; print(f"! {b['root_domain']}: {e}")
if apply and changed:
    d1("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'sk' AND key = 'data_version'", [int(time.time())])
print(f"{'APPLIED' if apply else 'DRY RUN'} {target}: {len(rows)} logos, trimmed {changed}, unchanged {skipped}, failed {failed}")
