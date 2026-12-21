import { describe, it, expect } from "vitest";
import { probsToPlacement } from "../src/fen";
import { withQueenTurned } from "../src/queens";
import { findBoardByFrame, findBoardByPattern } from "../src/pattern";
import { readTogether, together } from "../src/models";
import { rgbaToGray, extractTiles, TILE_INPUT_SIZE } from "../src/tiles";
import { findChessboardCorners } from "../src/detect";
import { recognizeGray } from "../src/recognize";

/** Build a [64,13] probability tensor: every square empty (class 0)
 *  at the given confidence, with optional piece overrides keyed by
 *  tile index (A1=0 .. H8=63). */
function probsFor(overrides: Record<number, { cls: number; p: number }>, emptyP = 1.0): Float32Array {
  const probs = new Float32Array(64 * 13);
  for (let i = 0; i < 64; i++) {
    const o = overrides[i];
    if (o) {
      probs[i * 13 + o.cls] = o.p;
    } else {
      probs[i * 13] = emptyP;
    }
  }
  return probs;
}

// class order: 1KQRBNPkqrbnp
const K = 1;
const k = 7;

describe("probsToPlacement", () => {
  it("reads an empty board", () => {
    const r = probsToPlacement(probsFor({}));
    expect(r.placement).toBe("8/8/8/8/8/8/8/8");
    expect(r.minConfidence).toBe(1);
    expect(r.meanConfidence).toBe(1);
  });

  it("places pieces at the right squares (A1 tile order, ranks 8..1 output)", () => {
    // e1 = rank 0, file 4 = tile 4; e8 = rank 7, file 4 = tile 60
    const r = probsToPlacement(probsFor({ 4: { cls: K, p: 0.95 }, 60: { cls: k, p: 0.9 } }));
    expect(r.placement).toBe("4k3/8/8/8/8/8/8/4K3");
    expect(r.minConfidence).toBeCloseTo(0.9, 5);
  });

  it("min and mean confidence reflect the weakest tile", () => {
    const r = probsToPlacement(probsFor({ 0: { cls: K, p: 0.4 } }, 0.8));
    expect(r.minConfidence).toBeCloseTo(0.4, 5);
    expect(r.meanConfidence).toBeCloseTo((0.4 + 63 * 0.8) / 64, 5);
  });
});

describe("rgbaToGray", () => {
  it("applies ITU-R 601 luma", () => {
    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]);
    const g = rgbaToGray(rgba, 4, 1);
    expect(g.data[0]).toBeCloseTo(0.299 * 255, 3);
    expect(g.data[1]).toBeCloseTo(0.587 * 255, 3);
    expect(g.data[2]).toBeCloseTo(0.114 * 255, 3);
    expect(g.data[3]).toBeCloseTo(255, 3);
  });
});

describe("extractTiles shape and range", () => {
  it("emits [64,1024] normalized to 0..1 even with out-of-bounds corners", () => {
    const img = { data: new Float32Array(100 * 100).fill(128), width: 100, height: 100 };
    const tiles = extractTiles(img, { x0: -10, y0: -10, x1: 110, y1: 110 });
    expect(tiles.length).toBe(64 * TILE_INPUT_SIZE);
    for (let i = 0; i < tiles.length; i += 997) {
      expect(tiles[i]).toBeGreaterThanOrEqual(0);
      expect(tiles[i]).toBeLessThanOrEqual(1);
    }
  });
});

describe("detector edge cases", () => {
  it("returns null on a uniform image", () => {
    const img = { data: new Float32Array(400 * 400).fill(90), width: 400, height: 400 };
    expect(findChessboardCorners(img)).toBeNull();
  });

  it("returns null on a tiny image without throwing", () => {
    const img = { data: new Float32Array(16 * 16).fill(0), width: 16, height: 16 };
    expect(findChessboardCorners(img)).toBeNull();
  });
});

describe("recognizeGray", () => {
  it("propagates null when no board is detected, without calling the classifier", async () => {
    const img = { data: new Float32Array(200 * 200).fill(50), width: 200, height: 200 };
    let calls = 0;
    const result = await recognizeGray(img, async () => {
      calls++;
      return probsToPlacement(probsFor({}));
    });
    expect(result).toBeNull();
    expect(calls).toBe(0);
  });
});

