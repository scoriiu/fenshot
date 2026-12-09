/**
 * Diagrams on a page of a book. Three ways in:
 *  - findDiagrams reads a whole page in the background: first the pictures the PDF places on it, where they
 *    stand; then the board finder is run, what it found is covered, and it is run again, so a page with several
 *    diagrams gives them all;
 *  - readAt reads the diagram under a double-click, for a diagram the background pass missed: a window around
 *    the click, then wider ones, until a board is found that the click is on;
 *  - readBox reads the diagram in a box the reader drew.
 * Measured 2026-12-05 on a modern typeset book (41 pages): a board found on 37, every one read with all squares
 * at 75% or more. An old scanned printing reads far worse; such a read opens in the editor to be checked.
 */
import { boardness, findBlurredBoardCandidates, findChessboardCorners, rgbaToGray, snapCorners, type BoardCorners, type BoardScanResult, type GrayImage } from "@scoriiu/fenshot";
import type { Diagram } from "./store";

/**
 * All of this runs in the search worker (worker.ts), off the page's thread, on canvases of its own: nothing here
 * may touch the document.
 */
type Canvas = OffscreenCanvas;
/** The model, as the worker holds it: what it reads in a picture, with the size of the frame it looked at. */
export interface Scanner {
  recognize(source: Canvas): Promise<(BoardScanResult & { frame: { width: number; height: number } }) | null>;
}

type Rect = [x: number, y: number, w: number, h: number];
/** A read worth showing as a diagram without being asked: every square at least this sure. */
export const SURE = 0.6;
/** A page of exercises holds six or eight diagrams, sometimes twelve. Each look finds one. */
const MAX_LOOKS = 24;

/**
 * A read worth opening at all. On a print the model does not know (an old scan with hatched squares) it answers
 * with scattered pieces at 15% to 40% on its worst square, also where there is only text: showing that as the
 * book's position would be a lie. Between this and SURE the board opens with a word of caution.
 */
const READABLE_MIN = 0.45, READABLE_MEAN = 0.85;
const readable = (r: { placement: string; minConfidence: number; meanConfidence: number }) =>
  r.minConfidence >= READABLE_MIN && r.meanConfidence >= READABLE_MEAN && r.placement !== "8/8/8/8/8/8/8/8";

/**
 * Black to move, as many books print it: a filled mark (a triangle, a square, a disc) beside the board's right
 * edge, level with its bottom rank or its top one. A hollow mark, or none, says nothing here. The mark is told
 * from the rank numbers some books print on that side by its shape: about as wide as tall, and filled.
 * Seen 2026-12-05 in a book of exercises: 18 of its 44 diagrams carry the filled mark, and each of them has a
 * mate in one for Black. The box is the board in the canvas's pixels.
 */
export function blackMarked(page: Canvas, x0: number, y0: number, x1: number, y1: number): boolean {
  const side = x1 - x0, pen = page.getContext("2d", { willReadFrequently: true });
  const left = Math.round(x1 + side * 0.01), width = Math.min(page.width - left, Math.round(side * 0.2));
  if (!pen || width < 6) return false;
  const filledMark = (top: number, height: number): boolean => {
    const y = Math.max(0, Math.round(top)), hgt = Math.min(page.height - y, Math.round(height));
    if (hgt < 6) return false;
    const px = pen.getImageData(left, y, width, hgt).data;
    const dark = (i: number) => px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11 < 110;
    const seen = new Uint8Array(width * hgt);
    for (let start = 0; start < width * hgt; start++) {
      if (seen[start] || !dark(start)) continue;
      // One blot of ink: its box and how much of the box it fills.
      let minX = width, maxX = 0, minY = hgt, maxY = 0, ink = 0;
      const todo = [start];
      seen[start] = 1;
      while (todo.length) {
        const i = todo.pop()!, cx = i % width, cy = (i - cx) / width;
        ink++;
        minX = Math.min(minX, cx); maxX = Math.max(maxX, cx); minY = Math.min(minY, cy); maxY = Math.max(maxY, cy);
        for (const [nx, ny] of [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]]) {
          const j = ny * width + nx;
          if (nx < 0 || ny < 0 || nx >= width || ny >= hgt || seen[j] || !dark(j)) continue;
          seen[j] = 1;
          todo.push(j);
        }
      }
      const bw = maxX - minX + 1, bh = maxY - minY + 1;
      const sized = bw >= side * 0.03 && bh >= side * 0.03 && bw <= side * 0.14 && bh <= side * 0.14;
      if (sized && bw / bh > 0.62 && bw / bh < 1.6 && ink / (bw * bh) >= 0.42) return true;
    }
    return false;
  };
  return filledMark(y1 - side * 0.16, side * 0.2) || filledMark(y0 - side * 0.04, side * 0.2);
}

