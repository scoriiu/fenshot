/**
 * Training boards that look like printed chess books, for the tile classifier (beside generate-corpus.ts, which
 * draws sites' boards and one kind of hatched print).
 *
 *   npx tsx tools/tile-classifier/print/generate-print-corpus.ts --boards 8000 --out .tmp/print/corpus [--seed 7] [--preview 12]
 *
 * Two ways a book's diagram is made, both drawn here:
 *  - set in a diagram font: every square is the font's own glyph, the dark square's hatching inside it and stopping
 *    short of the piece (render_tiles.py makes the glyphs into tiles);
 *  - pieces on a board drawn another way: a flat grey, a dot screen (how a grey prints), a hatch of any density
 *    and angle, a cross-hatch, a coarse texture. A piece is white inside on any of them.
 * Then what print and a scan do to it: paper that is not white, ink that spread or thinned, a page a little
 * turned, few pixels to a square, blur, JPEG.
 *
 * Tiles are cut by the package's own functions, as the recognizer cuts them. Output as generate-corpus.ts:
 * shard-NNN.bin (u8 tiles, 64*1024 bytes a board), shard-NNN.labels, meta.json.
 */
import { mkdir, readdir, writeFile } from "fs/promises";
import { existsSync } from "fs";
import { join } from "path";
import sharp from "sharp";
import { Chess } from "chess.js";
import { rgbaToGray, extractBoardImage, boardToTiles } from "@scoriiu/fenshot";

const arg = (n: string, d: string) => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : d; };
const TILES = ".tmp/print/assets", SPRITES = ".tmp/print/assets/sprites";
const MORE_SPRITES = arg("--sets", `${process.env.HOME}/git/kibitzo/.tmp/scan-assets/pieces`);
const OUT = arg("--out", ".tmp/print/corpus");
const SHARD_SIZE = 250;
const LABELS = "1KQRBNPkqrbnp";
const CODES = ["wK", "wQ", "wR", "wB", "wN", "wP", "bK", "bQ", "bR", "bB", "bN", "bP"];
/** Sets of the sites that are drawn like print: used on the drawn boards beside the fonts' own pieces. */
const PRINT_LIKE = ["lichess-alpha", "lichess-cburnett", "lichess-merida", "lichess-leipzig", "lichess-chess7", "lichess-companion", "lichess-maestro", "lichess-cooke", "lichess-dubrovny", "chesscom-book", "chesscom-newspaper", "chesscom-classic", "chesscom-alpha", "chesscom-cases", "chesscom-maya", "chesscom-light", "chesscom-vintage", "chesscom-tournament"];

function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** names[i] = piece of tile i (rank*8+file, a1 first): half real positions, half any pieces anywhere. */
function samplePosition(rand: () => number): string[] {
  const names = new Array<string>(64).fill("1");
  if (rand() < 0.5) {
    const chess = new Chess();
    for (let i = 0, depth = Math.floor(rand() * 90); i < depth; i++) {
      const moves = chess.moves();
      if (!moves.length) break;
      chess.move(moves[Math.floor(rand() * moves.length)]);
    }
    chess.board().forEach((row, r) => row.forEach((sq, f) => { if (sq) names[(7 - r) * 8 + f] = sq.color === "w" ? sq.type.toUpperCase() : sq.type; }));
  } else {
    const full = 0.08 + rand() * 0.45;
    for (let i = 0; i < 64; i++) if (rand() < full) names[i] = LABELS[1 + Math.floor(rand() * 12)];
  }
  return names;
}

const grey = (v: number) => { const c = Math.round(Math.max(0, Math.min(255, v))); return `rgb(${c},${c},${c})`; };