describe("a queen read in the wrong colour (queens.ts)", () => {
  const LABELS = "1KQRBNPkqrbnp";
  /** Likelihoods for a board given as "square piece" pairs, each sure, with some squares given by hand. */
  const probsOf = (pieces: Record<string, string>, doubts: Record<string, Record<string, number>> = {}) => {
    const probs = new Float32Array(64 * 13);
    for (let i = 0; i < 64; i++) {
      const square = "abcdefgh"[i % 8] + (1 + (i >> 3));
      const doubt = doubts[square];
      if (doubt) for (const [piece, p] of Object.entries(doubt)) probs[i * 13 + LABELS.indexOf(piece)] = p;
      else probs[i * 13 + LABELS.indexOf(pieces[square] ?? "1")] = 0.99;
    }
    return probs;
  };
  const kings = { e1: "K", e8: "k" };

  it("turns the queen the model also saw in the other colour, and keeps the other", () => {
    // The report of 2026-12-19: a white queen on a dotted dark square, seen white at 7%.
    const read = withQueenTurned(probsToPlacement(probsOf({ ...kings, d8: "q" }, { f3: { q: 0.846, Q: 0.071 } })));
    expect(read.placement).toBe("3qk3/8/8/8/8/5Q2/8/4K3");
    expect(read.queenTurned).toBe(21);
    expect(read.confidences[21]).toBeCloseTo(0.917, 3);
  });

  it("leaves two queens of one colour that the model is sure of: a promotion", () => {
    const read = withQueenTurned(probsToPlacement(probsOf({ ...kings, d8: "q", f3: "q" })));
    expect(read.placement).toBe("3qk3/8/8/8/8/5q2/8/4K3");
    expect(read.queenTurned).toBeUndefined();
  });

  it("does not choose between two queens it doubts alike", () => {
    const doubt = { q: 0.9, Q: 0.04 };
    const read = withQueenTurned(probsToPlacement(probsOf(kings, { d8: doubt, f3: doubt })));
    expect(read.queenTurned).toBeUndefined();
  });

  it("leaves a board with a queen of each colour, and one with three of one colour", () => {
    expect(withQueenTurned(probsToPlacement(probsOf({ ...kings, d8: "q" }, { d1: { Q: 0.6, q: 0.3 } }))).queenTurned).toBeUndefined();
    expect(withQueenTurned(probsToPlacement(probsOf({ ...kings, a8: "q", b8: "q" }, { f3: { q: 0.6, Q: 0.3 } }))).queenTurned).toBeUndefined();
  });
});

describe("a board found without its lines (pattern.ts)", () => {
  /** A white page with a board on it whose dark squares are `dark` grey, at (x, y), `side` wide; rows of "text" under it. */
  const page = (x: number, y: number, side: number, dark: number, frame = false) => {
    const w = 400, h = 460, data = new Float32Array(w * h).fill(255);
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 === 0) continue;
      for (let yy = Math.round(y + (r * side) / 8); yy < Math.round(y + ((r + 1) * side) / 8); yy++)
        for (let xx = Math.round(x + (c * side) / 8); xx < Math.round(x + ((c + 1) * side) / 8); xx++) data[yy * w + xx] = dark;
    }
    if (frame) {
      for (let i = -2; i <= side + 1; i++) for (const [xx, yy] of [[x + i, y - 2], [x + i, y + side + 1], [x - 2, y + i], [x + side + 1, y + i]]) data[yy * w + xx] = 0;
    }
    for (let line = 0; line < 6; line++) for (let xx = 30; xx < 370; xx++) if ((xx * 7 + line * 13) % 11 < 6) data[(y + side + 20 + line * 9) * w + xx] = 40;
    return { data, width: w, height: h };
  };

  it("finds a board whose dark squares are a pale grey, by its pattern", () => {
    const found = findBoardByPattern(page(70, 40, 256, 215));
    expect(found).not.toBeNull();
    expect(found!.fit).toBeGreaterThan(0.88);
    for (const [got, want] of [[found!.box.x0, 70], [found!.box.y0, 40], [found!.box.x1, 326], [found!.box.y1, 296]]) expect(Math.abs(got - want)).toBeLessThan(5);
  });

  it("finds no pattern on a page of text", () => {
    const text = page(70, 40, 256, 255);
    const found = findBoardByPattern(text);
    expect(found === null || found.fit < 0.88).toBe(true);
  });

  it("finds a board whose squares cannot be told apart, by its frame", () => {
    const box = findBoardByFrame(page(70, 40, 256, 254, true));
    expect(box).not.toBeNull();
    for (const [got, want] of [[box!.x0, 70], [box!.y0, 40], [box!.x1, 326], [box!.y1, 296]]) expect(Math.abs(got - want)).toBeLessThan(4);
    expect(findBoardByFrame(page(70, 40, 256, 215))).toBeNull();
  });
});

