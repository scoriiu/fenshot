/**
 * pdf.js, loaded only when a book is opened (it is 1 MB): a document from a file, and a page drawn to a canvas at
 * a width in pixels. Everything happens in the browser; no part of a book leaves the device.
 */
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import type { Box } from "./protocol";

export type Doc = PDFDocumentProxy;
let lib: Promise<typeof import("pdfjs-dist")> | null = null;

function pdfjs() {
  lib ??= import("pdfjs-dist").then((m) => {
    m.GlobalWorkerOptions.workerSrc = config.workerSrc;
    return m;
  });
  return lib;
}

/** Where pdf.js's worker and the files it fetches as a book needs them are (the site says: ReaderHost.pdf). */
let config = { workerSrc: "", assets: "/pdfjs/" };
export function configurePdf(next: { workerSrc: string; assets: string }): void {
  config = { ...next, assets: next.assets.endsWith("/") ? next.assets : `${next.assets}/` };
}
const fetched = () => ({ wasmUrl: `${config.assets}wasm/`, cMapUrl: `${config.assets}cmaps/`, cMapPacked: true, standardFontDataUrl: `${config.assets}standard_fonts/`, iccUrl: `${config.assets}iccs/` });

export async function openPdf(file: Blob): Promise<Doc> {
  const { getDocument } = await pdfjs();
  return getDocument({ data: await file.arrayBuffer(), ...fetched() }).promise;
}

/** A page's height over its width. */
export async function ratioOf(doc: Doc, n: number): Promise<number> {
  const v = (await doc.getPage(n)).getViewport({ scale: 1 });
  return v.height / v.width;
}

/** Draw page `n` on `canvas`, `width` pixels wide. The returned task can be cancelled when the page scrolls away. */
export async function drawPage(doc: Doc, n: number, width: number, canvas: HTMLCanvasElement): Promise<RenderTask> {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / base.width });
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  return page.render({ canvas, viewport });
}

/** The book's own list of chapters, each with the page it opens on. Empty when the PDF has none. */
export async function chaptersOf(doc: Doc): Promise<{ title: string; page: number; depth: number }[]> {
  const out: { title: string; page: number; depth: number }[] = [];
  type Item = { title: string; dest: string | unknown[] | null; items?: Item[] };
  const walk = async (items: Item[], depth: number) => {
    for (const item of items) {
      try {
        const dest = typeof item.dest === "string" ? await doc.getDestination(item.dest) : item.dest;
        const ref = Array.isArray(dest) ? dest[0] : null;
        if (ref && typeof ref === "object") out.push({ title: item.title.trim(), page: (await doc.getPageIndex(ref as never)) + 1, depth });
      } catch { /* a chapter that points nowhere is left out */ }
      if (item.items?.length && depth < 1) await walk(item.items, depth + 1);
    }
  };
  const outline = (await doc.getOutline()) as Item[] | null;
  if (outline) await walk(outline, 0);
  return out;
}

/** "Black to play" as a caption ends its line: "forcing Black to play 6…Kd8" in the author's prose is not one. */
const caption = (words: string) => new RegExp(`(${words})[\\s.!:]*$`);
const BLACK_MOVES = caption("black to (move|play)|black'?s move|schwarz am zug|schwarz zieht|trait aux noirs|les noirs jouent|juegan (las )?negras|negras juegan|mueven (las )?negras|negrul (muta|la mutare)|mut[aă] negrul|il nero muove|muove il nero|tocca al nero|zwart aan zet|pretas jogam|jogam as pretas|ход ч[её]рных|ч[её]рные начинают");
const WHITE_MOVES = caption("white to (move|play)|white'?s move|wei(ss|ß) am zug|wei(ss|ß) zieht|trait aux blancs|les blancs jouent|juegan (las )?blancas|blancas juegan|mueven (las )?blancas|albul (muta|la mutare)|mut[aă] albul|il bianco muove|muove il bianco|tocca al bianco|wit aan zet|brancas jogam|jogam as brancas|ход белых|белые начинают");

/** Who is to move, when a line of the book's text is such a caption ("Black to play."); null when it is not one. */
export function turnSaid(line: string): "w" | "b" | null {
  const text = line.toLowerCase().normalize("NFC").trim();
  if (BLACK_MOVES.test(text)) return "b";
  if (WHITE_MOVES.test(text)) return "w";
  return null;
}

/** A piece of a page's text and where it starts, in fractions of the page. */
export interface Word { text: string; fx: number; fy: number }

/** A page's text, read once for all of its diagrams. Empty for a scan. */
export async function wordsOf(doc: Doc, n: number): Promise<Word[]> {
  const page = await doc.getPage(n);
  const view = page.getViewport({ scale: 1 });
  const out: Word[] = [];
  for (const item of (await page.getTextContent()).items) {
    if (!("str" in item) || !item.str.trim()) continue;
    const [x, y] = view.convertToViewportPoint(item.transform[4], item.transform[5]);
    out.push({ text: item.str, fx: x / view.width, fy: y / view.height });
  }
  return out;
}

/**
 * Who is to move in a diagram, when the book says so in the words beside it ("Black to play"): the nearest such
 * words under the board, or over it. Null when the page has no text (a scan) or says nothing.
 * `box` is the diagram in fractions of the page.
 */
