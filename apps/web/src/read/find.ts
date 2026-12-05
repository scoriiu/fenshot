/**
 * Diagrams on a page of a book. Two ways in:
 *  - findDiagrams reads a whole page in the background: the board finder is run, what it found is covered, and it
 *    is run again, so a page with several diagrams gives them all;
 *  - readAt reads the diagram under a double-click, for a diagram the background pass missed: a window around
 *    the click, then wider ones, until a board is found that the click is on.
 * Measured 2026-12-05 on a modern typeset book (41 pages): a board found on 37, every one read with all squares
 * at 75% or more. An old scanned printing reads far worse; such a read opens in the editor to be checked.
 */
import { boardness, findBlurredBoardCandidates, findChessboardCorners, rgbaToGray, snapCorners, type BoardCorners, type GrayImage, type Recognizer } from "@scoriiu/fenshot";
import type { Diagram } from "./store";

type Rect = [x: number, y: number, w: number, h: number];
/** A read worth showing as a diagram without being asked: every square at least this sure. */
export const SURE = 0.6;
/** Raised when the finder finds more than it did: pages it searched before are then searched again. */
export const FINDER = 4;
/** A page of exercises holds six or eight diagrams, sometimes twelve. Each look finds one. */
const MAX_LOOKS = 16;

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
export function blackMarked(page: HTMLCanvasElement, x0: number, y0: number, x1: number, y1: number): boolean {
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
function inPixels(r: { corners: { x0: number; y0: number; x1: number; y1: number }; frame?: { width: number } }, width: number) {
  const k = r.frame ? width / r.frame.width : 1;
  return { x0: r.corners.x0 * k, y0: r.corners.y0 * k, x1: r.corners.x1 * k, y1: r.corners.y1 * k };
}

async function read(recognizer: Recognizer, source: HTMLCanvasElement, [x, y, w, h]: Rect, pageW: number, pageH: number): Promise<Diagram | null> {
  const bitmap = await createImageBitmap(source, x, y, w, h);
  const r = await recognizer.recognize(bitmap);
  bitmap.close();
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
export async function readAt(recognizer: Recognizer, page: HTMLCanvasElement, fx: number, fy: number): Promise<Diagram | null> {
  const { width: w, height: h } = page;
  let best: Diagram | null = null;
  for (const rect of windowsAt(w, h, fx * w, fy * h)) {
    const d = await read(recognizer, page, rect, w, h);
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
export async function readBox(recognizer: Recognizer, page: HTMLCanvasElement, box: { x0: number; y0: number; x1: number; y1: number }): Promise<Diagram | null> {
  const { width: w, height: h } = page;
  const x0 = box.x0 * w, y0 = box.y0 * h, bw = (box.x1 - box.x0) * w, bh = (box.y1 - box.y0) * h;
  for (const room of [0.08, 0]) {
    const left = Math.max(0, Math.round(x0 - bw * room)), top = Math.max(0, Math.round(y0 - bh * room));
    const right = Math.min(w, Math.round(x0 + bw * (1 + room))), bottom = Math.min(h, Math.round(y0 + bh * (1 + room)));
    const d = await read(recognizer, page, [left, top, right - left, bottom - top], w, h);
    if (d) return d;
  }
  return null;
}

/** A square that looks like a board this much (see `boardness`) is read; below it the page has no more boards. */
const BOARDLIKE = 0.6;

/** The page in greys, at the size the recognizer looks at, and that size over the page's. */
function greysOf(page: HTMLCanvasElement, scratch: HTMLCanvasElement): { greys: GrayImage; k: number } | null {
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
function boardOn(page: HTMLCanvasElement, scratch: HTMLCanvasElement): BoardCorners | null {
  const seen = greysOf(page, scratch);
  if (!seen) return null;
  const { greys, k } = seen;
  const raw = findChessboardCorners(greys);
  let best: BoardCorners | null = null, score = BOARDLIKE;
  for (const c of [...(raw ? [raw, snapCorners(greys, raw)] : []), ...findBlurredBoardCandidates(greys, [])]) {
    if (!plausible(c.x0 / k, c.y0 / k, c.x1 / k, c.y1 / k, page.width)) continue;
    const b = boardness(greys, c);
    if (b >= score) { best = c; score = b; }
  }
  return best && { x0: best.x0 / k, y0: best.y0 / k, x1: best.x1 / k, y1: best.y1 / k };
}

/**
 * Every diagram of a page that reads surely, told one by one as it is found (`onFound`). A look asks first whether
 * anything on the page looks like a board (boardOn); only then the model reads it. What was looked at is covered,
 * and the page is looked at again. The page's canvas is drawn over: pass a copy.
 */
export async function findDiagrams(recognizer: Recognizer, page: HTMLCanvasElement, onFound?: (d: Diagram) => void): Promise<Diagram[]> {
  const { width: w, height: h } = page;
  const pen = page.getContext("2d");
  const scratch = document.createElement("canvas");
  const found: Diagram[] = [];
  for (let look = 0; pen && look < MAX_LOOKS; look++) {
    let box = boardOn(page, scratch);
    if (!box) break;
    const bitmap = await createImageBitmap(page);
    const r = await recognizer.recognize(bitmap);
    bitmap.close();
    const read = r && inPixels(r, w);
    if (r && read && plausible(read.x0, read.y0, read.x1, read.y1, w) && r.minConfidence >= SURE) {
      const d: Diagram = { x0: read.x0 / w, y0: read.y0 / h, x1: read.x1 / w, y1: read.y1 / h, placement: r.placement, flipped: false, min: r.minConfidence, mean: r.meanConfidence };
      if (blackMarked(page, read.x0, read.y0, read.x1, read.y1)) d.turn = "b";
      found.push(d);
      onFound?.(d);
      box = read;
    }
    // Cover what was read, or the board that could not be, and look again for another.
    const pad = (box.x1 - box.x0) * 0.05;
    pen.fillStyle = "#fff";
    pen.fillRect(box.x0 - pad, box.y0 - pad, box.x1 - box.x0 + 2 * pad, box.y1 - box.y0 + 2 * pad);
  }
  return found.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}
