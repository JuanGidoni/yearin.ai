# Builds the subset fonts in src/web/fonts and their CSS, src/web/fonts.css, from the `geist` package
# (the site, the recap pages and the video use them).
#   python3 scripts/fonts.py        (needs fontTools and brotli: pip install fonttools brotli)
# · two files per font, split by unicode-range: the core (ASCII and the punctuation the pages use), which
#   every page needs, and the rest of Latin-1, which browsers only fetch for text that has it (accents
#   in country and project names)
# · Geist (variable) narrowed to the weights actually used, 400–560
# · no hinting (modern renderers ignore it; pixel outlines don't need it), only the OpenType features in use
# · metric-matched local fallbacks, so text keeps its size and line breaks while the real fonts arrive
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

root = Path(__file__).resolve().parent.parent
src = root / "node_modules/geist/dist/fonts"
out = root / "src/web/fonts"

PUNCT = [
    0xA0, 0xB7, 0xD7,  # nbsp · ×
    0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x2032,  # – — ‘ ’ “ ” • … ′
    0x2190, 0x2191, 0x2192, 0x2193, 0x2197, 0x2248, 0x2212, 0x20AC, 0x2122,  # ← ↑ → ↓ ↗ ≈ − € ™
]
CORE = sorted(set(range(0x20, 0x7F)) | set(PUNCT))
EXT = [c for c in range(0xA1, 0x100) if c not in CORE]
# kern and liga are on by default; the pages turn on tnum. Nothing else is used (no case, fractions, sets).
FEATURES = ["kern", "liga", "tnum"]

# size-adjust of each fallback: Geist's width over the fallback's, measured in Chromium on the text of the
# landing, privacy, rankings and a recap page (weighted by characters). Ascent and descent follow from it.
FALLBACKS = {
    "Geist Fallback": [
        ("100 499", ["Arial", "ArialMT", "Liberation Sans", "LiberationSans", "Arimo"], 102.3),  # macOS, iOS, Windows; Linux (same metrics)
        ("500 900", ["Arial Bold", "Arial-BoldMT", "Liberation Sans Bold", "LiberationSans-Bold", "Arimo Bold", "Arimo-Bold"], 97.3),
    ],
    "Geist Fallback Roboto": [  # Android has no Arial
        ("100 499", ["Roboto", "Roboto-Regular"], 102.85),
        ("500 900", ["Roboto Medium", "Roboto-Medium"], 104.3),
    ],
    "Geist Pixel Fallback": [
        (None, ["Courier New", "CourierNewPSMT", "Liberation Mono", "LiberationMono", "Cousine"], 85.0),
    ],
}
STACKS = {
    "--sans": 'Geist, "Geist Fallback", "Geist Fallback Roboto", ui-sans-serif, system-ui, sans-serif',
    "--pixel": '"Geist Pixel", "Geist Pixel Fallback", ui-monospace, monospace',
}


def ranges(codes):
    """U+20-7E,U+A0,… for a sorted list of code points"""
    parts, start = [], None
    for i, c in enumerate(codes):
        if start is None:
            start = c
        if i + 1 == len(codes) or codes[i + 1] != c + 1:
            parts.append(f"U+{start:X}" + (f"-{c:X}" if c != start else ""))
            start = None
    return ",".join(parts)


def build(name, dst, unicodes, axes=None):
    font = TTFont(src / name)
    o = subset.Options()
    o.layout_features = FEATURES
    o.hinting = False
    o.desubroutinize = True
    o.name_IDs = [1, 2, 3, 4, 6]
    o.name_languages = [0x409]
    o.notdef_outline = True
    o.drop_tables += ["DSIG", "meta"]
    s = subset.Subsetter(o)
    s.populate(unicodes=unicodes)
    s.subset(font)
    if axes:
        # narrow the weight axis after subsetting (fewer glyph variations to rewrite)
        font = instancer.instantiateVariableFont(font, axes)
    font.flavor = "woff2"
    font.save(out / dst)
    print(f"{dst}: {(out / dst).stat().st_size:,} bytes")
    return font


faces = []
for family, name, file, axes, weight in [
    ("Geist Pixel", "geist-pixel/GeistPixel-Square.woff2", "GeistPixel-Square", None, None),
    ("Geist", "geist-sans/Geist-Variable.woff2", "Geist-Variable", {"wght": (400, 560)}, "400 560"),
]:
    for suffix, codes in [("", CORE), ("-ext", EXT)]:
        font = build(name, f"{file}{suffix}.woff2", codes, axes)
        w = f"font-weight:{weight};" if weight else ""
        faces.append(f'@font-face{{font-family:"{family}";src:url(/fonts/{file}{suffix}.woff2) format("woff2");{w}font-display:swap;unicode-range:{ranges(codes)}}}')
    # both families share their vertical metrics; the fallbacks take them from here
    upm, ascent, descent = font["head"].unitsPerEm, font["hhea"].ascent, -font["hhea"].descent
    for fallback, rules in FALLBACKS.items():
        if (fallback == "Geist Pixel Fallback") != (family == "Geist Pixel"):
            continue
        for weights, names, size in rules:
            local = ",".join(f'local("{n}")' for n in names)
            w = f"font-weight:{weights};" if weights else ""
            k = size / 100
            faces.append(f'@font-face{{font-family:"{fallback}";src:{local};{w}size-adjust:{size}%;'
                         f"ascent-override:{ascent / upm / k * 100:.2f}%;descent-override:{descent / upm / k * 100:.2f}%;line-gap-override:0%}}")

css = "/* Generated by scripts/fonts.py: every page's fonts and font stacks. Do not edit by hand. */\n"
css += "\n".join(faces) + "\n:root{" + ";".join(f"{k}:{v}" for k, v in STACKS.items()) + "}\n"
(root / "src/web/fonts.css").write_text(css)
print("fonts.css written")
