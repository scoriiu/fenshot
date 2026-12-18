import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useReaderHost, useT, useTrack, type Picked } from "./host";
import { PageView, type Point } from "./PageView";
import type { Box } from "./protocol";
import type { Doc } from "./pdf";
import { ReaderBar, useChapters } from "./ReaderBar";
import { SearchRow, useBookSearch } from "./BookSearch";
import { BoardDrawer } from "./BoardDrawer";
import { SideGrip, storedSide } from "./SideGrip";
import { download, exportable, fenListOf, fileNameFor, pgnOf } from "./export";
import type { Book, Diagram } from "./store";
import { same, useDiagrams, type Spot } from "./useDiagrams";
import { usePages } from "./usePages";

/**
 * A book open: its pages in one column (usePages), every diagram of it found in the background (useDiagrams), and
 * a board beside the pages for the diagram the reader opened: with a click on it, with the bar's "next diagram",
 * or with a double-click where the search found none.
 */
export const EMPTY = "8/8/8/8/8/8/8/8";

/** The diagram to go to from where the reader is: from the open one, else from the page he is reading. */
export function stepFrom(all: Spot[], index: number, page: number, step: -1 | 1): Spot | undefined {
  // Round the book: before the first is the last, after the last the first.
  if (index >= 0) return all[(index + step + all.length) % all.length];
  if (step > 0) return all.find((s) => s.page >= page) ?? all[0];
  const before = all.filter((s) => s.page <= page);
  return before.filter((s) => s.page < page).at(-1) ?? before.at(-1) ?? all.at(-1);
}