describe("two models read as one (models.ts)", () => {
  it("averages what each saw on every square, and leaves one model's answer as it is", () => {
    const a = new Float32Array([0.9, 0.1]), b = new Float32Array([0.3, 0.7]);
    expect(together([a])).toBe(a);
    expect([...together([a, b])].map((v) => Number(v.toFixed(2)))).toEqual([0.6, 0.4]);
  });
});

describe("which board recognizeGray settles on", () => {
  /** A white page with plain boards drawn on it, each [x, y, side]. */
  const page = (w: number, h: number, boards: [number, number, number][]) => {
    const data = new Float32Array(w * h).fill(255);
    for (const [x, y, side] of boards) {
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        const shade = (r + c) % 2 === 0 ? 235 : 120, t = side / 8;
        for (let yy = y + r * t; yy < y + (r + 1) * t; yy++) for (let xx = x + c * t; xx < x + (c + 1) * t; xx++) data[yy * w + xx] = shade;
      }
    }
    return { data, width: w, height: h };
  };
  /** A read with the pieces given by tile (A1 = 0), every square as sure as `p`. */
  const read = (pieces: Record<number, number>, p: number) =>
    probsToPlacement(probsFor(Object.fromEntries(Object.entries(pieces).map(([i, cls]) => [i, { cls, p }])), p));
  const K = 1, P = 6, k = 7;

  it("keeps a diagram of pawns alone over a half-read thing found after it that has a king of each colour", async () => {
    const img = page(700, 1300, [[110, 60, 480], [190, 760, 320]]);
    const order: string[] = [];
    const result = await recognizeGray(img, async (c) => {
      const top = (c.y0 + c.y1) / 2 < 650;
      order.push(top ? "top" : "bottom");
      return top ? read({ 28: P, 29: P, 36: P }, 0.95) : read({ 4: K, 60: k, 30: P }, 0.4);
    });
    expect(order[0]).toBe("top");
    expect(order).toContain("bottom");
    expect(result?.placement).toBe("8/8/8/4P3/4PP2/8/8/8");
  });

  it("still takes a position the model is sure of over an impossible read found before it", async () => {
    const img = page(700, 1300, [[110, 60, 480], [190, 760, 320]]);
    const result = await recognizeGray(img, async (c) =>
      (c.y0 + c.y1) / 2 < 650 ? read({ 28: P, 29: P, 36: P }, 0.5) : read({ 4: K, 60: k, 30: P }, 0.95));
    expect(result?.placement).toBe("4k3/8/8/8/6P1/8/8/4K3");
  });
});

describe("what two models read together (models.ts, readTogether)", () => {
  const K = 1, k = 7;
  const board = (kingAt: number, p: number, king = K) => probsFor({ [kingAt]: { cls: king, p }, 60: { cls: k, p } }, p);

  it("is as sure as the first model where the first is sure and both name the same pieces", () => {
    const read = readTogether([board(4, 0.95), board(4, 0.4)]);
    expect(read.placement).toBe("4k3/8/8/8/8/8/8/4K3");
    expect(read.minConfidence).toBeCloseTo(0.95);
    expect(read.meanConfidence).toBeCloseTo(0.675);
  });

  it("is only as sure as the two averaged where they name different pieces, or the first is not sure", () => {
    expect(readTogether([board(4, 0.95), board(4, 0.9, k)]).minConfidence).toBeLessThan(0.7);
    expect(readTogether([board(4, 0.6), board(4, 0.9)]).minConfidence).toBeCloseTo(0.75);
  });
});