/** A dark square drawn without a font: its name and the SVG pattern that fills it. */
function darkStyle(rand: () => number, tile: number): { name: string; defs: string; fill: string } {
  const ink = grey(rand() * 70);
  const kind = rand();
  if (kind < 0.24) {
    const v = 255 * (1 - (0.1 + rand() * 0.4));
    return { name: "flat", defs: "", fill: grey(v) };
  }
  if (kind < 0.46) {
    // A dot screen: how a grey is printed. Fine screens melt to grey in a scan; coarse ones stay dots.
    const pitch = Math.max(2.2, tile * (0.035 + rand() * 0.11)), r = pitch * (0.2 + rand() * 0.28), turn = rand() < 0.7 ? 45 : rand() * 90;
    return { name: "dots", fill: "url(#d)", defs: `<pattern id="d" width="${pitch}" height="${pitch}" patternTransform="rotate(${turn})" patternUnits="userSpaceOnUse"><rect width="${pitch}" height="${pitch}" fill="#fff"/><circle cx="${pitch / 2}" cy="${pitch / 2}" r="${r}" fill="${ink}"/></pattern>` };
  }
  if (kind < 0.86) {
    // A hatch: 4 to 16 lines a square, thin or heavy, rising to either side; sometimes crossed.
    const gap = tile / (4 + rand() * 12), width = Math.max(0.6, gap * (0.12 + rand() * 0.4)), turn = rand() < 0.75 ? 45 : rand() < 0.6 ? 135 : rand() * 180;
    const cross = rand() < 0.2 ? `<line x1="0" y1="0" x2="${gap}" y2="0" stroke="${ink}" stroke-width="${width}"/>` : "";
    return { name: cross ? "crosshatch" : "hatch", fill: "url(#d)", defs: `<pattern id="d" width="${gap}" height="${gap}" patternTransform="rotate(${turn})" patternUnits="userSpaceOnUse"><rect width="${gap}" height="${gap}" fill="#fff"/><line x1="0" y1="0" x2="0" y2="${gap}" stroke="${ink}" stroke-width="${width}"/>${cross}</pattern>` };
  }
  // A coarse texture: a grey broken by noise, as a rough screen or a photocopy gives.
  const base = 255 * (1 - (0.15 + rand() * 0.35)), freq = 0.25 + rand() * 0.9;
  return { name: "texture", fill: grey(base), defs: `<filter id="n" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="2" seed="${Math.floor(rand() * 999)}"/><feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 ${0.5 + rand() * 1.2} -0.25"/></filter>` };
}

