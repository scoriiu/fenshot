import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createRecognizer, flipPlacement } from "@scoriiu/fenshot";
import ortMjsUrl from "../ort/ort-wasm-simd-threaded.mjs?url";
import ortWasmUrl from "../ort/ort-wasm-simd-threaded.wasm?url";
import modelUrl from "../../../../packages/fenshot/model/chess-tiles-v2.onnx?url";
import { FINDER, findDiagrams, readAt, readBox } from "./find";
import type { Box, Point } from "./PageView";
import { drawPage, sideBelow, turnNear, type Doc } from "./pdf";
import { allDiagrams, diagramsOf, saveDiagrams, type Diagram } from "./store";

/**
 * The diagrams of a book. Every page is searched once, in the background: the page being read and the next one
 * first, then the rest of the book from there on, one page at a time and only while the reader is not scrolling.
 * What is found is kept (store.ts), so a book opened again has its diagrams at once. A double-click reads the
 * diagram under it, for one the search missed. One read runs at a time: the search and a double-click take turns.
 */
const recognizer = createRecognizer({ modelUrl, wasmPaths: { mjs: ortMjsUrl, wasm: ortWasmUrl } });
/** How wide a page is drawn for reading its diagrams: a board of a quarter page then has squares of about 50 px. */
const READ_WIDTH = 1700, FIND_WIDTH = 1300;
/** The reader has stopped scrolling when the pages have been still this long. */
const STILL_MS = 400;

/** A diagram and the page it is on. */
export interface Spot { page: number; diagram: Diagram }

/** The same diagram, found twice. */
export const same = (a: Diagram, b: Diagram) => Math.abs(a.x0 - b.x0) < 0.03 && Math.abs(a.y0 - b.y0) < 0.03;
/** The order they are read in: row by row, each row from the left. */
const inReadingOrder = (a: Diagram, b: Diagram) => (Math.abs(a.y0 - b.y0) > (a.y1 - a.y0) / 2 ? a.y0 - b.y0 : a.x0 - b.x0);
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function canvasOf(doc: Doc, n: number, width: number): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  await (await drawPage(doc, n, width, canvas)).promise;
  return canvas;
}

/**
 * A diagram with what the page's words say of it: who is to move (a caption counts for more than a mark beside
 * the board), and which side it is printed from. A book prints from White's side unless its coordinates say
 * otherwise: the scanner's guess from where the pawns stand is wrong for an endgame with pawns far up the board
 * (3 of 44 diagrams in a book of exercises, measured 2026-12-05), so it is not asked here.
 */
async function withTurn(doc: Doc, n: number, d: Diagram): Promise<Diagram> {
  const [turn, below] = await Promise.all([turnNear(doc, n, d).catch(() => null), sideBelow(doc, n, d).catch(() => null)]);
  const told = turn ? { ...d, turn } : d;
  return below === "black" && !told.flipped ? { ...told, placement: flipPlacement(told.placement), flipped: true } : told;
}

