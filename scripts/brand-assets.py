#!/usr/bin/env python3
"""Regenerates the Rabatmat brand files from the site font (Bricolage, 800) and the ticket mark of the Kuponmat family:
public/assets/logo.svg (mark + outlined wordmark "Rabatmat"), the favicon label and public/assets/og-rabatmat.png (1200×630, Polish).
  python3 -I scripts/brand-assets.py            (needs fonttools + brotli + pillow + cairosvg)"""
import io, re, sys
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from PIL import Image, ImageDraw, ImageFont
import cairosvg

ROOT = Path(__file__).resolve().parent.parent
PUB = ROOT / 'public'
font = TTFont(PUB / 'fonts/bricolage-km.woff2')
gs, cmap, hmtx, upm = font.getGlyphSet(), font.getBestCmap(), font['hmtx'], font['head'].unitsPerEm
ASC = font['OS/2'].sxHeight if hasattr(font['OS/2'], 'sxHeight') else 500

def outline(text, size, x0=0.0, y0=0.0, tracking=0.0):
    """SVG path data for `text` at font size `size` (px), baseline at y0, starting at x0. Returns (d, width)."""
    k = size / upm; x = x0; pen = SVGPathPen(gs)
    for ch in text:
        g = cmap[ord(ch)]
        gs[g].draw(TransformPen(pen, (k, 0, 0, -k, x, y0)))
        x += hmtx[g][0] * k + tracking
    return pen.getCommands(), x - x0

# ---------- logo.svg: reuse the ticket mark group of the old logo, new wordmark ----------
old = (PUB / 'assets/logo.svg').read_text()
mark = re.search(r'<g transform="rotate\(-8 24\.0 24\.0\)">.*?</g>', old, re.S)
if mark is None: sys.exit('ticket mark not found in the current logo.svg (already regenerated?)')
mark = mark.group(0)
BASE, SIZE = 38.0, 33.5          # baseline y and font size → ascender ≈ 24 px like the old wordmark
d, w = outline('Rabatmat', SIZE, 57.6, BASE, tracking=-0.6)
W = round(57.6 + w + 3)
svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} 50" width="{W}" height="50" role="img" aria-label="Rabatmat"><title>Rabatmat</title>'
       f'{mark}<path d="{d}" fill="#1A1A1A"/></svg>')
(PUB / 'assets/logo.svg').write_text(svg)

# ---------- favicon label (the mark itself stays: ticket with %) ----------
fav = (PUB / 'favicon.svg').read_text().replace('aria-label="KupónMat"><title>KupónMat</title>', 'aria-label="Rabatmat"><title>Rabatmat</title>')
(PUB / 'favicon.svg').write_text(fav)

# ---------- og-default.png ----------
W_, H_ = 1200, 630
BG, INK, YELLOW = (255, 248, 238), (26, 26, 26), (255, 216, 79)
im = Image.new('RGB', (W_, H_), INK); dr = ImageDraw.Draw(im); dr.rectangle([14, 14, W_ - 15, H_ - 15], fill=BG)
logo = Image.open(io.BytesIO(cairosvg.svg2png(bytestring=svg.encode(), output_height=96))).convert('RGBA')
im.paste(logo, (104, 118), logo)
def pil_font(px, wght):
    f = ImageFont.truetype(str(ROOT / 'tmp/bricolage-km.ttf'), px)
    try: f.set_variation_by_axes([wght])
    except Exception: pass
    return f
tt = TTFont(PUB / 'fonts/bricolage-km.woff2'); tt.flavor = None; (ROOT / 'tmp').mkdir(exist_ok=True); tt.save(ROOT / 'tmp/bricolage-km.ttf')
big, small = pil_font(104, 800), pil_font(33, 500)
x, y = 104, 270
dr.text((x, y), 'Kody', font=big, fill=INK)
w1 = dr.textlength('Kody ', font=big); w2 = dr.textlength('rabatowe', font=big)
bb = big.getbbox('rabatowe'); dr.rectangle([x + w1 - 14, y + 18, x + w1 + w2 + 14, y + 138], fill=YELLOW)
dr.text((x + w1, y), 'rabatowe', font=big, fill=INK)
dr.text((x, y + 118), 'i kupony', font=big, fill=INK)
dr.text((x, 540), 'Aktualne promocje polskich sklepów w jednym miejscu', font=small, fill=(70, 70, 70))
im.save(PUB / 'assets/og-rabatmat.png', optimize=True)
print('logo.svg', W, 'x 50 |', 'og-rabatmat.png', (PUB / 'assets/og-rabatmat.png').stat().st_size // 1024, 'KB')
