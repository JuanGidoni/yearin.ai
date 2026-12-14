# Rasterize Geist Pixel's 38-unit square grid into row masks for the Worker's PNG renderer.
# python3 scripts/card-font.py (fonttools + brotli)
import json
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.pens.pointInsidePen import PointInsidePen

root = Path(__file__).resolve().parent.parent
font = TTFont(root / 'src/web/fonts/GeistPixel-Square.woff2')
glyphs = font.getGlyphSet()
atlas = {}
for char in ' ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,-%':
    glyph = glyphs[font.getBestCmap()[ord(char)]]
    width = round(glyph.width / 38)
    rows = []
    for y in range(19, -6, -1):
        row = 0
        for x in range(width):
            pen = PointInsidePen(glyphs, (38*x + 19, 38*y - 19))
            glyph.draw(pen)
            if pen.getResult():
                row |= 1 << x
        rows.append(row)
    atlas[char] = [width, *rows]
(root / 'worker/card-font.json').write_text(json.dumps(atlas, indent=None, separators=(',', ':')) + '\n')
