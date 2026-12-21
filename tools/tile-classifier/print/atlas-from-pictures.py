"""
One book's pieces as tiles, from four screenshots of its diagrams (Silman's The Amateur's Mind, whose dark squares
are a grey texture no font here has): each diagram's position is known (the Lichess study of the book), so every
square is cut out and named. A piece the four show on one colour of square only is lifted off it and set on the
other's empty square. The book's other diagrams are kept out of training, as tests.
Out: .tmp/print/assets/pub-amateur/{L,D}_<class>.png
"""
import os
from collections import deque
from PIL import Image

LABELS = "1KQRBNPkqrbnp"
SHOTS = [
    ("amateurs_mind1.png", (492, 170, 992, 670), "rn2k2r/pppbqpb1/4p1pp/4P3/8/2NB1N2/PPP2PPP/R2Q1RK1"),
    ("amateurs_mind2.png", (268, 196, 812, 724), "8/8/8/6p1/3n1pP1/2pPpP2/k1P1P3/3K1B2"),
    ("amateurs_mind3.png", (152, 128, 584, 560), "8/7P/k5P1/5P2/4P3/p2P4/1b6/6KN"),
    ("amateurs_mind4.png", (192, 234, 619, 661), "8/8/3p4/2pP4/1pP5/1pn5/2n5/8"),
]
OUT = ".tmp/print/assets/pub-amateur"
os.makedirs(OUT, exist_ok=True)
T = 128

def cells(p):
    out = []
    for rank in p.split("/"):
        for c in rank: out += ["1"] * int(c) if c.isdigit() else [c]
    return out

best = {}
for name, (x0, y0, x1, y1), placement in SHOTS:
    im = Image.open(f".tmp/reports/{name}").convert("L")
    sq = (x1 - x0) / 8
    for j, c in enumerate(cells(placement)):
        r, f = divmod(j, 8)
        key = ("D" if (r + f) % 2 else "L", LABELS.index(c))
        if key in best and best[key][0] >= sq: continue
        tile = im.crop((round(x0 + f * sq), round(y0 + r * sq), round(x0 + (f + 1) * sq), round(y0 + (r + 1) * sq))).resize((T, T), Image.LANCZOS)
        best[key] = (sq, tile)

def lifted(tile, black):
    """The piece alone: a black piece is its dark pixels; a white one its ink and all the ink encloses, white."""
    w, h = tile.size
    px = tile.load()
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    o = out.load()
    if black:
        for y in range(h):
            for x in range(w):
                if px[x, y] < 105: o[x, y] = (px[x, y],) * 3 + (255,)
        return out
    ink = [[px[x, y] < 150 for x in range(w)] for y in range(h)]
    outside = [[False] * w for _ in range(h)]
    todo = deque([(x, y) for x in range(w) for y in (0, h - 1)] + [(x, y) for y in range(h) for x in (0, w - 1)])
    while todo:
        x, y = todo.popleft()
        if x < 0 or y < 0 or x >= w or y >= h or outside[y][x] or ink[y][x]: continue
        outside[y][x] = True
        todo.extend([(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)])
    for y in range(h):
        for x in range(w):
            if not outside[y][x]: o[x, y] = (px[x, y],) * 3 + (255,)
    return out

made = []
for i in range(1, 13):
    black = i >= 7
    for sq, other in (("L", "D"), ("D", "L")):
        if (sq, i) in best: continue
        if (other, i) not in best: print("no picture of", LABELS[i]); continue
        # A white piece is lifted off a light square only (on the grey its outline cannot be told from the square).
        if not black and other == "D": print("white", LABELS[i], "is shown on dark squares only"); continue
        piece = lifted(best[(other, i)][1], black)
        board = best[(sq, 0)][1].convert("RGBA")
        board.alpha_composite(piece)
        best[(sq, i)] = (0, board.convert("L"))
        made.append(sq + ":" + LABELS[i])
for (sq, i), (_, tile) in best.items(): tile.save(f"{OUT}/{sq}_{i}.png")
print(len(best), "tiles; made by lifting:", " ".join(made) or "none")
sheet = Image.new("L", (13 * 80, 160), 255)
for (sq, i), (_, tile) in best.items(): sheet.paste(tile.resize((80, 80)), (i * 80, 0 if sq == "L" else 80))
sheet.save(".tmp/shots/amateur-atlas.png")
