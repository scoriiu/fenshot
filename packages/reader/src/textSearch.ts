/**
 * Search in a book's own text (founder 2026-12-07: "add a search in the pdf on the left side"). A page is drawn as
 * a picture, so the browser's own search finds nothing on it: here pdf.js gives each page's text with where each
 * piece of it stands, read once for the book on the first search and kept while the book is open. A scan has no
 * text, and says so. Everything stays in the browser, like the book.
 */
import type { Doc } from "./pdf";
import type { Box } from "./protocol";

/** One piece of a page's text and the box it fills, in fractions of the page. */
export interface Piece { text: string; box: Box }
export interface PageText { page: number; pieces: Piece[] }
/** A place the words were found: its page, and a box for each piece of text it spans. */
export interface Hit { page: number; boxes: Box[] }

/** Capitals, accents and runs of spaces do not count: "Échec" is found by "echec", "two  words" by "two words". */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ");
}

/**
 * Every place `query` stands on a page, across the pieces of text it spans. Pieces are joined by a space, as a
 * line's words are. Where in a piece the words start is told by their share of its letters: close enough to mark
 * them, as a piece is a run of text in one font.
 */
export function hitsOn(page: PageText, query: string): Hit[] {
  const q = fold(query).trim();
  if (!q) return [];
  let all = "";
  const starts: number[] = [];
  const folded = page.pieces.map((p) => fold(p.text));
  folded.forEach((f, i) => { starts.push(all.length); all += f + (i < folded.length - 1 ? " " : ""); });
  const pieceAt = (at: number): number => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= at) lo = mid; else hi = mid - 1; }
    return lo;
  };
  const hits: Hit[] = [];
  for (let at = all.indexOf(q); at >= 0; at = all.indexOf(q, at + q.length)) {
    const end = at + q.length, boxes: Box[] = [];
    for (let i = pieceAt(at); i < page.pieces.length && starts[i] < end; i++) {
      const len = Math.max(1, folded[i].length), { box } = page.pieces[i];
      const from = Math.max(0, at - starts[i]) / len, to = Math.min(len, end - starts[i]) / len;
      if (to <= from) continue;
      const w = box.x1 - box.x0;
      boxes.push({ x0: box.x0 + w * from, y0: box.y0, x1: box.x0 + w * to, y1: box.y1 });
    }
    if (boxes.length) hits.push({ page: page.page, boxes });
  }
  return hits;
}

/** A page's text as pieces with their boxes. Empty for a page that is a picture. */
export async function textOf(doc: Doc, n: number): Promise<PageText> {
  const page = await doc.getPage(n);
  const view = page.getViewport({ scale: 1 });
  const pieces: Piece[] = [];
  for (const item of (await page.getTextContent()).items) {
    if (!("str" in item) || !item.str.trim()) continue;
    const [a, b, , d, e, f] = item.transform as number[];
    // The size of the type: the height pdf.js gives, else the length of the glyphs' upward axis.
    const size = item.height || Math.hypot(b, d) || Math.abs(a);
    const [x0, yBase] = view.convertToViewportPoint(e, f);
    const [x1, yTop] = view.convertToViewportPoint(e + item.width, f + size);
    pieces.push({
      text: item.str,
      box: { x0: Math.min(x0, x1) / view.width, y0: Math.min(yBase, yTop) / view.height, x1: Math.max(x0, x1) / view.width, y1: Math.max(yBase, yTop) / view.height },
    });
  }
  return { page: n, pieces };
}

/**
 * The book's text, read page by page the first time it is searched, and kept for that book. `onRead` tells how
 * many pages are read, for a book of hundreds of pages takes a moment.
 */
const books = new WeakMap<Doc, Promise<PageText[]>>();
export function bookText(doc: Doc, onRead?: (done: number) => void): Promise<PageText[]> {
  let read = books.get(doc);
  if (!read) {
    read = (async () => {
      const out: PageText[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        try { out.push(await textOf(doc, n)); } catch { out.push({ page: n, pieces: [] }); }
        onRead?.(n);
      }
      return out;
    })();
    books.set(doc, read);
  }
  return read;
}