export function Reader({ book, doc, onLibrary, onProgress }: { book: Book; doc: Doc; onLibrary(): void; onProgress(page: number): void }) {
  const t = useT();
  const count = useTrack();
  const { BoardPanel, boardDrawer } = useReaderHost();
  const view = usePages(doc, book.page);
  const { page, goToDiagram } = view;
  const { found, all, searched, busy: searching, readPoint, readIn } = useDiagrams(doc, book.id, page, view.pane);
  /** The reader is drawing a box around a diagram that was not found. */
  const [selecting, setSelecting] = useState(false);
  const [sideW, setSideW] = useState(storedSide);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [busy, setBusy] = useState<Point | null>(null);
  /** A diagram that could not be read, and where: the reader may set it up by hand. */
  const [unread, setUnread] = useState<Point | null>(null);

  useEffect(() => { const id = setTimeout(() => onProgress(page), 500); return () => clearTimeout(id); }, [page, onProgress]);
  useEffect(() => { if (!unread) return; const id = setTimeout(() => setUnread(null), 7000); return () => clearTimeout(id); }, [unread]);

  const open = useCallback((n: number, diagram: Diagram) => {
    setPicked({ page: n, diagram });
    count("read-pick", { sure: diagram.min >= 0.7 });
  }, []);
  // Read through a ref: a page is not drawn again each time another page's diagrams are found.
  const foundNow = useRef(found);
  foundNow.current = found;
  const onPoint = useCallback((p: Point) => {
    const known = (foundNow.current.get(p.page) ?? []).find((d) => p.fx >= d.x0 && p.fx <= d.x1 && p.fy >= d.y0 && p.fy <= d.y1);
    if (known) return open(p.page, known);
    setBusy(p);
    void readPoint(p).then((diagram) => {
      if (diagram) open(p.page, diagram);
      else { setUnread(p); count("read-nodiagram"); }
    }).catch(() => setUnread(p)).finally(() => setBusy(null));
  }, [open, readPoint]);
  const onBox = useCallback((n: number, box: Box) => {
    const middle = { page: n, fx: (box.x0 + box.x1) / 2, fy: (box.y0 + box.y1) / 2 };
    setSelecting(false);
    setBusy(middle);
    void readIn(n, box).then((diagram) => {
      if (diagram) open(n, diagram);
      else setUnread(middle);
      count("read-select", { read: diagram !== null });
    }).catch(() => setUnread(middle)).finally(() => setBusy(null));
  }, [open, readIn]);
  const byHand = () => {
    if (!unread) return;
    setPicked({ page: unread.page, byHand: true, diagram: { x0: unread.fx, y0: unread.fy, x1: unread.fx, y1: unread.fy, placement: EMPTY, flipped: false, min: 1, mean: 1 } });
    setUnread(null);
    count("read-byhand");
  };

  const index = picked && !picked.byHand ? all.findIndex((s) => s.page === picked.page && same(s.diagram, picked.diagram)) : -1;
  const step = useCallback((by: -1 | 1) => {
    const to = stepFrom(all, index, page, by);
    if (!to) return;
    goToDiagram(to.page, to.diagram);
    setPicked({ page: to.page, diagram: to.diagram });
    count("read-step");
  }, [all, index, page, goToDiagram]);

  const search = useBookSearch(doc, goToDiagram);
  const chapters = useChapters(doc);
  const { setOpen: openSearch } = search;
  // Ctrl or ⌘+F searches the book: the browser's own search sees nothing on a page, which is a picture.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "f") { e.preventDefault(); openSearch(true); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [openSearch]);

  const { zoomBy } = view;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLInputElement) return;
      if (e.key === "Escape") { if (selecting) setSelecting(false); else setPicked(null); }
      else if (e.key === "+" || e.key === "=") zoomBy(1);
      else if (e.key === "-") zoomBy(-1);
      else if (e.key === "0") zoomBy(0);
      else if (e.key === "ArrowRight") step(1);
      else if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [zoomBy, step, selecting]);

  const inFile = useMemo(() => exportable(all).length, [all]);
  const exported = {
    total: inFile,
    about: searched < view.pages ? t("readFinding", { done: searched, pages: view.pages }) : t("readDiagramsShort", { n: inFile }),
    onPgn: () => { download(fileNameFor(book.name, ".pgn"), pgnOf(book.name, all), "application/x-chess-pgn"); count("read-export", { as: "pgn", diagrams: inFile }); },
    onFens: () => { download(fileNameFor(book.name, " FEN.txt"), fenListOf(all), "text/plain"); count("read-export", { as: "fen", diagrams: inFile }); },
  };

  return (
    <div className={`rd ${picked ? "rd-has-board" : ""}`} style={{ "--rd-side": `${sideW}px` } as React.CSSProperties} data-testid="reader">
      <ReaderBar chapters={chapters} pages={view.pages} name={book.name} page={page} onLibrary={onLibrary} onPage={view.goTo} onChapter={(c) => view.goTo(c.page)}
        nav={{ total: all.length, index, searched, pages: view.pages, busy: searching, onStep: step }} exported={exported} select={{ on: selecting, toggle: () => setSelecting(!selecting) }}
        zoom={{ percent: view.zoom, by: zoomBy, canOut: view.canZoomOut, canIn: view.canZoomIn }}
        search={{ on: search.open, toggle: () => (search.open ? search.close() : openSearch(true)) }} />
      <div className="rd-body">
        <div className="rd-pages-col">
        <SearchRow search={search} />
        <div className={`rd-pages ${selecting ? "rd-selecting" : ""}`} ref={view.pane} tabIndex={0} data-testid="read-pages">
          {view.laidOut && Array.from({ length: view.pages }, (_, i) => i + 1).map((n) => (
            <PageView key={n} doc={doc} n={n} width={view.width} ratio0={view.ratio0} live={view.near.has(n)} found={found.get(n)}
              picked={picked?.page === n && !picked.byHand ? picked.diagram : null} busy={busy?.page === n ? busy : null} selecting={selecting} hits={search.byPage.get(n)} onPoint={onPoint} onDiagram={open} onBox={onBox} holder={view.holder} />
          ))}
        </div>
        </div>
        <SideGrip width={sideW} label={t("readResize")} onWidth={setSideW} />
        {picked ? (
          boardDrawer ? (
            <BoardDrawer label={t("readResize")} opened={picked}><BoardPanel picked={picked} onClose={() => setPicked(null)} /></BoardDrawer>
          ) : (
            <aside className="rd-side" data-testid="read-board-panel"><BoardPanel picked={picked} onClose={() => setPicked(null)} /></aside>
          )
        ) : (
          <aside className="rd-side rd-side-empty">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3.5" y="3.5" width="17" height="17" rx="2" /><path d="M3.5 12h17M12 3.5v17" /></svg>
            <p className="rd-hint">{t("readHint")}</p>
            <p className="rd-hint-sub">{t("readHintSub")}</p>
          </aside>
        )}
      </div>
      {selecting && <div className="rd-toast" role="status" data-testid="read-select-hint"><span>{t("readSelectHint")}</span></div>}
      {unread && (
        <div className="rd-toast" role="status" data-testid="read-toast">
          <span>{t("readNoDiagram")}</span>
          <button type="button" className="rd-btn rd-btn-quiet" onClick={byHand} data-testid="read-byhand">{t("readByHand")}</button>
        </div>
      )}
    </div>
  );
}
