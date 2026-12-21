/**
 * Two more ways to find the board, for a picture the line finder (detect.ts) finds none in.
 *
 * The line finder looks for the grid between the squares. A book whose dark squares are a grey texture, or
 * so faint they are nearly white, has hardly any grid to find: of ten screenshots of Silman's The Amateur's
 * Mind (2026-12-19), six had no board found.
 *
 *  - by pattern: an 8x8 pattern of light and dark squares is slid over a small copy of the picture, at
 *    every size and place, and kept where it fits. No lines are needed, only that light squares are lighter.
 *  - by frame: the square drawn in ink around the board, from the long dark runs of rows and columns. It
 *    finds a board whose squares are too faint for the pattern.
 *
 * Both are candidates only: the tile classifier reads them and the recognizer decides (recognize.ts).
 * They cost more than the line finder, so they are tried only when it found nothing, and only when the
 * caller asks (a person waiting on one picture; not a book's every page).
 */
import type { BoardCorners, GrayImage } from "./detect";

/** The share of side-by-side squares whose light square is the lighter, above which the pattern is a board. */
export const PATTERN_FIT = 0.88;

/** A small copy of the picture as sums over boxes: any rectangle's mean is four look-ups. */
function summed(img: GrayImage, most: number): { w: number; h: number; k: number; mean(x0: number, y0: number, x1: number, y1: number): number } {
  const k = Math.min(1, most / Math.max(img.width, img.height));
  const w = Math.max(8, Math.round(img.width * k)), h = Math.max(8, Math.round(img.height * k));
  const small = new Float32Array(w * h), n = new Uint32Array(w * h), sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < img.height; y++) {
    const row = Math.min(h - 1, Math.floor(y * k)) * w;
    for (let x = 0; x < img.width; x++) {
      const i = row + Math.min(w - 1, Math.floor(x * k));
      small[i] += img.data[y * img.width + x];
      n[i]++;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = n[y * w + x] ? small[y * w + x] / n[y * w + x] : 255;
      sum[(y + 1) * (w + 1) + x + 1] = v + sum[y * (w + 1) + x + 1] + sum[(y + 1) * (w + 1) + x] - sum[y * (w + 1) + x];
    }
  }
  const mean = (x0: number, y0: number, x1: number, y1: number) => {
    const a = Math.max(0, Math.round(x0)), b = Math.max(0, Math.round(y0));
    const c = Math.min(w, Math.max(a + 1, Math.round(x1))), d = Math.min(h, Math.max(b + 1, Math.round(y1)));
    return (sum[d * (w + 1) + c] - sum[b * (w + 1) + c] - sum[d * (w + 1) + a] + sum[b * (w + 1) + a]) / ((c - a) * (d - b));
  };
  return { w, h, k, mean };
}

/**
 * How well the pattern fits at one place: of the 112 pairs of squares side by side, the share whose light
 * square is the lighter (a piece spoils its own pairs only, where a mean over the board would be spoiled
 * whole), and a little for how much lighter, so that of two fits the clearer wins. Each square is taken
 * at its four corners, where a piece seldom reaches.
 */
function fitAt(mean: (x0: number, y0: number, x1: number, y1: number) => number, v: Float32Array, x0: number, y0: number, side: number): number {
  const t = side / 8, e = t * 0.3, in0 = t * 0.06, in1 = t * 0.94;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cx = x0 + c * t, cy = y0 + r * t;
      v[r * 8 + c] = (mean(cx + in0, cy + in0, cx + e, cy + e) + mean(cx + t - e, cy + in0, cx + in1, cy + e) + mean(cx + in0, cy + t - e, cx + e, cy + in1) + mean(cx + t - e, cy + t - e, cx + in1, cy + in1)) / 4;
    }
  }
  let good = 0, gap = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sign = (r + c) % 2 === 0 ? 1 : -1;
      if (c < 7) { const d = sign * (v[r * 8 + c] - v[r * 8 + c + 1]); if (d > 2.5) good++; gap += Math.max(-20, Math.min(20, d)); }
      if (r < 7) { const d = sign * (v[r * 8 + c] - v[(r + 1) * 8 + c]); if (d > 2.5) good++; gap += Math.max(-20, Math.min(20, d)); }
    }
  }
  return good / 112 + gap / 112 / 200;
}

/** The board by its pattern of light and dark squares, and how well the pattern fits there (PATTERN_FIT);
 *  null when nothing in the picture is light and dark that way. */
