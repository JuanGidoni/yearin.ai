# Builds the subset fonts in src/web/fonts from the `geist` package (both pages and the video use them).
#   python3 scripts/fonts.py        (needs fontTools and brotli: pip install fonttools brotli)
# · only the characters the site, the stats page and the video can show (Latin + common punctuation)
# · Geist (variable) narrowed to the weights actually used, 400–560
# · no hinting (modern renderers ignore it; pixel outlines don't need it), only the OpenType features in use
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

root = Path(__file__).resolve().parent.parent
src = root / "node_modules/geist/dist/fonts"
out = root / "src/web/fonts"

UNICODES = list(range(0x20, 0x7F)) + list(range(0xA0, 0x100)) + [
    0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x2032,  # – — ‘ ’ “ ” • … ′
    0x2190, 0x2191, 0x2192, 0x2193, 0x2248, 0x2212, 0x20AC, 0x2122,  # ← ↑ → ↓ ≈ − € ™
]

def build(name, dst, axes=None):
    font = TTFont(src / name)
    o = subset.Options()
    o.layout_features = ["kern", "liga", "calt", "tnum", "case", "ccmp", "locl", "mark", "mkmk"]
    o.hinting = False
    o.desubroutinize = True
    o.name_IDs = [1, 2, 3, 4, 6]
    o.name_languages = [0x409]
    o.notdef_outline = True
    o.drop_tables += ["DSIG", "meta"]
    s = subset.Subsetter(o)
    s.populate(unicodes=UNICODES)
    s.subset(font)
    if axes:
        # narrow the weight axis after subsetting (fewer glyph variations to rewrite)
        font = instancer.instantiateVariableFont(font, axes)
    font.flavor = "woff2"
    font.save(out / dst)
    print(f"{dst}: {(out / dst).stat().st_size:,} bytes")

build("geist-pixel/GeistPixel-Square.woff2", "GeistPixel-Square.woff2")
build("geist-sans/Geist-Variable.woff2", "Geist-Variable.woff2", {"wght": (400, 560)})
