import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { flipPlacement } from "@scoriiu/fenshot";
import { useReaderHost, useTrack } from "./host";
import type { Point } from "./PageView";
import { diagramPictures, drawPage, sideBelow, turnNear, wordsOf, type Doc, type Word } from "./pdf";
import { FINDER, type Box } from "./protocol";
import { openSearch, type Search } from "./search";
import { fontBoards } from "./fontBoards";
import { allDiagrams, diagramsOf, saveDiagrams, type Diagram } from "./store";

/**
 * The diagrams of a book. Every page is searched once and what is found is kept (store.ts), so a book opened
 * again has its diagrams at once. The search itself runs in a worker (worker.ts): this thread only draws a page
 * into a picture and hands it over, so the reader's scrolling is never held up.
 *
 * The order (founder 2026-12-05: "where we are on the page is priority"): what the reader asks for himself (a
 * double-click, a box) goes first; then the page he is on and its neighbours, at once, also while he scrolls;
 * then the rest of the book from there on, only while the pages are still. The order is decided again after
 * every page, so a jump to another chapter is served next. On a phone the rest is the next 20 pages, not the
 * whole book (a search of 190 pages keeps one core busy for a minute and a half).
 */
/** How wide a page is drawn for reading its diagrams: a board of a quarter page then has squares of about 50 px. */
const READ_WIDTH = 1700, FIND_WIDTH = 1300;
/** The reader has stopped scrolling when the pages have been still this long. */
const STILL_MS = 400;
const PHONE_AHEAD = 20, PHONE_BEHIND = 2;
/** This many pages in a row that could not be searched: the search is not working (the worker, the model), and stops. */
const GIVE_UP = 5;

/** A diagram and the page it is on (in an EPUB, the part of the book, and `where`: that part's title). */
export interface Spot { page: number; diagram: Diagram; where?: string }

/** The same diagram, found twice (in an EPUB, in the same picture). */
export const same = (a: Diagram, b: Diagram) => a.image === b.image && Math.abs(a.x0 - b.x0) < 0.03 && Math.abs(a.y0 - b.y0) < 0.03;
/** A diagram lying over another: its middle is inside the other's box. */
const covers = (box: Diagram, d: Diagram) => { const x = (d.x0 + d.x1) / 2, y = (d.y0 + d.y1) / 2; return x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1; };
/** The order they are read in: row by row, each row from the left (in an EPUB, picture by picture). */
export const inReadingOrder = (a: Diagram, b: Diagram) =>
  a.image !== b.image ? (a.image ?? 0) - (b.image ?? 0) : Math.abs(a.y0 - b.y0) > (a.y1 - a.y0) / 2 ? a.y0 - b.y0 : a.x0 - b.x0;

async function pictureOf(doc: Doc, n: number, width: number, canvas: HTMLCanvasElement): Promise<ImageBitmap> {
  await (await drawPage(doc, n, width, canvas)).promise;
  return createImageBitmap(canvas);
}

/**
 * A diagram with what the page's words say of it: who is to move (a caption counts for more than a mark beside
 * the board), and which side it is printed from. A book prints from White's side unless its coordinates say
 * otherwise: the scanner's guess from where the pawns stand is wrong for an endgame with pawns far up the board
 * (3 of 44 diagrams in a book of exercises, measured 2026-12-05), so it is not asked here.
 */
function withWords(words: Word[], d: Diagram): Diagram {
  const turn = turnNear(words, d);
  const told = turn ? { ...d, turn } : d;
  return sideBelow(words, d) === "black" && !told.flipped ? { ...told, placement: flipPlacement(told.placement), flipped: true } : told;
}

/**
 * The page to search next: the one being read, the one after it, then on to the end of the book (or of the
 * window), then back from the one before. Null when all of them are done.
 */
export function nextPage(now: number, pages: number, seen: ReadonlySet<number>, ahead = Infinity, behind = Infinity): number | null {
  const last = Math.min(pages, now + ahead), first = Math.max(1, now - behind);
  for (let n = now; n <= last; n++) if (!seen.has(n)) return n;
  for (let n = now - 1; n >= first; n--) if (!seen.has(n)) return n;
  return null;
}