/** A board in a book is square and takes a real share of the page's width. */
export function plausible(x0: number, y0: number, x1: number, y1: number, pageW: number): boolean {
  const w = x1 - x0, h = y1 - y0;
  return w > pageW * 0.12 && w < pageW * 0.85 && Math.abs(w - h) < w * 0.12;
}

/** The windows to read around a click, nearest first. */
export function windowsAt(pageW: number, pageH: number, cx: number, cy: number): Rect[] {
  const square = (share: number): Rect => {
    const side = Math.min(pageW * share, pageH);
    const x = Math.min(Math.max(0, cx - side / 2), pageW - side), y = Math.min(Math.max(0, cy - side / 2), pageH - side);
    return [Math.round(x), Math.round(y), Math.round(side), Math.round(side)];
  };
  const band = Math.min(pageH, pageW * 1.2);
  const top = Math.min(Math.max(0, cy - band / 2), pageH - band);
  return [square(0.5), square(0.8), [0, Math.round(top), pageW, Math.round(band)], [0, 0, pageW, pageH]];
}

/** The board's corners in the pixels of what was read: the recognizer answers in its own, smaller frame. */
function inPixels(r: { corners: { x0: number; y0: number; x1: number; y1: number }; frame: { width: number } }, width: number) {
  const k = width / r.frame.width;
  return { x0: r.corners.x0 * k, y0: r.corners.y0 * k, x1: r.corners.x1 * k, y1: r.corners.y1 * k };
}

async function read(scanner: Scanner, source: Canvas, [x, y, w, h]: Rect, pageW: number, pageH: number): Promise<Diagram | null> {
  const part = new OffscreenCanvas(w, h);
  part.getContext("2d")?.drawImage(source, x, y, w, h, 0, 0, w, h);
  const r = await scanner.recognize(part);
  if (!r || !readable(r)) return null;
  const { x0, y0, x1, y1 } = inPixels(r, w);
  if (!plausible(x0, y0, x1, y1, pageW)) return null;
  const d: Diagram = { x0: (x + x0) / pageW, y0: (y + y0) / pageH, x1: (x + x1) / pageW, y1: (y + y1) / pageH, placement: r.placement, flipped: false, min: r.minConfidence, mean: r.meanConfidence };
  return blackMarked(source, x + x0, y + y0, x + x1, y + y1) ? { ...d, turn: "b" } : d;
}

const holds = (d: Diagram, fx: number, fy: number) => {
  const padX = (d.x1 - d.x0) * 0.06, padY = (d.y1 - d.y0) * 0.06;
  return fx >= d.x0 - padX && fx <= d.x1 + padX && fy >= d.y0 - padY && fy <= d.y1 + padY;
};

/** The diagram at a point of the page (fractions), or null when no board is found there. */
export async function readAt(scanner: Scanner, page: Canvas, fx: number, fy: number): Promise<Diagram | null> {
  const { width: w, height: h } = page;
  let best: Diagram | null = null;
  for (const rect of windowsAt(w, h, fx * w, fy * h)) {
    const d = await read(scanner, page, rect, w, h);
    if (!d || !holds(d, fx, fy)) continue;
    if (d.min >= SURE) return d;
    if (!best || d.mean > best.mean) best = d;
  }
  return best;
}

/**
 * The diagram in a box the reader drew on the page (fractions of the page), for one neither the search nor a
 * double-click found: the box with a little room around it, then the box itself. Null when it cannot be read.
 */