export function turnNear(words: Word[], box: { x0: number; y0: number; x1: number; y1: number }): "w" | "b" | null {
  const side = box.x1 - box.x0, height = box.y1 - box.y0;
  const near: { gap: number; text: string }[] = [];
  for (const { text, fx, fy } of words) {
    if (fx < box.x0 - side * 0.6 || fx > box.x1 + side * 0.2) continue;
    const gap = fy > box.y1 ? fy - box.y1 : fy < box.y0 ? (box.y0 - fy) * 1.5 : null;
    if (gap !== null && gap < height * 0.7) near.push({ gap, text });
  }
  near.sort((a, b) => a.gap - b.gap);
  for (const { text } of near) {
    const said = turnSaid(text);
    if (said) return said;
  }
  return null;
}

/** The book's first page as a small picture, for its card in the library. */
export async function coverOf(doc: Doc): Promise<string | undefined> {
  try {
    const canvas = document.createElement("canvas");
    await (await drawPage(doc, 1, 192, canvas)).promise;
    return canvas.toDataURL("image/jpeg", 0.72);
  } catch {
    return undefined;
  }
}

/**
 * Which side a diagram is printed from, when the page carries the board's coordinates as text: "black" when the
 * rank numbers beside it run 1 to 8 downwards or the file letters under it run h to a, "white" the other way,
 * null when the page says nothing (the coordinates are part of a picture, or there are none).
 * `box` is the diagram in fractions of the page.
 */
export function sideBelow(words: Word[], box: { x0: number; y0: number; x1: number; y1: number }): "white" | "black" | null {
  const side = box.x1 - box.x0, height = box.y1 - box.y0;
  const at = new Map<string, { fx: number; fy: number }>();
  for (const { text, fx, fy } of words) {
    const mark = text.trim().toLowerCase();
    if (!/^[a-h1-8]$/.test(mark)) continue;
    const beside = fy > box.y0 - height * 0.05 && fy < box.y1 + height * 0.1 && (Math.abs(fx - box.x0) < side * 0.18 || Math.abs(fx - box.x1) < side * 0.18);
    const under = fx > box.x0 - side * 0.05 && fx < box.x1 + side * 0.05 && (Math.abs(fy - box.y1) < height * 0.18 || Math.abs(fy - box.y0) < height * 0.18);
    if (/[1-8]/.test(mark) ? beside : under) at.set(mark, { fx, fy });
  }
  const one = at.get("1"), eight = at.get("8"), a = at.get("a"), h = at.get("h");
  if (one && eight && Math.abs(one.fy - eight.fy) > height * 0.5) return one.fy > eight.fy ? "white" : "black";
  if (a && h && Math.abs(a.fx - h.fx) > side * 0.5) return a.fx < h.fx ? "white" : "black";
  return null;
}

type Matrix = [number, number, number, number, number, number];
const times = (m: Matrix, t: Matrix): Matrix => [m[0] * t[0] + m[2] * t[1], m[1] * t[0] + m[3] * t[1], m[0] * t[2] + m[2] * t[3], m[1] * t[2] + m[3] * t[3], m[0] * t[4] + m[2] * t[5] + m[4], m[1] * t[4] + m[3] * t[5] + m[5]];

/**
 * Where the PDF itself places pictures shaped like a diagram on page `n`, in fractions of the page. A scanned
 * book put through text recognition keeps its words as text and each diagram as a picture of its own, and the
 * file says where each picture stands (measured 2026-12-09 on such a copy of a book of 362 pages: 803 diagrams,
 * of which looking at the page found 78; read where the file places them, 52 of 57 on the first pages).
 * A picture that fills the page (a scan with no text) or a small or long one (an ornament, a rule) is not one.
 */
export async function diagramPictures(doc: Doc, n: number): Promise<Box[]> {
  const { OPS } = await pdfjs();
  const page = await doc.getPage(n);
  const view = page.getViewport({ scale: 1 });
  const { fnArray, argsArray } = await page.getOperatorList();
  const painted = new Set<number>([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject]);
  const stack: Matrix[] = [], out: Box[] = [];
  let at: Matrix = [1, 0, 0, 1, 0, 0];
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i], args = argsArray[i] as unknown[] | null;
    if (fn === OPS.save) stack.push(at);
    else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) at = stack.pop() ?? at;
    else if (fn === OPS.transform && args?.length === 6) at = times(at, args as Matrix);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(at); if (args?.[0]) at = times(at, Array.from(args[0] as ArrayLike<number>) as Matrix); }
    else if (painted.has(fn)) {
      // A picture is drawn on the unit square, wherever the matrix in force puts it.
      const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => view.convertToViewportPoint(at[0] * x + at[2] * y + at[4], at[1] * x + at[3] * y + at[5]));
      const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), w = x1 - x0, h = y1 - y0;
      if (w > view.width * 0.12 && w < view.width * 0.85 && w / h > 0.75 && w / h < 1.35) out.push({ x0: x0 / view.width, y0: y0 / view.height, x1: x1 / view.width, y1: y1 / view.height });
    }
  }
  return out;
}