export function useDiagrams(doc: Doc, bookId: string, page: number, pane: RefObject<HTMLDivElement | null>) {
  const pages = doc.numPages;
  const [found, setFound] = useState<Map<number, Diagram[]>>(new Map());
  /** How many pages have been searched. */
  const [searched, setSearched] = useState(0);
  const seen = useRef(new Set<number>());
  const full = useRef(new Set<number>());
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const inTurn = useCallback(<T,>(job: () => Promise<T>): Promise<T> => {
    const next = line.current.then(job, job);
    line.current = next.catch(() => {});
    return next;
  }, []);
  useEffect(() => { recognizer.warmUp(); }, []);

  /** Add diagrams to a page's, each once. */
  const show = useCallback((n: number, list: Diagram[]) => {
    setFound((old) => {
      const known = old.get(n) ?? [], fresh = list.filter((d) => !known.some((k) => same(k, d)));
      return fresh.length ? new Map(old).set(n, [...known, ...fresh]) : old;
    });
  }, []);
  const done = useCallback((n: number) => { full.current.add(n); setSearched(full.current.size); }, []);

  /** Search a page, unless it was searched before by this finder. */
  const search = useCallback(async (n: number) => {
    try {
      const kept = await diagramsOf(bookId, n);
      let list = kept?.list ?? [];
      if (!kept?.full || kept.finder !== FINDER) {
        // Each diagram shows as soon as it is found: a page of six is not kept waiting for the sixth.
        const told: Promise<Diagram>[] = [];
        await findDiagrams(recognizer, await canvasOf(doc, n, FIND_WIDTH), (d) => told.push(withTurn(doc, n, d).then((known) => { show(n, [known]); return known; })));
        const searchedNow = await Promise.all(told);
        list = [...searchedNow, ...list.filter((d) => !searchedNow.some((k) => same(k, d)))];
        void saveDiagrams(bookId, n, { full: true, finder: FINDER, list });
      }
      show(n, list);
    } catch { /* a page that cannot be read has no diagrams */ }
    done(n);
  }, [doc, bookId, show, done]);

  // First the page being read and the next one.
  useEffect(() => {
    let gone = false;
    const id = setTimeout(() => {
      for (const n of [page, page + 1]) {
        if (n > pages || seen.current.has(n)) continue;
        seen.current.add(n);
        void inTurn(async () => { if (gone) seen.current.delete(n); else await search(n); });
      }
    }, 280);
    return () => { gone = true; clearTimeout(id); };
  }, [page, pages, inTurn, search]);

  // Then the whole book, from the page it was opened on: what was kept at once, the rest page by page.
  const from = useRef(page);
  useEffect(() => {
    let gone = false, moved = 0;
    const el = pane.current;
    const onScroll = () => { moved = performance.now(); };
    el?.addEventListener("scroll", onScroll, { passive: true });
    void (async () => {
      const kept = await allDiagrams(bookId).catch(() => new Map());
      if (gone) return;
      for (const [n, known] of kept) {
        if (!known.full || known.finder !== FINDER || n > pages) continue;
        seen.current.add(n);
        show(n, known.list);
        done(n);
      }
      for (let i = 0; i < pages && !gone; i++) {
        const n = ((from.current - 1 + i) % pages) + 1;
        while (!gone && (document.hidden || performance.now() - moved < STILL_MS)) await pause(200);
        if (gone || seen.current.has(n)) continue;
        seen.current.add(n);
        await inTurn(() => search(n));
        await pause(40);
      }
    })();
    return () => { gone = true; el?.removeEventListener("scroll", onScroll); };
  }, [bookId, pages, pane, inTurn, search, show, done]);

  /** A diagram the reader pointed at joins its page's, in place of one found there before. */
  const keep = useCallback(async (n: number, read: Diagram | null) => {
    if (!read) return null;
    const diagram = await withTurn(doc, n, read);
    setFound((old) => {
      const list = [...(old.get(n) ?? []).filter((d) => !same(d, diagram)), diagram];
      void saveDiagrams(bookId, n, { full: full.current.has(n), finder: FINDER, list });
      return new Map(old).set(n, list);
    });
    return diagram;
  }, [doc, bookId]);
  /** The diagram at a point of a page, read now; null when none can be read there. */
  const readPoint = useCallback((p: Point) => inTurn(async () =>
    keep(p.page, await readAt(recognizer, await canvasOf(doc, p.page, READ_WIDTH), p.fx, p.fy))), [doc, inTurn, keep]);
  /** The diagram in a box the reader drew on a page; null when it cannot be read. */
  const readIn = useCallback((n: number, box: Box) => inTurn(async () =>
    keep(n, await readBox(recognizer, await canvasOf(doc, n, READ_WIDTH), box))), [doc, inTurn, keep]);

  /** Every diagram found so far, in the order of the book. */
  const all = useMemo<Spot[]>(() => [...found.keys()].sort((a, b) => a - b)
    .flatMap((n) => [...(found.get(n) ?? [])].sort(inReadingOrder).map((diagram) => ({ page: n, diagram }))), [found]);

  return { found, all, searched, readPoint, readIn };
}