export async function readBox(scanner: Scanner, page: Canvas, box: { x0: number; y0: number; x1: number; y1: number }): Promise<Diagram | null> {
  const { width: w, height: h } = page;
  const x0 = box.x0 * w, y0 = box.y0 * h, bw = (box.x1 - box.x0) * w, bh = (box.y1 - box.y0) * h;
  for (const room of [0.08, 0]) {
    const left = Math.max(0, Math.round(x0 - bw * room)), top = Math.max(0, Math.round(y0 - bh * room));
    const right = Math.min(w, Math.round(x0 + bw * (1 + room))), bottom = Math.min(h, Math.round(y0 + bh * (1 + room)));
    const d = await read(scanner, page, [left, top, right - left, bottom - top], w, h);
    if (d) return d;
  }
  return null;
}

/** A position a game can hold: one king of each colour, no pawn on the first or the last rank. */
export function possible(placement: string): boolean {
  const ranks = placement.split("/");
  return placement.split("K").length === 2 && placement.split("k").length === 2 && !/[Pp]/.test(ranks[0] + ranks[7]);
}

/**
 * A picture of the PDF read as a diagram (pdf.ts, diagramPictures). Where the picture stands is known, and that
 * is used twice. Measured 2026-12-09 on a scanned book with hatched squares, on 11 diagrams whose position is
 * known (110 reads, at two sizes and five framings):
 *  - a wrong read is nearly always the board placed a square off, and the model is as sure of it as of a right
 *    one (44 reads, up to 88% on their least sure square). Such a board sticks out of its picture: every right
 *    read kept the board inside it (56 of 56, at most 1.4% over an edge). So a look counts only when its board
 *    lies inside the picture;
 *  - the looks that agree on where the board is then vote on every square, each with how sure it is, because
 *    a single look can take a pawn on a hatched square for a bishop while the others see the pawn.
 * It stops as soon as one look is settled; a picture no look agrees on gives nothing (the reader can still draw a
 * box around it). On those 11 diagrams: 9 exact and none wrong, where the first framing that read gave 7 exact
 * and 2 a square off.
 */
const PICTURE_ROOMS = [0.08, 0, 0.04, 0.14, -0.02];
/** A board may reach this far over an edge of its picture (a share of the picture), and is at least this much of it. */
const OVER_EDGE = 0.03, LEAST_OF_PICTURE = 0.6;
/** No more looks once the squares are all this sure and the position is one a game can hold. */
const SETTLED = 0.7;
/** The width a page is searched at (useDiagrams, FIND_WIDTH): the first looks at a picture are at that size. */
const SEARCH_WIDTH = 1300;

interface Look { cells: string[]; sure: number[]; box: Box; mean: number }

/** The 64 squares of a placement, the eighth rank first, "" for an empty one. */
const cellsOf = (placement: string) => placement.split("/").flatMap((rank) => [...rank].flatMap((c) => (c >= "1" && c <= "8" ? Array<string>(Number(c)).fill("") : [c])));
const placementOf = (cells: string[]) => Array.from({ length: 8 }, (_, r) => cells.slice(r * 8, r * 8 + 8).map((c) => c || "1").join("").replace(/1+/g, (m) => String(m.length))).join("/");

/** One look at a picture with some room around it: the model's read and where it placed the board, in page pixels. */
async function lookAt(scanner: Scanner, page: Canvas, pic: Box, room: number, size: number): Promise<Look | null> {
  const bw = pic.x1 - pic.x0, bh = pic.y1 - pic.y0;
  const x = Math.max(0, Math.round(pic.x0 - bw * room)), y = Math.max(0, Math.round(pic.y0 - bh * room));
  const w = Math.min(page.width, Math.round(pic.x1 + bw * room)) - x, h = Math.min(page.height, Math.round(pic.y1 + bh * room)) - y;
  if (w < 16 || h < 16) return null;
  const part = new OffscreenCanvas(Math.round(w * size), Math.round(h * size));
  part.getContext("2d")?.drawImage(page, x, y, w, h, 0, 0, part.width, part.height);
  const r = await scanner.recognize(part);
  if (!r || r.meanConfidence < READABLE_MEAN || r.placement === "8/8/8/8/8/8/8/8") return null;
  const at = inPixels(r, w), box = { x0: x + at.x0, y0: y + at.y0, x1: x + at.x1, y1: y + at.y1 };
  const over = Math.max((pic.x0 - box.x0) / bw, (box.x1 - pic.x1) / bw, (pic.y0 - box.y0) / bh, (box.y1 - pic.y1) / bh);
  if (over > OVER_EDGE || box.x1 - box.x0 < Math.min(bw, bh) * LEAST_OF_PICTURE || !plausible(box.x0, box.y0, box.x1, box.y1, page.width)) return null;
  // The model's squares run from the first rank up; a placement from the eighth rank down.
  const cells = cellsOf(r.placement), sure = cells.map((_, j) => r.confidences[(7 - (j >> 3)) * 8 + (j & 7)]);
  return { cells, sure, box, mean: r.meanConfidence };
}

