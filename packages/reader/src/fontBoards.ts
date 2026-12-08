import { flipPlacement } from "@scoriiu/fenshot";
import type { Doc } from "./pdf";
import type { Diagram } from "./store";

/**
 * Diagrams typeset in a chess font, read from the page's text: exact, with no picture to guess from (founder
 * 2026-12-08, a reader on Reddit: "only picked out 1/10 ish" of Mayhem in the Morra!, a Quality Chess book whose
 * diagrams are set in Chess Merida with hatched dark squares the board finder barely sees).
 *
 * The chess fonts books use (Merida, Alpha, Leipzig and their kin) share one layout: a square is one character,
 * as wide as a line is high. Lowercase is a piece on a light square, uppercase on a dark one: p n b r q k for
 * White, o m v t w l for Black. An empty dark square is "+", an empty light one a space. Around the board, the
 * border carries the rank numbers (À for 1 to Ç for 8) and the file letters (È for a to Ï for h). A symbol font
 * often places all of this 0xF000 higher.
 *
 * A board is taken only when its 32 dark squares are all there, each a dark square's character, on a grid of
 * equal squares: no line of prose looks like that.
 */
const WHITE = "pnbrqk", BLACK = "omvtwl", FEN = "pnbrqk";
const RANK_1 = 0xc0, FILE_A = 0xc8;

/** One character of a page, where it stands in page points, y growing downwards. */
export interface Glyph { ch: string; x: number; y: number; w: number }

const plain = (ch: string) => { const c = ch.charCodeAt(0); return c >= 0xf020 && c <= 0xf0ff ? String.fromCharCode(c - 0xf000) : ch; };

/** A square's character: its piece in FEN (or "" for none), and whether it is drawn on a dark square. */
function square(ch: string): { piece: string; dark: boolean } | null {
  if (ch === "+") return { piece: "", dark: true };
  if (ch === " ") return { piece: "", dark: false };
  const lower = ch.toLowerCase(), dark = ch !== lower;
  if (WHITE.includes(lower)) return { piece: FEN[WHITE.indexOf(lower)].toUpperCase(), dark };
  if (BLACK.includes(lower)) return { piece: FEN[BLACK.indexOf(lower)], dark };
  return null;
}

const near = (a: number, b: number, size: number) => Math.abs(a - b) < size * 0.25;

/** The lines of glyphs as wide as `size`, top to bottom, each sorted left to right. */
function linesOf(glyphs: Glyph[], size: number): Glyph[][] {
  const lines: Glyph[][] = [];
  for (const g of [...glyphs].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const line = lines.find((l) => near(l[0].y, g.y, size));
    if (line) line.push(g); else lines.push([g]);
  }
  return lines.map((l) => l.sort((a, b) => a.x - b.x)).sort((a, b) => a[0].y - b[0].y);
}

/** The board whose top rank is `lines[at]`, its squares starting at `left`, or null when it is not one. */
function boardAt(lines: Glyph[][], at: number, left: number, size: number): { rows: string[]; marks: Glyph[] } | null {
  const rows: string[] = [], marks: Glyph[] = [];
  for (let r = 0; r < 8; r++) {
    const line = lines[at + r];
    if (!line || (r && !near(line[0].y - lines[at + r - 1][0].y, size, size))) return null;
    const cells: string[] = Array(8).fill("");
    let darks = 0;
    for (const g of line) {
      const col = Math.round((g.x - left) / size);
      if (col < 0 || col > 7 || !near(g.x, left + col * size, size)) { if (col === -1 || col === 8) marks.push(g); continue; }
      const sq = square(g.ch);
      const darkHere = (r + col) % 2 === 1;
      if (!sq || sq.dark !== darkHere) return null;
      if (darkHere) darks++;
      cells[col] = sq.piece;
    }
    if (darks !== 4) return null;
    rows.push(cells.map((p) => p || "1").join("").replace(/1+/g, (m) => String(m.length)));
  }
  return { rows, marks };
}

/** Printed from Black's side: the rank numbers beside the board run 1 at the top, or the file letters h first. */
function fromBlack(marks: Glyph[], below: Glyph[]): boolean {
  const rank = marks.map((g) => g.ch.charCodeAt(0) - RANK_1).filter((n) => n >= 0 && n < 8);
  if (rank.length >= 2) return rank[0] < rank[rank.length - 1];
  const file = below.map((g) => g.ch.charCodeAt(0) - FILE_A).filter((n) => n >= 0 && n < 8);
  return file.length >= 2 && file[0] > file[file.length - 1];
}

/** The boards whose top rank is the line `at`: one, or several side by side. */
function boardsFrom(lines: Glyph[][], at: number, size: number, width: number, height: number): Diagram[] {
  const found: Diagram[] = [], taken: [number, number][] = [];
  for (const x of [...new Set(lines[at].filter((g) => square(g.ch)).map((g) => g.x))].sort((a, b) => a - b)) {
    if (taken.some(([a, b]) => x > a - size / 2 && x < b)) continue;
    for (let col = 0; col < 8; col++) {
      const left = x - col * size, board = boardAt(lines, at, left, size);
      if (!board) continue;
      const top = lines[at][0].y - size * 0.8;
      const below = (lines[at + 8] ?? []).filter((g) => g.x > left - size * 0.5 && g.x < left + size * 8);
      const printed = board.rows.join("/"), black = fromBlack(board.marks, below);
      found.push({ x0: left / width, y0: top / height, x1: (left + size * 8) / width, y1: (top + size * 8) / height,
        placement: black ? flipPlacement(printed) : printed, flipped: black, min: 1, mean: 1 });
      taken.push([left, left + size * 8]);
      break;
    }
  }
  return found;
}

/** The boards on a page, from its glyphs. `width` and `height`: the page's, in the glyphs' units. */
export function boardsFromGlyphs(all: Glyph[], width: number, height: number): Diagram[] {
  const glyphs = all.map((g) => ({ ...g, ch: plain(g.ch) })).filter((g) => square(g.ch) || (g.ch.charCodeAt(0) >= RANK_1 && g.ch.charCodeAt(0) < FILE_A + 8));
  const out: Diagram[] = [];
  for (const size of new Set(glyphs.filter((g) => g.ch === "+").map((g) => Math.round(g.w * 10) / 10))) {
    const lines = linesOf(glyphs.filter((g) => Math.abs(g.w - size) < size * 0.05), size);
    for (let at = 0; at + 8 <= lines.length; at++) {
      const found = boardsFrom(lines, at, size, width, height);
      if (found.length) { out.push(...found); at += 7; }
    }
  }
  return out;
}

/** The boards set in a chess font on page `n`; none for a scan or a book whose diagrams are pictures. */
export async function fontBoards(doc: Doc, n: number): Promise<Diagram[]> {
  const page = await doc.getPage(n);
  const view = page.getViewport({ scale: 1 });
  const glyphs: Glyph[] = [];
  for (const item of (await page.getTextContent()).items) {
    if (!("str" in item) || !item.str) continue;
    const chars = [...item.str];
    const w = item.width / chars.length;
    if (!(w > 0)) continue;
    const [x, y] = view.convertToViewportPoint(item.transform[4], item.transform[5]);
    chars.forEach((ch, i) => glyphs.push({ ch, x: x + i * w, y, w }));
  }
  return boardsFromGlyphs(glyphs, view.width, view.height);
}
