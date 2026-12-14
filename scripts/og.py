# Renders site/public/og.png (1200×630 social card) with the same fonts and palette as the video.
# python3 scripts/og.py   (needs Pillow and fontTools)
import io, random
from pathlib import Path
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).resolve().parent.parent
def font(name, size, wght=None):
    f = TTFont(root / "src/web/fonts" / name)
    f.flavor = None
    buf = io.BytesIO(); f.save(buf); buf.seek(0)
    ft = ImageFont.truetype(buf, size)
    if wght: 
        try: ft.set_variation_by_axes([wght])
        except Exception: pass
    return ft

W, H = 1200, 630
img = Image.new("RGB", (W, H), "#000")
d = ImageDraw.Draw(img)
pixel = lambda s: font("GeistPixel-Square.woff2", s)
sans = lambda s, w=450: font("Geist-Variable.woff2", s, w)
ACC = ["#ff6b35", "#c6f432", "#38d9ff", "#ff5cd6", "#a78bff", "#ffd23f"]

# dot grid like the video background
for y in range(18, H, 36):
    for x in range(18, W, 36):
        d.rectangle([x, y, x + 1, y + 1], fill="#141414")

d.text((80, 64), "yearin.ai", font=pixel(48), fill="#ffffff")
d.text((76, 158), "Your year", font=pixel(102), fill="#ffffff")
d.text((76, 257), "in AI.", font=pixel(102), fill="#c6f432")
d.text((80, 385), "Discover how AI shaped your 2026.", font=sans(32), fill="#bcbcbc")
d.rectangle([80, 470, 488, 558], outline="#ffffff", width=2)
d.text((108, 486), "$", font=pixel(46), fill="#5c5c5c")
d.text((150, 486), "npx yearin.ai", font=pixel(46), fill="#ffffff")

# a year of activity in the accent colors (made up, deterministic)
random.seed(7)
cell, gap, cols, rows = 20, 5, 18, 7
x0, y0 = W - 80 - cols * (cell + gap) + gap, 202
def shade(hexc, t):
    r, g, b = int(hexc[1:3], 16), int(hexc[3:5], 16), int(hexc[5:7], 16)
    f = lambda v: int(20 + (v - 20) * t)
    return (f(r), f(g), f(b))
for c in range(cols):
    acc = ACC[(c // 3) % len(ACC)]
    for r in range(rows):
        v = random.random() * (0.4 + c / cols)
        col = "#161616" if v < 0.25 else shade(acc, 0.3 + min(v, 1) * 0.7)
        x, y = x0 + c * (cell + gap), y0 + r * (cell + gap)
        d.rectangle([x, y, x + cell - 1, y + cell - 1], fill=col)
d.text((x0, y0 + rows * (cell + gap) + 18), "Tokens · models · streaks · a video to share", font=sans(21), fill="#8f8f8f")

out = root / "site/public/og.png"
img.save(out, optimize=True)
print(out, out.stat().st_size, "bytes")