interface Agreed { cells: string[]; min: number; mean: number; box: Box; possible: boolean }
const ahead = (a: number[], b: number[]) => { const i = a.findIndex((v, k) => v !== b[k]); return i >= 0 && a[i] > b[i]; };

/**
 * What the looks that place the board alike say together: each square is the piece most of their weight is on,
 * and it is as sure as their average (a look that saw another piece counts as not sure at all). Of several
 * places for the board, a possible position goes first, then the place more looks agree on.
 */
function agreed(looks: Look[]): Agreed | null {
  const groups: Look[][] = [];
  for (const look of looks) {
    const near = (look.box.x1 - look.box.x0) / 8 / 4;
    const group = groups.find(([g]) => Math.abs(g.box.x0 - look.box.x0) < near && Math.abs(g.box.y0 - look.box.y0) < near && Math.abs(g.box.x1 - look.box.x1) < near && Math.abs(g.box.y1 - look.box.y1) < near);
    if (group) group.push(look); else groups.push([look]);
  }
  let best: Agreed | null = null, bestOrder: number[] = [];
  for (const group of groups) {
    const cells: string[] = [], sure: number[] = [];
    for (let j = 0; j < 64; j++) {
      const weight = new Map<string, number>();
      for (const look of group) weight.set(look.cells[j], (weight.get(look.cells[j]) ?? 0) + look.sure[j]);
      const [piece, most] = [...weight].sort((x, y) => y[1] - x[1])[0];
      cells.push(piece);
      sure.push(most / group.length);
    }
    const said: Agreed = { cells, min: Math.min(...sure), mean: sure.reduce((x, y) => x + y, 0) / 64, box: group[0].box, possible: possible(placementOf(cells)) };
    const order = [Number(said.possible), group.length, said.mean];
    if (!best || ahead(order, bestOrder)) { best = said; bestOrder = order; }
  }
  return best;
}

async function readPicture(scanner: Scanner, page: Canvas, hint: Box): Promise<Diagram | null> {
  const { width: w, height: h } = page;
  const pic = { x0: hint.x0 * w, y0: hint.y0 * h, x1: hint.x1 * w, y1: hint.y1 * h };
  const looks: Look[] = [];
  let said: Agreed | null = null;
  // First at the size the page is searched at, then, when that settles nothing, as large as the page was drawn
  // (useDiagrams draws a page with pictures at the size of a diagram the reader asks for).
  const small = Math.min(1, SEARCH_WIDTH / w);
  looking: for (const size of small < 1 ? [small, 1] : [1]) {
    for (const room of PICTURE_ROOMS) {
      const look = await lookAt(scanner, page, pic, room, size);
      if (!look) continue;
      looks.push(look);
      said = agreed(looks);
      if (said && said.possible && said.min >= SETTLED) break looking;
    }
  }
  // The looks agree on a board inside the picture: it is shown, with a word of caution while a square is in doubt
  // (the reader corrects one piece sooner than he sets up a position). Not a position no game can hold that the
  // looks are also unsure of.
  if (!said || said.mean < READABLE_MEAN || (said.min < READABLE_MIN && !said.possible)) return null;
  const { box } = said;
  const d: Diagram = { x0: box.x0 / w, y0: box.y0 / h, x1: box.x1 / w, y1: box.y1 / h, placement: placementOf(said.cells), flipped: false, min: said.min, mean: said.mean };
  return blackMarked(page, box.x0, box.y0, box.x1, box.y1) ? { ...d, turn: "b" } : d;
}

/** A square that looks like a board this much (see `boardness`) is read; below it the page has no more boards. */
const BOARDLIKE = 0.6;

