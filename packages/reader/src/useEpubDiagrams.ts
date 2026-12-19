import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useReaderHost, useTrack } from "./host";
import type { Epub } from "./epub";
import type { Figure } from "./epubDom";
import { FINDER, type Box } from "./protocol";
import { openSearch, type Search } from "./search";
import { allDiagrams, saveDiagrams, type Diagram } from "./store";
import { inReadingOrder, nextPage, same, type Spot } from "./useDiagrams";
import { LEAST_SIDE } from "./useEpubView";

/**
 * The diagrams of an EPUB: its pictures, read one by one by the same search as a PDF's pages (worker.ts), in the
 * same order of priority (useDiagrams): the picture the reader presses first, then the part he reads, then on
 * from there. What is found is kept on this device by part, as a PDF's by page, so a book opened again has its
 * diagrams at once.
 *
 * A picture is set on a page of its own before it is read: the finder was made for diagrams on a book's page (a
 * board takes a share of the page, the picture's place is a hint, a mark beside the board says who is to move),
 * and a picture that is the diagram alone would look to it like a board as wide as the page, which it refuses.
 */
/** A picture longer than this (and one smaller than LEAST_SIDE) is an ornament or a piece in a line of text, not a diagram. */
const MOST_RATIO = 1.8;
/** The page a picture is set on is this much wider than the picture: its board is then about half the page. */
const PAGE_OVER_PICTURE = 2;
/** A small picture is drawn at least this wide (a board of 160 px has squares of 20). */
const LEAST_WIDTH = 360;
const STILL_MS = 400;
const PHONE_AHEAD = 20, PHONE_BEHIND = 2;
const GIVE_UP = 5;

/** A picture of the book as a bitmap: drawn by the browser itself when it cannot decode it directly (an SVG). */
async function bitmapOf(blob: Blob): Promise<ImageBitmap | null> {
  try { return await createImageBitmap(blob); } catch { /* an SVG, or a format only an <img> decodes */ }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || 800;
    canvas.height = img.naturalHeight || 800;
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await createImageBitmap(canvas);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The picture set on a white page, and where it stands on it (fractions of the page). */
async function onAPage(picture: ImageBitmap, sheet: HTMLCanvasElement): Promise<{ page: ImageBitmap; at: Box }> {
  const k = Math.max(1, LEAST_WIDTH / picture.width);
  const w = Math.round(picture.width * k), h = Math.round(picture.height * k);
  const pageW = Math.round(w * PAGE_OVER_PICTURE), pageH = Math.round(h + w * 0.5);
  sheet.width = pageW;
  sheet.height = pageH;
  const pen = sheet.getContext("2d")!;
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, pageW, pageH);
  const x = Math.round((pageW - w) / 2), y = Math.round((pageH - h) / 2);
  pen.drawImage(picture, x, y, w, h);
  picture.close();
  return { page: await createImageBitmap(sheet), at: { x0: x / pageW, y0: y / pageH, x1: (x + w) / pageW, y1: (y + h) / pageH } };
}

/** A diagram found on the page a picture was set on, with its box in fractions of the picture. */
function inPicture(d: Diagram, at: Box, figure: Figure): Diagram {
  const w = at.x1 - at.x0, h = at.y1 - at.y0;
  const box = { x0: (d.x0 - at.x0) / w, y0: (d.y0 - at.y0) / h, x1: (d.x1 - at.x0) / w, y1: (d.y1 - at.y0) / h };
  return { ...d, ...box, image: figure.image, ...(figure.turn ? { turn: figure.turn } : {}) };
}

