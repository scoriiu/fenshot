"""
The pieces of every diagram font as tiles, for the training boards (generate-print-corpus).

A diagram font holds each piece twice: on a light square and on a dark one, the dark square's hatching drawn into
the glyph and stopping short of the piece. A book set in such a font is those glyphs side by side, so a training
board is too: out/<font>/L_<class>.png and D_<class>.png, 13 classes each (0 empty, then KQRBNPkqrbnp), grey, 128 px.

Also each piece alone, its inside filled white and the rest clear (out/sprites/<font>/wK.png ...), to set on a dark
square drawn another way (flat grey, dots, a denser hatch): a white piece is white inside on any square.
"""
import os, sys, importlib.util
from collections import deque
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("sheet", os.path.join(HERE, "..", "research", "fonts-scratch", "contact_sheet.py"))
sheet = importlib.util.module_from_spec(spec)
sys.argv = [sys.argv[0]]
src = open(spec.origin).read().split("\nSTART = ")[0]
exec(compile(src, spec.origin, "exec"), sheet.__dict__)

def codes(path):
    from fontTools.ttLib import TTFont
    cm = {}
    try:
        for t in TTFont(path, lazy=True)["cmap"].tables:
            try: cm.update(t.cmap)
            except Exception: pass
    except Exception: pass
    return cm

OUT = os.path.join(HERE, "assets")
S, T = 256, 128
FEN = " KQRBNPkqrbnp"
CODES = ["wK", "wQ", "wR", "wB", "wN", "wP", "bK", "bQ", "bR", "bB", "bN", "bP"]

def glyph(font, ch):
    img = Image.new("L", (S * 2, S * 2), 255)
    ImageDraw.Draw(img).text((S // 2, S + S // 2), ch, font=font, fill=0, anchor="ld")
    return img

def sprite(tile):
    """The piece alone from its light-square tile: ink black, inside white, outside clear."""
    w, h = tile.size
    px = tile.load()
    ink = [[px[x, y] < 128 for x in range(w)] for y in range(h)]
    outside = [[False] * w for _ in range(h)]
    todo = deque([(x, y) for x in range(w) for y in (0, h - 1)] + [(x, y) for y in range(h) for x in (0, w - 1)])
    while todo:
        x, y = todo.popleft()
        if x < 0 or y < 0 or x >= w or y >= h or outside[y][x] or ink[y][x]: continue
        outside[y][x] = True
        todo.extend([(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)])
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    o = out.load()
    for y in range(h):
        for x in range(w):
            if not outside[y][x]: o[x, y] = (px[x, y],) * 3 + (255,)
    return out

done = []
for rel, tab in sheet.FONTS:
    path = os.path.join(sheet.ROOT, rel)
    name = os.path.splitext(os.path.basename(rel))[0].lower().replace(" ", "-")
    cm = codes(path)
    symb = any(0xF020 <= c <= 0xF0FF for c in cm)
    try: font = ImageFont.truetype(path, S, encoding="symb" if symb else "unic")
    except Exception as e: print("skip", rel, e); continue
    ch = lambda sq, p: (lambda c: chr(ord(c) + 0xF000) if symb and ord(c) + 0xF000 in cm else c)(tab[(sq, p)])
    # The dark empty square fills the font's square: its box is the tile of every glyph.
    box = glyph(font, ch("B", " ")).point(lambda v: 255 - v).getbbox()
    if not box or box[2] - box[0] < S * 0.6: print("skip", rel, "no dark square", box); continue
    side = max(box[2] - box[0], box[3] - box[1])
    box = (box[0], box[3] - side, box[0] + side, box[3])
    d = os.path.join(OUT, name); os.makedirs(d, exist_ok=True)
    sd = os.path.join(OUT, "sprites", name); os.makedirs(sd, exist_ok=True)
    ok = True
    for i, p in enumerate(FEN):
        for sq, tag in (("W", "L"), ("B", "D")):
            tile = glyph(font, ch(sq, p)).crop(box).resize((T, T), Image.LANCZOS)
            tile.save(os.path.join(d, f"{tag}_{i}.png"))
            if sq == "W" and i > 0:
                if tile.point(lambda v: 255 - v).getbbox() is None: ok = False
                sprite(tile).save(os.path.join(sd, CODES[i - 1] + ".png"))
    done.append(name) if ok else print("empty glyphs in", rel)
print(len(done), "fonts:", " ".join(done))