/** The page in greys, at the size the recognizer looks at, and that size over the page's. */
function greysOf(page: Canvas, scratch: Canvas): { greys: GrayImage; k: number } | null {
  const k = Math.min(1, 1600 / Math.max(page.width, page.height));
  scratch.width = Math.round(page.width * k);
  scratch.height = Math.round(page.height * k);
  const pen = scratch.getContext("2d", { willReadFrequently: true });
  if (!pen) return null;
  pen.drawImage(page, 0, 0, scratch.width, scratch.height);
  return { greys: rgbaToGray(pen.getImageData(0, 0, scratch.width, scratch.height).data, scratch.width, scratch.height), k };
}

/**
 * The most board-like square on a page, in the page's pixels, or null when nothing on it looks like a board.
 * This is the cheap question, asked before the model is: measured 2026-12-05 on three books, every diagram the
 * model then read surely scored 0.97 or more here (53 of 53), and no stretch of text scored over 0.29 (74 of
 * 74). A page of text costs about 150 ms this way; asking the model about it cost 400 ms, and three to eight
 * seconds when it was asked again and again.
 */
function boardOn(page: Canvas, scratch: Canvas, pageW = page.width): BoardCorners | null {
  const seen = greysOf(page, scratch);
  if (!seen) return null;
  const { greys, k } = seen;
  const raw = findChessboardCorners(greys);
  let best: BoardCorners | null = null, score = BOARDLIKE;
  for (const c of [...(raw ? [raw, snapCorners(greys, raw)] : []), ...findBlurredBoardCandidates(greys, [])]) {
    if (!plausible(c.x0 / k, c.y0 / k, c.x1 / k, c.y1 / k, pageW)) continue;
    const b = boardness(greys, c);
    if (b >= score) { best = c; score = b; }
  }
  return best && { x0: best.x0 / k, y0: best.y0 / k, x1: best.x1 / k, y1: best.y1 / k };
}

type Box = { x0: number; y0: number; x1: number; y1: number };

/**
 * One look at a region of the page (the whole page, or a window of it): is a board there, and if so what does the
 * model read. Answers the box to cover before the next look (null when nothing board-like is left) and the
 * diagram when it read surely. Boxes are in the page's pixels.
 */
async function lookIn(scanner: Scanner, page: Canvas, [x, y, w, h]: Rect, scratch: Canvas, crop: Canvas): Promise<{ cover: Box; diagram: Diagram | null } | null> {
  const whole = x === 0 && y === 0 && w === page.width && h === page.height;
  const region = whole ? page : crop;
  if (!whole) {
    crop.width = w;
    crop.height = h;
    crop.getContext("2d")?.drawImage(page, x, y, w, h, 0, 0, w, h);
  }
  const box = boardOn(region, scratch, page.width);
  if (!box) return null;
  const r = await scanner.recognize(region);
  const shift = (b: Box): Box => ({ x0: b.x0 + x, y0: b.y0 + y, x1: b.x1 + x, y1: b.y1 + y });
  const read = r && shift(inPixels(r, w));
  if (!r || !read || !plausible(read.x0, read.y0, read.x1, read.y1, page.width) || r.minConfidence < SURE) return { cover: shift(box), diagram: null };
  const { width: pw, height: ph } = page;
  const d: Diagram = { x0: read.x0 / pw, y0: read.y0 / ph, x1: read.x1 / pw, y1: read.y1 / ph, placement: r.placement, flipped: false, min: r.minConfidence, mean: r.meanConfidence };
  if (blackMarked(page, read.x0, read.y0, read.x1, read.y1)) d.turn = "b";
  return { cover: read, diagram: d };
}

/**
 * Where more diagrams are likely, from those already found: a book sets its diagrams in rows and columns, all of
 * one size, so every crossing of a found column with a found row that holds no diagram yet is a place to look.
 * A page with one diagram, or with all of its grid found, gives none: the common case costs nothing.
 */
function gapsIn(found: Diagram[], w: number, h: number): Rect[] {
  if (found.length < 2) return [];
  const side = found.map((d) => (d.x1 - d.x0) * w).sort((a, b) => a - b)[found.length >> 1], near = side * 0.25;
  const lines = (values: number[]) => values.sort((a, b) => a - b).filter((v, i, all) => i === 0 || v - all[i - 1] > near);
  const out: Rect[] = [];
  for (const top of lines(found.map((d) => d.y0 * h))) {
    for (const left of lines(found.map((d) => d.x0 * w))) {
      if (found.some((d) => Math.abs(d.x0 * w - left) <= near && Math.abs(d.y0 * h - top) <= near)) continue;
      const room = side * 0.18, x = Math.max(0, Math.round(left - room)), y = Math.max(0, Math.round(top - room));
      out.push([x, y, Math.min(w - x, Math.round(side + 2 * room)), Math.min(h - y, Math.round(side + 2 * room))]);
    }
  }
  return out;
}