export function findBoardByPattern(img: GrayImage): { box: BoardCorners; fit: number } | null {
  const v = new Float32Array(64);
  // Coarsely first, on a copy of 110 px: every size, every quarter of a square.
  const coarse = summed(img, 110);
  let best = { fit: -Infinity, x: 0, y: 0, side: 0 };
  const least = Math.max(40, Math.min(coarse.w, coarse.h) * 0.28);
  for (let side = Math.min(coarse.w, coarse.h); side >= least; side *= 0.95) {
    const step = Math.max(1, side / 32);
    for (let y = 0; y + side <= coarse.h; y += step) {
      for (let x = 0; x + side <= coarse.w; x += step) {
        const fit = fitAt(coarse.mean, v, x, y, side);
        if (fit > best.fit) best = { fit, x, y, side };
      }
    }
  }
  if (best.fit < 0.7) return null;
  // Then closely around it, on a copy of 330 px.
  const fine = summed(img, 330), f = fine.k / coarse.k;
  const at = { x: best.x * f, y: best.y * f, side: best.side * f };
  best = { fit: -Infinity, x: at.x, y: at.y, side: at.side };
  const reach = at.side / 8 / 3;
  for (let side = at.side * 0.93; side <= at.side * 1.07; side *= 1.01) {
    for (let y = at.y - reach; y <= at.y + reach; y += 1) {
      for (let x = at.x - reach; x <= at.x + reach; x += 1) {
        if (x < 0 || y < 0 || x + side > fine.w || y + side > fine.h) continue;
        const fit = fitAt(fine.mean, v, x, y, side);
        if (fit > best.fit) best = { fit, x, y, side };
      }
    }
  }
  if (best.fit === -Infinity) return null;
  const box = { x0: best.x / fine.k, y0: best.y / fine.k, x1: (best.x + best.side) / fine.k, y1: (best.y + best.side) / fine.k };
  return { box: onTheEdges(img, box), fit: best.fit };
}

/**
 * The box set on the squares' edges. The pattern is as good a fit a few pixels either way (a square's corners
 * are all its own colour until the box is well off), and a board cut a few pixels off is read worse. Where
 * two squares meet, one is light and one dark: the box is moved and sized, a tenth of a square at most, to
 * where a thin strip on each side of every such line differs most.
 */
function onTheEdges(img: GrayImage, box: BoardCorners): BoardCorners {
  const { mean, k } = summed(img, 800);
  const x0 = box.x0 * k, y0 = box.y0 * k, side = (box.x1 - box.x0) * k, reach = side / 8 / 10, strip = Math.max(1, side / 8 / 16);
  const sharp = (x: number, y: number, s: number) => {
    const t = s / 8;
    let sum = 0;
    for (let i = 0; i <= 8; i++) {
      for (let j = 0; j < 8; j++) {
        // Beside each line, in the two corners of each square along it, where a piece seldom reaches.
        for (const [from, to] of [[0.06, 0.3], [0.7, 0.94]]) {
          const a = j * t + from * t, b = j * t + to * t;
          sum += Math.abs(mean(x + i * t - strip, y + a, x + i * t, y + b) - mean(x + i * t, y + a, x + i * t + strip, y + b));
          sum += Math.abs(mean(x + a, y + i * t - strip, x + b, y + i * t) - mean(x + a, y + i * t, x + b, y + i * t + strip));
        }
      }
    }
    return sum;
  };
  let best = { score: sharp(x0, y0, side), x: x0, y: y0, side };
  for (let s = side * 0.98; s <= side * 1.02; s += side * 0.005) {
    for (let y = y0 - reach; y <= y0 + reach; y += 1) {
      for (let x = x0 - reach; x <= x0 + reach; x += 1) {
        const score = sharp(x, y, s);
        if (score > best.score) best = { score, x, y, side: s };
      }
    }
  }
  return { x0: best.x / k, y0: best.y / k, x1: (best.x + best.side) / k, y1: (best.y + best.side) / k };
}

/** The frame is looked for on a copy no larger than this: the runs of rows are compared two by two. */
const FRAME_MOST = 480;