export function useEpubDiagrams(epub: Epub, bookId: string, figures: Figure[][], part: number, pane: RefObject<HTMLDivElement | null>) {
  const parts = figures.length;
  const total = useMemo(() => figures.reduce((n, list) => n + list.length, 0), [figures]);
  const { searchWorker, recognition } = useReaderHost();
  const count = useTrack();
  const [found, setFound] = useState<Map<number, Diagram[]>>(new Map());
  /** Pictures looked at so far, of all the book's. */
  const [searched, setSearched] = useState(0);
  const [busy, setBusy] = useState(true);
  const search = useRef<Search | null>(null);
  const asks = useRef<(() => Promise<void>)[]>([]);
  const wake = useRef<() => void>(() => {});
  const sheet = useRef<HTMLCanvasElement>(null as unknown as HTMLCanvasElement);
  sheet.current ??= document.createElement("canvas");
  const now = useRef(part);
  useEffect(() => { now.current = part; wake.current(); }, [part]);

  const show = useCallback((n: number, list: Diagram[]) => {
    setFound((old) => {
      const known = old.get(n) ?? [], fresh = list.filter((d) => !known.some((k) => same(k, d)));
      return fresh.length ? new Map(old).set(n, [...known, ...fresh]) : old;
    });
  }, []);

  /** Every diagram in one picture of the book; none when it is not one (too small, too long, not a board). */
  const readFigure = useCallback(async (s: Search, figure: Figure, onFound?: (d: Diagram) => void): Promise<Diagram[]> => {
    const blob = epub.blob(figure.path);
    const picture = blob && (await bitmapOf(blob));
    if (!picture) return [];
    const { width, height } = picture;
    if (Math.min(width, height) < LEAST_SIDE || Math.max(width, height) / Math.min(width, height) > MOST_RATIO) { picture.close(); return []; }
    const { page, at } = await onAPage(picture, sheet.current);
    const list = await s.page(page, (d) => onFound?.(inPicture(d, at, figure)), [at]);
    return list.map((d) => inPicture(d, at, figure));
  }, [epub]);

  useEffect(() => {
    const s = openSearch(searchWorker(), recognition);
    search.current = s;
    let gone = false, moved = 0, worked = false, looked = 0, diagrams = 0, failed = 0;
    const seen = new Set<number>();
    const el = pane.current;
    const onScroll = () => { moved = performance.now(); };
    el?.addEventListener("scroll", onScroll, { passive: true });
    const phone = window.matchMedia("(pointer: coarse) and (max-width: 900px)").matches;
    const [ahead, behind] = phone ? [PHONE_AHEAD, PHONE_BEHIND] : [Infinity, Infinity];
    const rest = (ms: number) => new Promise<void>((done) => {
      const id = setTimeout(done, ms);
      wake.current = () => { clearTimeout(id); done(); };
    });
    const finished = (n: number, list: Diagram[]) => {
      looked += figures[n - 1]?.length ?? 0;
      diagrams += list.length;
      setSearched(looked);
      if (worked && looked === total) count("read-searched", { pages: parts, diagrams, epub: true });
    };
    const searchPart = async (n: number) => {
      let list: Diagram[] = [];
      try {
        for (const figure of figures[n - 1] ?? []) {
          if (gone) return;
          worked = true;
          const read = await readFigure(s, figure, (d) => { if (!gone) show(n, [d]); });
          list = [...list, ...read.filter((d) => !list.some((k) => same(k, d)))];
        }
        void saveDiagrams(bookId, n, { full: true, finder: FINDER, list });
        if (!gone) show(n, list);
        failed = 0;
      } catch { failed++; }
      if (!gone) finished(n, list);
    };
    void (async () => {
      const kept = await allDiagrams(bookId).catch(() => new Map());
      if (gone) return;
      for (const [n, known] of kept) {
        if (!known.full || known.finder !== FINDER || n > parts) continue;
        seen.add(n);
        show(n, known.list);
        finished(n, known.list);
      }
      while (!gone) {
        const ask = asks.current.shift();
        if (ask) { await ask(); continue; }
        if (s.stopped || failed >= GIVE_UP) { count("read-fail", { why: "search", epub: true }); setBusy(false); return; }
        const n = nextPage(now.current, parts, seen, ahead, behind);
        if (n === null) { setBusy(false); await rest(60_000); continue; }
        setBusy(true);
        const here = Math.abs(n - now.current) <= 1;
        if (!here && (document.hidden || performance.now() - moved < STILL_MS)) { await rest(200); continue; }
        seen.add(n);
        await searchPart(n);
      }
    })();
    return () => { gone = true; wake.current(); el?.removeEventListener("scroll", onScroll); s.close(); search.current = null; };
  }, [epub, bookId, figures, parts, total, pane, searchWorker, recognition, show, count, readFigure]);

  /** The diagram in a picture the reader pressed, read now, ahead of the background search; null when none. */
  const readNow = useCallback((n: number, figure: Figure) => new Promise<Diagram | null>((done, fail) => {
    asks.current.push(async () => {
      const s = search.current;
      if (!s) { done(null); return; }
      try {
        const list = await readFigure(s, figure);
        const diagram = list[0] ?? null;
        if (list.length) {
          setFound((old) => {
            const kept = (old.get(n) ?? []).filter((d) => !list.some((k) => same(k, d)));
            return new Map(old).set(n, [...kept, ...list]);
          });
        }
        done(diagram);
      } catch (err) { fail(err instanceof Error ? err : new Error(String(err))); }
    });
    wake.current();
  }), [readFigure]);

  /** Every diagram found so far, in the order of the book. */
  const all = useMemo<Spot[]>(() => [...found.keys()].sort((a, b) => a - b)
    .flatMap((n) => [...(found.get(n) ?? [])].sort(inReadingOrder).map((diagram) => ({ page: n, diagram }))), [found]);

  return { found, all, searched, total, busy, readNow };
}
