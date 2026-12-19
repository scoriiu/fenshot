import { boardness, findBlurredBoardCandidates, findChessboardCorners, rgbaToGray, snapCorners, type BoardCorners, type GrayImage } from "@scoriiu/fenshot";
import { blackMarked, possible } from "./find";
import type { Box } from "./protocol";
import type { Diagram } from "./store";

/**
 * A picture of an EPUB read as a diagram. Unlike a page of a PDF, where a board has to be looked for, the picture
 * IS the diagram: the board lies inside it and fills most of it. That is used three times here:
 *  - a board the detector places over the picture's edge is the true board slid by whole squares (the hatching of
 *    an old print does that), so it is slid back inside, and its neighbours a square away are weighed too;
 *  - what looks most like a board (the squares' own colours, no model) is read first, so a photograph or an
 *    ornament costs no read at all;
 *  - the model's likelihoods are kept for every square, so a position with two kings of one colour that the
 *    model was not sure of, or with none, is set right from what the model saw second.
 *
 * Measured 2026-12-19, four workers on a computer:
 *  - Capablanca's Chess Fundamentals from Project Gutenberg (a print of 1921 with hatched squares, 150 diagrams
 *    whose positions are known from Lichess studies of the book): 148 read, 133 exactly, 12 with one square
 *    wrong, 3 with more, in 6 s. Reading each picture as a page of a PDF (find.ts, the first way tried) gave 143
 *    read and 126 exact in 147 s: its five looks at a picture on white paper all saw the same.
 *  - six books set anew by chessage.com (clean diagrams; each picture's `alt` states its position, which the
 *    reader does not use): 2,674 of 2,675 exact, in 41 s together.
 */
/** The model alone: the 13 likelihoods of each of the 64 squares, a1 first and by rank, in the order of LABELS. */
export type Classify = (greys: GrayImage, corners: BoardCorners) => Promise<Float32Array>;

const LABELS = "1KQRBNPkqrbnp";
/** The picture is looked at with this much of its page around it (a share of the picture). */
const ROOM = 0.08;
/** A board may reach this far over an edge of its picture (a share of the picture), and is at least this much of it. */
const OVER_EDGE = 0.03, LEAST_OF_PICTURE = 0.6;
/** Squares that look less like a board than this are not read (find.ts, BOARDLIKE: the same measure). */
const BOARDLIKE = 0.6;
/** The places most like a board that the model reads. */
const READS = 6;
/** The first answer settles it when every square is this sure and its place looks this much like a board
 *  (the recognizer's own first look stops on the same two: CONFIDENCE_FLOOR and SETTLED_BOARDNESS). */
const SETTLED = 0.7, SETTLED_LIKE = 0.8;
/** A look whose squares are on average this much less sure than the surest look at the same board has no say. */
const CLOSE = 0.03;
/** A read below these is not shown as the book's position (find.ts, READABLE_MIN and READABLE_MEAN). */
const READABLE_MIN = 0.45, READABLE_MEAN = 0.85;
/** A square the model also saw a king on, this likely, becomes the king its colour lacks. */
const KING_SEEN = 0.1;
/** A second king of one colour read less surely than this is taken for the piece the model saw next. */
const KING_SURE = 0.9;
/** A queen the model also saw in the other colour, this likely, is the one turned when a side has two and the other none. */
const QUEEN_SEEN = 0.1;

const alike = (a: BoardCorners, b: BoardCorners) => {
  const near = Math.max(1.5, (a.x1 - a.x0) / 160);
  return Math.abs(a.x0 - b.x0) < near && Math.abs(a.y0 - b.y0) < near && Math.abs(a.x1 - b.x1) < near && Math.abs(a.y1 - b.y1) < near;
};

/** A place for the board slid by whole squares until it lies inside the picture; null when it cannot. */
function inside(c: BoardCorners, pic: BoardCorners): BoardCorners | null {
  const side = c.x1 - c.x0, tile = side / 8;
  if (side < Math.min(pic.x1 - pic.x0, pic.y1 - pic.y0) * LEAST_OF_PICTURE || Math.abs(side - (c.y1 - c.y0)) > side * 0.12) return null;
  const slide = (lo: number, hi: number, from: number, to: number) => {
    const give = (to - from) * OVER_EDGE;
    const by = lo < from - give ? Math.ceil((from - give - lo) / tile) * tile : hi > to + give ? -Math.ceil((hi - to - give) / tile) * tile : 0;
    return lo + by < from - give || hi + by > to + give ? null : by;
  };
  const dx = slide(c.x0, c.x1, pic.x0, pic.x1), dy = slide(c.y0, c.y1, pic.y0, pic.y1);
  return dx === null || dy === null ? null : { x0: c.x0 + dx, y0: c.y0 + dy, x1: c.x1 + dx, y1: c.y1 + dy };
}

