#!/usr/bin/env python3
"""Shrinks heavy brand logos: fit into 360×144 px (2× the largest display slot), never upscale, optimised PNG,
palette-quantised (256 colours, alpha kept) when the result is still > 20 KB and stays visually close. Stores each as a new immutable R2 key
and updates brands.logo_key/w/h. Idempotent (an already small logo yields no change).
  python3 -I scripts/optimize-logos.py --target production [--apply]
Env: CLOUDFLARE_EMAIL, CLOUDFLARE_API_KEY; D1/account ids from credentials/.rabatmat-pl-credentials.env."""
import hashlib, io, json, os, sys, time, urllib.request
from PIL import Image, ImageChops, ImageStat

target = sys.argv[sys.argv.index('--target') + 1] if '--target' in sys.argv else 'staging'
apply = '--apply' in sys.argv
if apply and target == 'production' and os.environ.get('KSK_PRODUCTION_APPROVED') != 'yes':
    sys.exit('production needs KSK_PRODUCTION_APPROVED=yes')
env = {}
for line in open('/home/kenny/ai/credentials/.rabatmat-pl-credentials.env'):
    if '=' in line and not line.startswith('#'):
        k, v = line.strip().split('=', 1); env[k] = v.strip('"\'')
ACC = env['CF_ACCOUNT_ID']; DB = env['D1_PRODUCTION_ID'] if target == 'production' else env['D1_STAGING_ID']
BUCKET = 'rabatmat-pl-media' if target == 'production' else 'rabatmat-pl-media-staging'
HDR = {'X-Auth-Email': os.environ['CLOUDFLARE_EMAIL'], 'X-Auth-Key': os.environ['CLOUDFLARE_API_KEY']}
API = f'https://api.cloudflare.com/client/v4/accounts/{ACC}'
MAXW, MAXH = 360, 144

def d1(sql, params=None):
    req = urllib.request.Request(f'{API}/d1/database/{DB}/query', data=json.dumps({'sql': sql, 'params': params or []}).encode(), headers={**HDR, 'Content-Type': 'application/json'})
    r = json.load(urllib.request.urlopen(req, timeout=60))
    if not r.get('success'): raise SystemExit(r)
    return r['result'][0]['results']
def r2_get(key): return urllib.request.urlopen(urllib.request.Request(f'{API}/r2/buckets/{BUCKET}/objects/{key}', headers=HDR), timeout=60).read()
def r2_put(key, data): urllib.request.urlopen(urllib.request.Request(f'{API}/r2/buckets/{BUCKET}/objects/{key}', data=data, method='PUT', headers={**HDR, 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable'}), timeout=60).read()

def png_bytes(img, quant=False):
    buf = io.BytesIO()
    im = img
    if quant: im = img.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    im.save(buf, 'PNG', optimize=True)
    return buf.getvalue()
def close(a, b):
    """mean abs difference of flattened-on-white versions < 6/255"""
    def flat(i):
        bg = Image.new('RGBA', i.size, (255, 255, 255, 255)); bg.alpha_composite(i.convert('RGBA')); return bg.convert('RGB')
    d = ImageChops.difference(flat(a), flat(b)); return sum(ImageStat.Stat(d).mean) / 3 < 6

rows = d1("SELECT id, root_domain, logo_key, logo_w, logo_h FROM brands WHERE logo_key IS NOT NULL")
tot_before = tot_after = changed = 0
for b in rows:
    try:
        raw = r2_get(b['logo_key']); img = Image.open(io.BytesIO(raw)); img.load(); img = img.convert('RGBA')
        w, h = img.size
        scale = min(1.0, MAXW / w, MAXH / h)
        small = img.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS) if scale < 1 else img
        out = png_bytes(small)
        if len(out) > 20_000:
            q = png_bytes(small, True)
            if len(q) < 0.7 * len(out) and close(small, Image.open(io.BytesIO(q)).convert('RGBA')): out = q
        tot_before += len(raw)
        if len(out) >= 0.85 * len(raw) and scale == 1.0:
            tot_after += len(raw); continue            # nothing worth changing
        tot_after += len(out); changed += 1
        print(f"{'→' if apply else '·'} {b['root_domain']}: {w}x{h} {len(raw)//1024} KB → {small.size[0]}x{small.size[1]} {len(out)//1024 or '<1'} KB")
        if apply:
            key = f"logos/o{hashlib.sha256(out).hexdigest()[:12]}-{b['root_domain']}.png"
            r2_put(key, out)
            d1('UPDATE brands SET logo_key = ?, logo_w = ?, logo_h = ?, updated_at = ? WHERE id = ?', [key, small.size[0], small.size[1], int(time.time()), b['id']])
    except Exception as e:
        print(f"! {b['root_domain']}: {e}")
if apply and changed:
    d1("UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = ? WHERE market = 'sk' AND key = 'data_version'", [int(time.time())])
print(f"{'APPLIED' if apply else 'DRY RUN'} {target}: {len(rows)} logos, changed {changed}, total {tot_before//1024} KB → {tot_after//1024} KB")