/** The board by the square frame drawn around it: its inside. Null when no such frame is in the picture. */
export function findBoardByFrame(img: GrayImage): BoardCorners | null {
  const k = Math.max(1, Math.ceil(Math.max(img.width, img.height) / FRAME_MOST));
  const w = Math.floor(img.width / k), h = Math.floor(img.height / k), least = Math.min(w, h) * 0.28;
  // Ink anywhere in a block of the picture is ink in the copy: a frame one pixel thick is kept.
  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h * k; y++) {
    for (let x = 0; x < w * k; x++) if (img.data[y * img.width + x] < 140) ink[Math.floor(y / k) * w + Math.floor(x / k)] = 1;
  }
  // For every row (and column), its longest run of ink, breaks of two pixels allowed.
  const runs = (len: number, other: number, at: (i: number, j: number) => number) => {
    const out: { i: number; from: number; to: number }[] = [];
    for (let i = 0; i < len; i++) {
      let best = 0, bestFrom = 0, from = -1, gap = 0, last = -1;
      for (let j = 0; j <= other; j++) {
        if (j < other && at(i, j)) { if (from < 0) from = j; last = j; gap = 0; }
        else if (from >= 0 && (++gap > 2 || j === other)) { if (last - from > best) { best = last - from; bestFrom = from; } from = -1; }
      }
      if (best >= least) out.push({ i, from: bestFrom, to: bestFrom + best });
    }
    return out;
  };
  // A page photographed or scanned a little askew has its frame cross from one row to the next: a row's ink
  // is its own and its two neighbours' (and so for a column), which follows a line that drifts by a hundredth.
  const wide = (x: number, y: number) => ink[y * w + x] | (x > 0 ? ink[y * w + x - 1] : 0) | (x < w - 1 ? ink[y * w + x + 1] : 0);
  const tall = (x: number, y: number) => ink[y * w + x] | (y > 0 ? ink[(y - 1) * w + x] : 0) | (y < h - 1 ? ink[(y + 1) * w + x] : 0);
  const rows = runs(h, w, (y, x) => tall(x, y)), cols = runs(w, h, (x, y) => wide(x, y));
  const near = Math.max(2, Math.round(4 / k));
  // A dark page has a long run in every row: only rows whose runs start and end alike are a frame's top and
  // bottom, so rows are kept by where their run starts, and columns by where they stand.
  const byStart = new Map<number, typeof rows>(), rowAt = new Map<number, (typeof rows)[number]>(), colAt = new Map<number, (typeof cols)[number]>();
  for (const r of rows) { const key = Math.round(r.from / near); byStart.set(key, [...(byStart.get(key) ?? []), r]); rowAt.set(r.i, r); }
  for (const c of cols) colAt.set(c.i, c);
  const covers = (run: { from: number; to: number } | undefined, from: number, to: number) => !!run && run.from <= from + near && run.to >= to - near;
  // The frame's side at x, from the board outward: the column nearest the board that runs from top to bottom.
  // It may run on past them: a caption printed in a black bar under the board is the frame's bottom too.
  const edge = (x: number, outward: number, top: number, bottom: number, reach: number) => {
    for (let i = x - outward * reach; i !== x + outward * (reach + 1); i += outward) if (covers(colAt.get(i), top, bottom)) return i;
    return null;
  };
  let found: BoardCorners | null = null, size = 0;
  for (const top of rows) {
    // The frame's top is the last row of its line, its bottom the first of its own: the board is between
    // them. A page that is dark all over has no such rows, each is followed by one as long.
    if (covers(rowAt.get(top.i + 1), top.from, top.to)) continue;
    const key = Math.round(top.from / near);
    for (const bottom of [-3, -2, -1, 0, 1, 2, 3].flatMap((d) => byStart.get(key + d) ?? [])) {
      const side = bottom.i - top.i;
      if (side < least || side <= size) continue;
      // Askew by up to a degree, the bottom starts a little beside the top.
      const beside = Math.max(near, side * 0.018);
      if (Math.abs(top.from - bottom.from) > beside || Math.abs(top.to - bottom.to) > beside || Math.abs(top.to - top.from - side) > side * 0.06) continue;
      if (covers(rowAt.get(bottom.i - 1), bottom.from, bottom.to)) continue;
      const reach = Math.ceil(beside);
      const left = edge(Math.max(top.from, bottom.from), -1, top.i, bottom.i, reach), right = edge(Math.min(top.to, bottom.to), 1, top.i, bottom.i, reach);
      if (left === null || right === null) continue;
      // Each line was widened by a row on either side: the board starts where the line itself ends.
      found = { x0: left * k, y0: top.i * k, x1: (right + 1) * k, y1: (bottom.i + 1) * k };
      size = side;
    }
  }
  return found;
}