/** The detector's first answer, as it stands and set on the grid's lines. */
function firstLook(greys: GrayImage): BoardCorners[] {
  const raw = findChessboardCorners(greys);
  return raw ? [raw, snapCorners(greys, raw)] : [];
}

/** Where the board may be in the picture, the most board-like first: every place seen, and those a square away. */
function places(greys: GrayImage, pic: BoardCorners, seen: BoardCorners[]): BoardCorners[] {
  const out: { box: BoardCorners; like: number }[] = [];
  const weigh = (box: BoardCorners | null) => {
    if (!box || out.some((o) => alike(o.box, box))) return;
    const like = boardness(greys, box);
    if (like >= BOARDLIKE) out.push({ box, like });
  };
  for (const c of seen) {
    const tile = (c.x1 - c.x0) / 8;
    // The place itself, and the places a square away: a slid grid keeps its colouring, so only its look tells.
    for (const dy of [0, -1, 1]) for (const dx of [0, -1, 1]) weigh(inside({ x0: c.x0 + dx * tile, y0: c.y0 + dy * tile, x1: c.x1 + dx * tile, y1: c.y1 + dy * tile }, pic));
  }
  return out.sort((a, b) => b.like - a.like).map((o) => o.box);
}

interface Read { pieces: string[]; sure: number[]; mean: number }

/** The likeliest piece of every square (a1 first), with one king of each colour when the model saw one at all. */
function decode(probs: Float32Array): Read {
  const pick = (i: number, not = -1) => {
    let best = 0;
    for (let c = 0; c < 13; c++) if (c !== not && probs[i * 13 + c] > probs[i * 13 + best]) best = c;
    return best === not ? 0 : best;
  };
  const best = Array.from({ length: 64 }, (_, i) => pick(i));
  for (const king of [LABELS.indexOf("K"), LABELS.indexOf("k")]) {
    const likely = (i: number) => probs[i * 13 + king];
    const on = best.map((c, i) => (c === king ? i : -1)).filter((i) => i >= 0);
    if (on.length > 1) {
      // A second king the model is sure of stays: a book may show a king on two squares to say "here or there"
      // (Nimzowitsch's My System does, on seven diagrams).
      const keep = on.reduce((a, b) => (likely(b) > likely(a) ? b : a));
      for (const i of on) if (i !== keep && likely(i) < KING_SURE) best[i] = pick(i, king);
    } else if (!on.length) {
      // Only on a square that holds a piece: an empty square the model half-saw a king on is print, not a king.
      const seat = best.map((c, i) => (c !== 0 && LABELS[c].toLowerCase() !== "k" ? i : -1)).filter((i) => i >= 0).reduce((a, b) => (a < 0 || likely(b) > likely(a) ? b : a), -1);
      if (seat >= 0 && likely(seat) >= KING_SEEN) best[seat] = king;
    }
  }
  // Two queens of one colour and none of the other is nearly always one queen read in the wrong colour (an old
  // print draws the two much alike): the one the model also saw as the other colour's is turned.
  for (const [mine, other] of [[LABELS.indexOf("Q"), LABELS.indexOf("q")], [LABELS.indexOf("q"), LABELS.indexOf("Q")]]) {
    const on = best.map((c, i) => (c === mine ? i : -1)).filter((i) => i >= 0);
    if (on.length !== 2 || best.includes(other)) continue;
    const turn = probs[on[0] * 13 + other] > probs[on[1] * 13 + other] ? on[0] : on[1];
    if (probs[turn * 13 + other] >= QUEEN_SEEN) best[turn] = other;
  }
  const sure = best.map((c, i) => probs[i * 13 + c]);
  return { pieces: best.map((c) => LABELS[c]), sure, mean: sure.reduce((a, b) => a + b, 0) / 64 };
}

/** A placement (the eighth rank first) from pieces told a1 first. */
const placementOf = (pieces: string[]) => Array.from({ length: 8 }, (_, r) => pieces.slice((7 - r) * 8, (8 - r) * 8).join("").replace(/1+/g, (m) => String(m.length))).join("/");

/** A read as the diagram it is, its box in fractions of the page; Black to move when a mark beside it says so. */
function diagramOf(page: OffscreenCanvas, x: number, y: number, box: BoardCorners, read: Read): Diagram {
  const { width: w, height: h } = page;
  const d: Diagram = { x0: (x + box.x0) / w, y0: (y + box.y0) / h, x1: (x + box.x1) / w, y1: (y + box.y1) / h, placement: placementOf(read.pieces), flipped: false, min: Math.min(...read.sure), mean: read.mean };
  return blackMarked(page, x + box.x0, y + box.y0, x + box.x1, y + box.y1) ? { ...d, turn: "b" } : d;
}

