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
 * The diagrams of an EPUB: its pictures, each read as a diagram in the search worker (figure.ts), in the same
 * order of priority as a PDF's pages (useDiagrams): the picture the reader presses first, then the part he reads,
 * then on from there. What is found is kept on this device by part, as a PDF's by page, so a book opened again
 * has its diagrams at once.
 *
 * A picture is handed over on a white sheet a little larger than itself: the board's edge needs paper around it
 * to be seen, and a mark beside the board that says who is to move may stand at the picture's very edge.
 */
/** A picture longer than this (and one smaller than LEAST_SIDE) is an ornament or a piece in a line of text, not a diagram. */
const MOST_RATIO = 1.8;
/** The sheet a picture is set on is this much wider than the picture. */
const PAGE_OVER_PICTURE = 1.3;
/** A picture is drawn this wide at least (a board of 160 px has squares of 20) and at most (the model looks at
 *  squares of 32 px: a larger picture costs time and tells it nothing more). */
const LEAST_WIDTH = 360, MOST_WIDTH = 640;
const STILL_MS = 400;
const PHONE_AHEAD = 20, PHONE_BEHIND = 2;
const GIVE_UP = 5;
/**
 * Pictures are read by several workers at once on a computer: each picture is a job of its own. Measured
 * 2026-12-19 on Capablanca's Chess Fundamentals (152 pictures): 22 s with one worker, 6 s with four. A phone
 * keeps one: each worker holds the model in memory.
 */
