import { BoardDrawer } from "./BoardDrawer";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useReaderHost, useT, useTrack, type Picked } from "./host";
import type { Epub, EpubChapter } from "./epub";
import type { Figure } from "./epubDom";
import { ReaderBar } from "./ReaderBar";
import { EMPTY, stepFrom } from "./Reader";
import { SideGrip, storedSide } from "./SideGrip";
import { download, exportable, fenListOf, fileNameFor, pgnOf } from "./export";
import type { Book, Diagram } from "./store";
import { same, type Spot } from "./useDiagrams";
import { useEpubDiagrams } from "./useEpubDiagrams";
import { useEpubView } from "./useEpubView";

/**
 * An EPUB open: its text in one column (useEpubView), every picture of it read in the background for a diagram
 * (useEpubDiagrams), and the same board beside it as a PDF's. A press on a picture opens its board: an EPUB's
 * diagrams are its pictures, so one press is enough where a PDF's page needs a double-click.
 */
type Unread = { part: number; figure: Figure };

/**
 * The marks of the diagrams found in the column's pictures, and the one open; drawn into the book's own elements.
 * A mark is made once, when its diagram is found: a book of 900 diagrams found one by one does not have its
 * marks made again 900 times.
 */
function useMarks(figures: Figure[][], found: Map<number, Diagram[]>, picked: Picked | null, busy: Figure | null) {
  const marks = useRef(new Map<HTMLElement, { part: number; diagram: Diagram }>());
  const made = useRef(new Map<Diagram, HTMLElement>());
  const isOpen = (part: number, d: Diagram) => !!picked && !picked.byHand && picked.page === part && same(picked.diagram, d);
  const open = useRef(isOpen);
  open.current = isOpen;
  useEffect(() => {
    const live = new Set<Diagram>();
    for (const [n, list] of found) {
      list.forEach((d, i) => {
        live.add(d);
        const holder = figures[n - 1]?.[d.image ?? 0]?.el;
        if (!holder || made.current.has(d)) return;
        const b = document.createElement("button");
        b.type = "button";
        b.className = `rd-diagram${open.current(n, d) ? " on" : ""}`;
        b.setAttribute("aria-label", `Diagram ${i + 1}`);
        b.dataset.testid = "read-diagram";
        Object.assign(b.style, { left: `${d.x0 * 100}%`, top: `${d.y0 * 100}%`, width: `${(d.x1 - d.x0) * 100}%`, height: `${(d.y1 - d.y0) * 100}%` });
        holder.append(b);
        made.current.set(d, b);
        marks.current.set(b, { part: n, diagram: d });
      });
    }
    for (const [d, el] of made.current) {
      if (live.has(d)) continue;
      el.remove();
      marks.current.delete(el);
      made.current.delete(d);
    }
  }, [figures, found]);
  useEffect(() => { for (const [el, m] of marks.current) el.classList.toggle("on", open.current(m.part, m.diagram)); }, [picked]);
  useEffect(() => {
    if (!busy) return;
    const spin = document.createElement("span");
    spin.className = "rd-busy";
    Object.assign(spin.style, { left: "50%", top: "50%" });
    busy.el.append(spin);
    return () => spin.remove();
  }, [busy]);
  useEffect(() => () => { for (const el of made.current.values()) el.remove(); made.current.clear(); marks.current.clear(); }, []);
  return marks;
}