const cache = new Map<string, Buffer>();
async function sized(path: string, px: number): Promise<Buffer> {
  const key = `${path}@${px}`;
  let b = cache.get(key);
  if (!b) {
    b = await sharp(path, path.endsWith(".svg") ? { density: 300 } : {}).resize(px, px, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
    if (cache.size > 6000) cache.clear();
    cache.set(key, b);
  }
  return b;
}

/** A board set in a diagram font: 64 of its glyphs. A piece the font's sample never showed on that colour of
 *  square (a publisher's font is known only from its sample pages) is left out of the position. */
async function fontBoard(font: string, names: string[], tile: number): Promise<Buffer> {
  const composites: sharp.OverlayOptions[] = [];
  for (let i = 0; i < 64; i++) {
    const rank = i >> 3, file = i & 7, dark = (rank + file) % 2 === 0, sq = dark ? "D" : "L";
    let path = join(TILES, font, `${sq}_${LABELS.indexOf(names[i])}.png`);
    if (!existsSync(path)) { names[i] = "1"; path = join(TILES, font, `${sq}_0.png`); }
    composites.push({ input: await sized(path, tile), left: file * tile, top: (7 - rank) * tile });
  }
  return sharp({ create: { width: tile * 8, height: tile * 8, channels: 3, background: "#fff" } }).composite(composites).png().toBuffer();
}

/** Pieces set on a board drawn here: dark squares in one of the styles, light squares white. */
async function drawnBoard(set: { dir: string; ext: string }, names: string[], tile: number, rand: () => number): Promise<{ image: Buffer; style: string }> {
  const size = tile * 8, style = darkStyle(rand, tile);
  const squares: string[] = [];
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) if ((r + f) % 2 === 1) squares.push(`<rect x="${f * tile}" y="${r * tile}" width="${tile}" height="${tile}" fill="${style.fill}"/>`);
  const noise = style.name === "texture" ? squares.map((s) => s.replace(/fill="[^"]*"/, 'fill="#000" filter="url(#n)"')).join("") : "";
  const board = Buffer.from(`<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg"><defs>${style.defs}</defs><rect width="${size}" height="${size}" fill="#fff"/>${squares.join("")}${noise}</svg>`);
  const piecePx = 2 * Math.round((tile * (0.84 + rand() * 0.16)) / 2), pad = Math.round((tile - piecePx) / 2);
  const composites: sharp.OverlayOptions[] = [];
  for (let i = 0; i < 64; i++) {
    if (names[i] === "1") continue;
    const rank = i >> 3, file = i & 7;
    composites.push({ input: await sized(join(set.dir, CODES[LABELS.indexOf(names[i]) - 1] + set.ext), piecePx), left: file * tile + pad, top: (7 - rank) * tile + pad });
  }
  return { image: await sharp(board).composite(composites).png().toBuffer(), style: style.name };
}

/** What print and a scan do: a page a little turned, paper and ink, few pixels, blur, JPEG. Returns RGBA. */
async function printed(board: Buffer, size: number, rand: () => number): Promise<{ rgba: Buffer; size: number }> {
  let img = sharp(board).greyscale();
  // Ink that spread (lines thicken, hatching closes up) or thinned, before anything else is done to the page.
  if (rand() < 0.45) img = sharp(await img.blur(0.4 + rand() * 1.1).toBuffer()).linear(1.6 + rand() * 1.8, -(40 + rand() * 170));
  if (rand() < 0.35) {
    const turn = (rand() - 0.5) * 2.4, turned = await img.rotate(turn, { background: "#fff" }).toBuffer({ resolveWithObject: true });
    const off = Math.max(0, Math.floor((turned.info.width - size) / 2));
    img = sharp(turned.data).extract({ left: off, top: off, width: size, height: size });
  }
  // Paper from white to grey-yellow, ink from black to dark grey.
  const paper = 255 - rand() * rand() * 70, inkAt = rand() * rand() * 75;
  img = sharp(await img.toBuffer()).linear((paper - inkAt) / 255, inkAt);
  // Few pixels to a square: a book page caught at 100 to 170 dpi has 25 to 45 a square.
  let out = size;
  if (rand() < 0.55) {
    const small = Math.round(size * (0.22 + rand() * 0.6));
    if (small >= 176) {
      img = sharp(await img.resize(small, small, { kernel: rand() < 0.5 ? "cubic" : "lanczos3" }).toBuffer());
      if (rand() < 0.6) img = sharp(await img.resize(size, size).toBuffer()); else out = small;
    }
  }
  if (rand() < 0.3) img = sharp(await img.toBuffer()).blur(0.3 + rand() * 0.9);
  if (rand() < 0.2) img = sharp(await img.toBuffer()).modulate({ brightness: 0.75 + rand() * 0.4 });
  const flat = rand() < 0.7 ? sharp(await img.jpeg({ quality: 25 + Math.floor(rand() * 70) }).toBuffer()) : sharp(await img.toBuffer());
  return { rgba: await flat.toColourspace("srgb").ensureAlpha().raw().toBuffer(), size: out };
}

async function main() {
  const nBoards = parseInt(arg("--boards", "8000"), 10), preview = parseInt(arg("--preview", "0"), 10);
  const rand = rng(parseInt(arg("--seed", "7"), 10));
  await mkdir(OUT, { recursive: true });
  const fonts = (await readdir(TILES)).filter((f) => f !== "sprites");
  // A font known from a reader's screenshots only (pub-amateur) is drawn twice as often: its tiles are few and small.
  const published = fonts.filter((f) => f.startsWith("pub-")).flatMap((f) => (f === "pub-amateur" ? [f, f] : [f])), free = fonts.filter((f) => !f.startsWith("pub-"));
  const sets: { name: string; dir: string; ext: string }[] = (await readdir(SPRITES)).map((f) => ({ name: `font-${f}`, dir: join(SPRITES, f), ext: ".png" }));
  for (const name of await readdir(MORE_SPRITES).catch(() => [])) {
    if (!PRINT_LIKE.includes(name)) continue;
    const files = await readdir(join(MORE_SPRITES, name));
    if (files.length === 12) sets.push({ name, dir: join(MORE_SPRITES, name), ext: files[0].endsWith(".svg") ? ".svg" : ".png" });
  }
  console.log(`${fonts.length} fonts, ${sets.length} piece sets for drawn boards`);

  const meta: { pieceSet: string; board: string }[] = [];
  let tilesOut: Buffer[] = [], labels: string[] = [], shard = 0;
  const flush = async () => {
    if (!tilesOut.length) return;
    const id = String(shard++).padStart(3, "0");
    await writeFile(join(OUT, `shard-${id}.bin`), Buffer.concat(tilesOut));
    await writeFile(join(OUT, `shard-${id}.labels`), labels.join("\n") + "\n");
    tilesOut = []; labels = [];
  };
  for (let b = 0; b < nBoards; b++) {
    const tile = 4 * Math.round((30 + rand() * rand() * 110) / 4), size = tile * 8;
    const names = samplePosition(rand);
    let image: Buffer, what: { pieceSet: string; board: string };
    if (rand() < 0.5) {
      // Half from the publishers' own fonts (what most modern books are set in), half from the free ones.
      const pool = rand() < 0.5 && published.length ? published : free;
      const font = pool[Math.floor(rand() * pool.length)];
      image = await fontBoard(font, names, tile);
      what = { pieceSet: `font-${font}`, board: "font" };
    } else {
      const set = sets[Math.floor(rand() * sets.length)], drawn = await drawnBoard(set, names, tile, rand);
      image = drawn.image;
      what = { pieceSet: set.name, board: drawn.style };
    }
    // The board on its paper, most often inside a frame of ink: the line stands at the board's edge, so a board
    // cut a pixel or two wide has the frame in its outer squares, as a real one does (a white rook on the first
    // rank beside a heavy frame was read as black, 2026-12-19).
    const pad = Math.max(4, Math.round(tile * (0.08 + rand() * 0.3))), whole = size + 2 * pad;
    const line = rand() < 0.75 ? Math.max(1, tile * (0.01 + rand() * rand() * 0.09)) : 0, gap = rand() < 0.3 ? rand() * tile * 0.06 : 0;
    const frame = line ? `<rect x="${pad - gap - line / 2}" y="${pad - gap - line / 2}" width="${size + 2 * gap + line}" height="${size + 2 * gap + line}" fill="none" stroke="${grey(rand() * 60)}" stroke-width="${line}"/>` : "";
    const second = line && rand() < 0.15 ? `<rect x="${pad - gap - line * 2.5}" y="${pad - gap - line * 2.5}" width="${size + 2 * gap + line * 5}" height="${size + 2 * gap + line * 5}" fill="none" stroke="#111" stroke-width="${Math.max(1, line * 0.5)}"/>` : "";
    const onPaper = await sharp({ create: { width: whole, height: whole, channels: 3, background: "#fff" } })
      .composite([{ input: image, left: pad, top: pad }, { input: Buffer.from(`<svg width="${whole}" height="${whole}" xmlns="http://www.w3.org/2000/svg">${frame}${second}</svg>`), left: 0, top: 0 }]).png().toBuffer();
    const page = await printed(onPaper, whole, rand);
    if (b < preview) await sharp(page.rgba, { raw: { width: page.size, height: page.size, channels: 4 } }).png().toFile(join(OUT, `preview-${String(b).padStart(2, "0")}-${what.pieceSet}-${what.board}.png`));
    const gray = rgbaToGray(new Uint8ClampedArray(page.rgba), page.size, page.size);
    const f = page.size / whole, jitter = () => Math.round((rand() - 0.5) * 6 * Math.min(1, (size * f) / 400));
    const tiles = boardToTiles(extractBoardImage(gray, { x0: pad * f + jitter(), y0: pad * f + jitter(), x1: (pad + size) * f + jitter(), y1: (pad + size) * f + jitter() }));
    const u8 = Buffer.alloc(tiles.length);
    for (let i = 0; i < tiles.length; i++) u8[i] = Math.max(0, Math.min(255, Math.round(tiles[i] * 255)));
    tilesOut.push(u8);
    labels.push(names.join(""));
    meta.push(what);
    if (tilesOut.length >= SHARD_SIZE) await flush();
    if ((b + 1) % 500 === 0) console.log(`${b + 1}/${nBoards}`);
  }
  await flush();
  await writeFile(join(OUT, "meta.json"), JSON.stringify(meta));
  console.log(`done: ${nBoards} boards, ${shard} shards in ${OUT}`);
}

main();