export function useDiagrams(doc: Doc, bookId: string, page: number, pane: RefObject<HTMLDivElement | null>) {
  const pages = doc.numPages;
  const { searchWorker, recognition } = useReaderHost();
  const count = useTrack();
  const [found, setFound] = useState<Map<number, Diagram[]>>(new Map());
  /** How many pages have been searched, and whether a search is going on or waiting. */
  const [searched, setSearched] = useState(0);
  const [busy, setBusy] = useState(true);
  const search = useRef<Search | null>(null);
  const seen = useRef(new Set<number>());
  const full = useRef(new Set<number>());
  /** What the reader asked for himself, ahead of everything else. */
  const asks = useRef<(() => Promise<void>)[]>([]);
  const wake = useRef<() => void>(() => {});
  /** The one sheet pages are drawn on for the search: one at a time, each handed over as a picture. */
  const sheet = useRef<HTMLCanvasElement>(null as unknown as HTMLCanvasElement);
  sheet.current ??= document.createElement("canvas");
  const now = useRef(page);
  useEffect(() => { now.current = page; wake.current(); }, [page]);

  /** Add diagrams to a page's, each once. */
  const show = useCallback((n: number, list: Diagram[]) => {
    setFound((old) => {
      const known = old.get(n) ?? [], fresh = list.filter((d) => !known.some((k) => same(k, d)));
      return fresh.length ? new Map(old).set(n, [...known, ...fresh]) : old;
    });
  }, []);

  useEffect(() => {
    const s = openSearch(searchWorker(), recognition);
    search.current = s;
    let gone = false, moved = 0, worked = false, total = 0, failed = 0;
    const el = pane.current;
    const onScroll = () => { moved = performance.now(); };
    el?.addEventListener("scroll", onScroll, { passive: true });
    const phone = window.matchMedia("(pointer: coarse) and (max-width: 900px)").matches;
    const [ahead, behind] = phone ? [PHONE_AHEAD, PHONE_BEHIND] : [Infinity, Infinity];
    /** Wait, at most `ms`: a new page under the reader, or something he asks for, ends the wait. */
    const rest = (ms: number) => new Promise<void>((done) => {
      const id = setTimeout(done, ms);
      wake.current = () => { clearTimeout(id); done(); };
    });
    const finished = (n: number, list: Diagram[]) => {
      full.current.add(n);
      total += list.length;
      setSearched(full.current.size);
      if (worked && full.current.size === pages) count("read-searched", { pages, diagrams: total });
    };
    /** Search a page, unless it was searched before by this finder. */
    const searchPage = async (n: number) => {
      let list: Diagram[] = [];
      try {
        const kept = await diagramsOf(bookId, n);
        list = kept?.list ?? [];
        if (!kept?.full || kept.finder !== FINDER) {
          worked = true;
          // A diagram set in a chess font is read from the text, exactly (fontBoards.ts). The rest is read from
          // the page's picture: first where the PDF itself places a picture shaped like a diagram, then wherever
          // a board is found. A read where a typeset board stands is dropped.
          const [typeset, words, pictures] = await Promise.all([fontBoards(doc, n).catch(() => []), wordsOf(doc, n).catch(() => []), diagramPictures(doc, n).catch(() => [])]);
          const typesetNow = typeset.map((d) => withWords(words, d));
          if (typesetNow.length && !gone) show(n, typesetNow);
          const free = (d: Diagram) => !typeset.some((t) => covers(t, d));
          // A page with such pictures is drawn as large as for a diagram the reader asks for: a picture the first
          // looks do not settle is looked at again at that size (find.ts, readPicture).
          const picture = await pictureOf(doc, n, pictures.length ? READ_WIDTH : FIND_WIDTH, sheet.current);
          // Each diagram shows as soon as it is found: a page of six is not kept waiting for the sixth.
          const searchedNow = [...typesetNow, ...(await s.page(picture, (d) => { if (!gone && free(d)) show(n, [withWords(words, d)]); }, pictures)).filter(free).map((d) => withWords(words, d))];
          list = [...searchedNow, ...list.filter((d) => !searchedNow.some((k) => same(k, d)))];
          void saveDiagrams(bookId, n, { full: true, finder: FINDER, list });
        }
        if (!gone) show(n, list);
        failed = 0;
      } catch { failed++; /* a page that cannot be read has no diagrams */ }
      if (!gone) finished(n, list);
    };
    void (async () => {
      // What was kept from before, at once.
      const kept = await allDiagrams(bookId).catch(() => new Map());
      if (gone) return;
      for (const [n, known] of kept) {
        if (!known.full || known.finder !== FINDER || n > pages) continue;
        seen.current.add(n);
        show(n, known.list);
        finished(n, known.list);
      }
      while (!gone) {
        const ask = asks.current.shift();
        if (ask) { await ask(); continue; }
        if (s.stopped || failed >= GIVE_UP) { count("read-fail", { why: "search" }); setBusy(false); return; }
        const n = nextPage(now.current, pages, seen.current, ahead, behind);
        if (n === null) { setBusy(false); await rest(60_000); continue; }
        setBusy(true);
        const here = Math.abs(n - now.current) <= 1;
        if (!here && (document.hidden || performance.now() - moved < STILL_MS)) { await rest(200); continue; }
        seen.current.add(n);
        await searchPage(n);
      }
    })();
    return () => { gone = true; wake.current(); el?.removeEventListener("scroll", onScroll); s.close(); search.current = null; };
  }, [doc, bookId, pages, pane, searchWorker, recognition, show, count]);

  /** Something the reader asks for himself: done before the next page of the background search. */
  const asked = useCallback((n: number, read: (s: Search, picture: ImageBitmap) => Promise<Diagram | null>) => new Promise<Diagram | null>((done, fail) => {
    asks.current.push(async () => {
      const s = search.current;
      if (!s) { done(null); return; }
      try {
        const [picture, words] = await Promise.all([pictureOf(doc, n, READ_WIDTH, sheet.current), wordsOf(doc, n).catch(() => [])]);
        const got = await read(s, picture);
        const diagram = got && withWords(words, got);
        if (diagram) {
          // It joins its page's diagrams, in place of one found there before.
          setFound((old) => {
            const list = [...(old.get(n) ?? []).filter((d) => !same(d, diagram)), diagram];
            void saveDiagrams(bookId, n, { full: full.current.has(n), finder: FINDER, list });
            return new Map(old).set(n, list);
          });
        }
        done(diagram);
      } catch (err) { fail(err instanceof Error ? err : new Error(String(err))); }
    });
    wake.current();
  }), [doc, bookId]);
  /** The diagram at a point of a page, read now; null when none can be read there. */
  const readPoint = useCallback((p: Point) => asked(p.page, (s, picture) => s.at(picture, p.fx, p.fy)), [asked]);
  /** The diagram in a box the reader drew on a page; null when it cannot be read. */
  const readIn = useCallback((n: number, box: Box) => asked(n, (s, picture) => s.box(picture, box)), [asked]);

  /** Every diagram found so far, in the order of the book. */
  const all = useMemo<Spot[]>(() => [...found.keys()].sort((a, b) => a - b)
    .flatMap((n) => [...(found.get(n) ?? [])].sort(inReadingOrder).map((diagram) => ({ page: n, diagram }))), [found]);

  return { found, all, searched, busy, readPoint, readIn };
}