export function EpubReader({ book, epub, onLibrary, onProgress }: { book: Book; epub: Epub; onLibrary(): void; onProgress(page: number, at: number): void }) {
  const t = useT();
  const count = useTrack();
  const { BoardPanel, boardDrawer } = useReaderHost();
  const view = useEpubView(epub, { page: book.page, at: book.at });
  const { part, at, figures, goToDiagram, zoomBy } = view;
  const { found, all: spots, searched, total, busy: searching, readNow } = useEpubDiagrams(epub, book.id, figures, part, view.pane);
  const whereOf = useCallback((n: number, image = 0) => figures[n - 1]?.[image]?.where || epub.parts[n - 1]?.title || t("readPart", { n }), [figures, epub, t]);
  const all = useMemo<Spot[]>(() => spots.map((s) => ({ ...s, where: whereOf(s.page, s.diagram.image) })), [spots, whereOf]);
  const [sideW, setSideW] = useState(storedSide);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [busy, setBusy] = useState<Figure | null>(null);
  const [unread, setUnread] = useState<Unread | null>(null);

  useEffect(() => { const id = setTimeout(() => onProgress(part, at), 500); return () => clearTimeout(id); }, [part, at, onProgress]);
  useEffect(() => { if (!unread) return; const id = setTimeout(() => setUnread(null), 7000); return () => clearTimeout(id); }, [unread]);

  const open = useCallback((n: number, diagram: Diagram) => {
    setPicked({ page: n, chapter: whereOf(n, diagram.image), diagram });
    count("read-pick", { sure: diagram.min >= 0.7, epub: true });
  }, [whereOf, count]);
  const marks = useMarks(figures, found, picked, busy);

  const foundNow = useRef(found);
  foundNow.current = found;
  const onFigure = useCallback((n: number, figure: Figure) => {
    const known = (foundNow.current.get(n) ?? []).find((d) => d.image === figure.image);
    if (known) return open(n, known);
    setBusy(figure);
    void readNow(n, figure).then((diagram) => {
      if (diagram) open(n, diagram);
      else { setUnread({ part: n, figure }); count("read-nodiagram", { epub: true }); }
    }).catch(() => setUnread({ part: n, figure })).finally(() => setBusy(null));
  }, [open, readNow, count]);

  const { pane, goTo } = view;
  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    const click = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const mark = marks.current.get(target.closest(".rd-diagram") as HTMLElement);
      if (mark) { e.preventDefault(); return open(mark.part, mark.diagram); }
      const link = target.closest<HTMLAnchorElement>("a[data-to]");
      if (link) { e.preventDefault(); return goTo(Number(link.dataset.to), link.dataset.anchor); }
      const holder = target.closest<HTMLElement>(".rd-ep-fig:not(.rd-ep-small)");
      const n = Number(holder?.dataset.part), figure = figures[n - 1]?.[Number(holder?.dataset.image)];
      if (figure) onFigure(n, figure);
    };
    el.addEventListener("click", click);
    return () => el.removeEventListener("click", click);
  }, [pane, marks, figures, open, goTo, onFigure]);

  const byHand = () => {
    if (!unread) return;
    const diagram: Diagram = { x0: 0, y0: 0, x1: 1, y1: 1, image: unread.figure.image, placement: EMPTY, flipped: false, min: 1, mean: 1, ...(unread.figure.turn ? { turn: unread.figure.turn } : {}) };
    setPicked({ page: unread.part, chapter: whereOf(unread.part, unread.figure.image), byHand: true, diagram });
    setUnread(null);
    count("read-byhand", { epub: true });
  };

  const index = picked && !picked.byHand ? all.findIndex((s) => s.page === picked.page && same(s.diagram, picked.diagram)) : -1;
  const step = useCallback((by: -1 | 1) => {
    const to = stepFrom(all, index, part, by);
    if (!to) return;
    goToDiagram(to.page, to.diagram);
    open(to.page, to.diagram);
    count("read-step", { epub: true });
  }, [all, index, part, goToDiagram, open, count]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLInputElement) return;
      if (e.key === "Escape") setPicked(null);
      else if (e.key === "+" || e.key === "=") zoomBy(1);
      else if (e.key === "-") zoomBy(-1);
      else if (e.key === "0") zoomBy(0);
      else if (e.key === "ArrowRight") step(1);
      else if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [zoomBy, step]);

  const inFile = useMemo(() => exportable(all).length, [all]);
  const exported = {
    total: inFile,
    about: searched < total ? t("readFindingPictures", { done: searched, pages: total }) : t("readDiagramsShort", { n: inFile }),
    onPgn: () => { download(fileNameFor(book.name, ".pgn"), pgnOf(book.name, all), "application/x-chess-pgn"); count("read-export", { as: "pgn", diagrams: inFile, epub: true }); },
    onFens: () => { download(fileNameFor(book.name, " FEN.txt"), fenListOf(all), "text/plain"); count("read-export", { as: "fen", diagrams: inFile, epub: true }); },
  };

  return (
    <div className={`rd rd-epub ${picked ? "rd-has-board" : ""}`} style={{ "--rd-side": `${sideW}px` } as React.CSSProperties} data-testid="reader">
      <ReaderBar chapters={epub.chapters} name={book.name} page={part} onLibrary={onLibrary} onPage={(n) => goTo(n)} onChapter={(c: EpubChapter) => goTo(c.page, c.anchor && `p${c.page}-${c.anchor}`)}
        nav={{ total: all.length, index, searched, pages: total, busy: searching, unit: "pictures", onStep: step }} exported={exported}
        zoom={{ percent: view.size, by: zoomBy, canOut: view.canZoomOut, canIn: view.canZoomIn }} />
      <div className="rd-body">
        <div className="rd-pages-col">
          <div className="rd-pages rd-ep-pane" ref={view.pane} tabIndex={0} style={{ "--rd-ep-size": view.size / 100 } as React.CSSProperties} data-testid="read-pages" />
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
            <p className="rd-hint">{t("readHintEpub")}</p>
            <p className="rd-hint-sub">{t("readHintSub")}</p>
          </aside>
        )}
      </div>
      {unread && (
        <div className="rd-toast" role="status" data-testid="read-toast">
          <span>{t("readNoDiagram")}</span>
          <button type="button" className="rd-btn rd-btn-quiet" onClick={byHand} data-testid="read-byhand">{t("readByHand")}</button>
        </div>
      )}
    </div>
  );
}