const MOST_WORKERS = 4;
const workersFor = (phone: boolean) => (phone ? 1 : Math.min(MOST_WORKERS, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2))));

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
async function onAPage(picture: ImageBitmap): Promise<{ page: ImageBitmap; at: Box }> {
  const sheet = document.createElement("canvas");
  const k = Math.min(MOST_WIDTH, Math.max(LEAST_WIDTH, picture.width)) / picture.width;
  const w = Math.round(picture.width * k), h = Math.round(picture.height * k);
  const pageW = Math.round(w * PAGE_OVER_PICTURE), pageH = Math.round(h + w * (PAGE_OVER_PICTURE - 1));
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

type Ask = (s: Search) => Promise<void>;

export function useEpubDiagrams(epub: Epub, bookId: string, figures: Figure[][], part: number, pane: RefObject<HTMLDivElement | null>) {
  const parts = figures.length;
  const total = useMemo(() => figures.reduce((n, list) => n + list.length, 0), [figures]);
  const { searchWorker, recognition } = useReaderHost();
  const count = useTrack();
  const [found, setFound] = useState<Map<number, Diagram[]>>(new Map());
  /** Pictures looked at so far, of all the book's. */
  const [searched, setSearched] = useState(0);
  const [busy, setBusy] = useState(true);
  const asks = useRef<Ask[]>([]);
  const wake = useRef<() => void>(() => {});
  const now = useRef(part);
  useEffect(() => { now.current = part; wake.current(); }, [part]);

  const show = useCallback((n: number, list: Diagram[]) => {
    setFound((old) => {
      const known = old.get(n) ?? [], fresh = list.filter((d) => !known.some((k) => same(k, d)));
      return fresh.length ? new Map(old).set(n, [...known, ...fresh]) : old;
    });
  }, []);

  /** The diagram one picture of the book is; null when it is not one (too small, too long, not a board). */
  const readFigure = useCallback(async (s: Search, figure: Figure): Promise<Diagram | null> => {
    const blob = epub.blob(figure.path);
    const picture = blob && (await bitmapOf(blob));
    if (!picture) return null;
    const { width, height } = picture;
    if (Math.min(width, height) < LEAST_SIDE || Math.max(width, height) / Math.min(width, height) > MOST_RATIO) { picture.close(); return null; }
    const { page, at } = await onAPage(picture);
    const d = await s.picture(page, at);
    return d && inPicture(d, at, figure);
  }, [epub]);

  useEffect(() => {
    let gone = false, moved = 0, worked = false, looked = 0, diagrams = 0, failed = 0, idle = 0;
    const seen = new Set<number>();
    /** Pictures waiting to be read, and the parts they belong to: a part is kept once all of its pictures are read. */
    const queue: { n: number; figure: Figure }[] = [];
    const open = new Map<number, { left: number; list: Diagram[] }>();
    const wakes = new Set<() => void>();
    wake.current = () => { for (const w of [...wakes]) w(); };
    const el = pane.current;
    const onScroll = () => { moved = performance.now(); };
    el?.addEventListener("scroll", onScroll, { passive: true });
    const phone = window.matchMedia("(pointer: coarse) and (max-width: 900px)").matches;
    const [ahead, behind] = phone ? [PHONE_AHEAD, PHONE_BEHIND] : [Infinity, Infinity];
    const searches = Array.from({ length: Math.min(workersFor(phone), Math.max(1, total)) }, () => openSearch(searchWorker(), recognition));
    const rest = (ms: number) => new Promise<void>((done) => {
      const end = () => { clearTimeout(id); wakes.delete(end); done(); };
      const id = setTimeout(end, ms);
      wakes.add(end);
    });
    const finished = (n: number, list: Diagram[]) => {
      looked += figures[n - 1]?.length ?? 0;
      diagrams += list.length;
      setSearched(looked);
      if (worked && looked === total) count("read-searched", { pages: parts, diagrams, epub: true });
    };
    const keep = (n: number, list: Diagram[]) => {
      void saveDiagrams(bookId, n, { full: true, finder: FINDER, list });
      if (gone) return;
      show(n, list);
      finished(n, list);
    };
    /** The next part to read is opened: its pictures join the queue. False when there is none for now. */
    const openNext = (): boolean => {
      const n = nextPage(now.current, parts, seen, ahead, behind);
      if (n === null) return false;
      seen.add(n);
      const list = figures[n - 1] ?? [];
      if (!list.length) { keep(n, []); return true; }
      open.set(n, { left: list.length, list: [] });
      queue.push(...list.map((figure) => ({ n, figure })));
      wake.current();
      return true;
    };
    const run = async (s: Search) => {
      while (!gone) {
        const ask = asks.current.shift();
        if (ask) { await ask(s); continue; }
        if (s.stopped || failed >= GIVE_UP) { count("read-fail", { why: "search", epub: true }); setBusy(false); return; }
        const job = queue.shift();
        if (!job) {
          // Nothing waits: the next part, unless the reader is scrolling or away (the part he reads goes first).
          const n = nextPage(now.current, parts, seen, ahead, behind);
          const here = n !== null && Math.abs(n - now.current) <= 1;
          if (n !== null && !here && (document.hidden || performance.now() - moved < STILL_MS)) { await rest(200); continue; }
          if (n !== null && openNext()) continue;
          idle++;
          if (idle === searches.length && !open.size) setBusy(false);
          await rest(open.size ? 300 : 60_000);
          idle--;
          continue;
        }
        setBusy(true);
        worked = true;
        const state = open.get(job.n);
        try {
          const d = await readFigure(s, job.figure);
          if (d && state && !state.list.some((k) => same(k, d))) { state.list.push(d); if (!gone) show(job.n, [d]); }
          failed = 0;
        } catch { failed++; }
        if (state && --state.left === 0) { open.delete(job.n); keep(job.n, state.list); }
      }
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
      for (const s of searches) void run(s);
    })();
    return () => { gone = true; wake.current(); el?.removeEventListener("scroll", onScroll); for (const s of searches) s.close(); };
  }, [epub, bookId, figures, parts, total, pane, searchWorker, recognition, show, count, readFigure]);

  /** The diagram in a picture the reader pressed, read now, ahead of the background search; null when none. */
  const readNow = useCallback((n: number, figure: Figure) => new Promise<Diagram | null>((done, fail) => {
    asks.current.push(async (s) => {
      try {
        const diagram = await readFigure(s, figure);
        if (diagram) setFound((old) => new Map(old).set(n, [...(old.get(n) ?? []).filter((d) => !same(d, diagram)), diagram]));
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