/**
 * Every diagram of a page that reads surely, told one by one as it is found (`onFound`). A look asks first whether
 * anything looks like a board (boardOn); only then the model reads. What was looked at is covered and the page is
 * looked at again. On a page of several diagrams the look at the whole page can stop seeing the rest once some are
 * covered (measured 2026-12-05: 2 of a page's 4, a book of exercises in two columns), so the places where the
 * found ones leave a gap in their rows and columns are then looked at one by one (gapsIn). Looking at every part
 * of every such page instead found the same diagrams and took four times as long (325 s against 83 s on a book
 * of 187 pages). The page's canvas is drawn over: pass a copy.
 */
export async function findDiagrams(scanner: Scanner, page: Canvas, onFound?: (d: Diagram) => void, hints: Box[] = []): Promise<Diagram[]> {
  const { width: w, height: h } = page;
  const pen = page.getContext("2d");
  if (!pen) return [];
  const scratch = new OffscreenCanvas(1, 1), crop = new OffscreenCanvas(1, 1);
  const found: Diagram[] = [];
  const cover = (box: Box) => {
    const pad = (box.x1 - box.x0) * 0.05;
    pen.fillStyle = "#fff";
    pen.fillRect(box.x0 - pad, box.y0 - pad, box.x1 - box.x0 + 2 * pad, box.y1 - box.y0 + 2 * pad);
  };
  // First the pictures the PDF itself places on the page (pdf.ts, diagramPictures): where one stands is known, so
  // it is read there (readPicture) and nothing has to be looked for.
  for (const hint of hints) {
    const d = await readPicture(scanner, page, hint);
    if (!d || found.some((f) => overlap(f, d) > 0.5)) continue;
    found.push(d);
    onFound?.(d);
  }
  // A board the search below finds on a picture that could not be read must lie inside that picture too.
  const pictures = hints.map((p) => ({ x0: p.x0 * w, y0: p.y0 * h, x1: p.x1 * w, y1: p.y1 * h }));
  const offItsPicture = (d: Diagram) => {
    const cx = ((d.x0 + d.x1) / 2) * w, cy = ((d.y0 + d.y1) / 2) * h, pic = pictures.find((p) => cx > p.x0 && cx < p.x1 && cy > p.y0 && cy < p.y1);
    if (!pic) return false;
    const bw = pic.x1 - pic.x0, bh = pic.y1 - pic.y0;
    return Math.max((pic.x0 - d.x0 * w) / bw, (d.x1 * w - pic.x1) / bw, (pic.y0 - d.y0 * h) / bh, (d.y1 * h - pic.y1) / bh) > OVER_EDGE;
  };
  for (const d of found) cover({ x0: d.x0 * w, y0: d.y0 * h, x1: d.x1 * w, y1: d.y1 * h });
  let looks = 0;
  const search = async (rect: Rect, tries: number) => {
    for (let i = 0; i < tries && looks < MAX_LOOKS; i++, looks++) {
      const seen = await lookIn(scanner, page, rect, scratch, crop);
      if (!seen) return;
      const d = seen.diagram;
      if (d && !offItsPicture(d) && !found.some((f) => overlap(f, d) > 0.5)) {
        found.push(d);
        onFound?.(d);
      }
      // Cover what was read, or the board that could not be, and look again for another.
      cover(seen.cover);
    }
  };
  await search([0, 0, w, h], MAX_LOOKS);
  // A gap that is filled can open another (a third row found through its second column), so ask again, a few times.
  for (let round = 0; round < 3; round++) {
    const before = found.length;
    for (const rect of gapsIn(found, w, h)) await search(rect, 1);
    if (found.length === before) break;
  }
  return found.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

/** How much of the smaller of two diagrams the other covers, 0..1. */
function overlap(a: Box, b: Box): number {
  const x = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)), y = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  return (x * y) / Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0));
}