/**
 * What the reads of several places say together. Places a quarter of a square apart are the same board seen
 * twice: what the model saw in each is added up, so a square one look got wrong is outvoted. Of several boards, a
 * possible position goes first, then the board more looks agree on, then the surer one (find.ts, agreed: the same
 * order).
 */
async function agreed(where: BoardCorners[], ask: (box: BoardCorners) => Promise<Float32Array>): Promise<{ read: Read; box: BoardCorners } | null> {
  const groups: { box: BoardCorners; probs: Float32Array[] }[] = [];
  for (const box of where) {
    const probs = await ask(box), near = (box.x1 - box.x0) / 32;
    const group = groups.find((g) => Math.abs(g.box.x0 - box.x0) < near && Math.abs(g.box.y0 - box.y0) < near && Math.abs(g.box.x1 - box.x1) < near && Math.abs(g.box.y1 - box.y1) < near);
    if (group) group.probs.push(probs); else groups.push({ box, probs: [probs] });
  }
  let best: { read: Read; box: BoardCorners } | null = null, bestOrder: number[] = [];
  for (const { box, probs } of groups) {
    // Of the looks at one board, only those about as sure as the surest have a say: a look a little out of place
    // reads pieces half off their squares, and its doubt is not a second opinion.
    const reads = probs.map((p) => ({ p, read: decode(p) })), top = Math.max(...reads.map((r) => r.read.mean));
    const voters = reads.filter((r) => r.read.mean >= top - CLOSE);
    const sum = new Float32Array(64 * 13);
    for (const { p } of voters) for (let i = 0; i < sum.length; i++) sum[i] += p[i] / voters.length;
    const read = decode(sum), order = [Number(possible(placementOf(read.pieces))), probs.length, read.mean];
    const i = order.findIndex((v, n) => v !== bestOrder[n]);
    if (!best || (i >= 0 && order[i] > bestOrder[i])) { best = { read, box }; bestOrder = order; }
  }
  return best;
}

/**
 * The diagram a picture is, the picture standing at `at` (fractions) on the page handed over; null when the
 * picture is no diagram or cannot be read. Its box is in fractions of the page.
 */
export async function readFigure(classify: Classify, page: OffscreenCanvas, at: Box): Promise<Diagram | null> {
  const { width: w, height: h } = page;
  const pw = (at.x1 - at.x0) * w, ph = (at.y1 - at.y0) * h;
  const x = Math.max(0, Math.round(at.x0 * w - pw * ROOM)), y = Math.max(0, Math.round(at.y0 * h - ph * ROOM));
  const cw = Math.min(w, Math.round(at.x1 * w + pw * ROOM)) - x, ch = Math.min(h, Math.round(at.y1 * h + ph * ROOM)) - y;
  if (cw < 16 || ch < 16) return null;
  const crop = new OffscreenCanvas(cw, ch);
  const pen = crop.getContext("2d", { willReadFrequently: true });
  if (!pen) return null;
  pen.drawImage(page, x, y, cw, ch, 0, 0, cw, ch);
  const greys = rgbaToGray(pen.getImageData(0, 0, cw, ch).data, cw, ch);
  const pic = { x0: at.x0 * w - x, y0: at.y0 * h - y, x1: at.x1 * w - x, y1: at.y1 * h - y };
  const asked = new Map<BoardCorners, Float32Array>();
  const ask = async (box: BoardCorners) => asked.get(box) ?? asked.set(box, await classify(greys, box)).get(box)!;
  // A clean print is settled by the detector's first answer: where it lies in the picture as found, looks like a
  // board and reads as a position a game can hold with every square sure, nothing more is asked.
  const first = firstLook(greys);
  for (const box of first) {
    const kept = inside(box, pic);
    if (!kept || !alike(kept, box) || boardness(greys, box) < SETTLED_LIKE) continue;
    const read = decode(await ask(box));
    if (Math.min(...read.sure) >= SETTLED && possible(placementOf(read.pieces))) return diagramOf(page, x, y, box, read);
  }
  const where = places(greys, pic, [...first, ...findBlurredBoardCandidates(greys, first)]).slice(0, READS).map((box) => first.find((f) => alike(f, box)) ?? box);
  const best = await agreed(where, ask);
  if (!best) return null;
  const { read, box } = best, placement = placementOf(read.pieces);
  // Not a position no game can hold that the model is also unsure of (find.ts, readPicture: the same rule).
  if (placement === "8/8/8/8/8/8/8/8" || read.mean < READABLE_MEAN || (Math.min(...read.sure) < READABLE_MIN && !possible(placement))) return null;
  return diagramOf(page, x, y, box, read);
}
