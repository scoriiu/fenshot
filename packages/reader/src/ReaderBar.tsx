import { useEffect, useRef, useState, type RefObject } from "react";
import { useT } from "./host";
import { chaptersOf, type Doc } from "./pdf";
import type { EpubChapter } from "./epub";

/**
 * The bar over an open book: back to the library, the book's name, its contents, its diagrams (how many, which
 * one is open, the one before and the next), the page, and the size of the pages.
 */
const Icon = ({ d, width = 2 }: { d: string; width?: number }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);

/** A list that hangs from the bar closes with Escape and with a press anywhere outside it. */
function useDismiss(open: boolean, close: () => void, holder: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    const press = (e: PointerEvent) => { if (!holder.current?.contains(e.target as Node)) close(); };
    window.addEventListener("keydown", key);
    document.addEventListener("pointerdown", press, true);
    return () => { window.removeEventListener("keydown", key); document.removeEventListener("pointerdown", press, true); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}

/** A chapter in the book's contents: the page it starts on (in an EPUB, its part, and the place in it). */
export type Chapter = EpubChapter;
/** A PDF's contents, as its outline gives them. */
export function useChapters(doc: Doc): Chapter[] {
  const [chapters, setChapters] = useState<Chapter[]>([]);
  useEffect(() => { void chaptersOf(doc).then(setChapters); }, [doc]);
  return chapters;
}

/** `showPage`: a chapter's page beside its title (an EPUB has no pages a reader knows). */
function Contents({ chapters, showPage, onChapter }: { chapters: Chapter[]; showPage: boolean; onChapter(c: Chapter): void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), holder);
  if (!chapters.length) return null;
  return (
    <div className="rd-contents" ref={holder}>
      <button type="button" className="rd-chip" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={t("readContents")} data-testid="read-contents-open">
        <Icon d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
        <span>{t("readContents")}</span>
      </button>
      {open && (
        <ul className="rd-contents-list" data-testid="read-contents">
          {chapters.map((c, i) => (
            <li key={i}><button type="button" style={{ paddingInlineStart: 12 + c.depth * 14 }} onClick={() => { onChapter(c); setOpen(false); }}><span>{c.title}</span>{showPage && <span className="rd-contents-page">{c.page}</span>}</button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The book's diagrams as a file (export.ts): every one found so far, as a PGN of positions or a list of FENs. */
export interface ExportProps {
  /** How many diagrams a file would hold now. */
  total: number;
  /** What the list says of them: how many, or how far the search of the book is. */
  about: string;
  onPgn(): void;
  onFens(): void;
}

function Export({ total, about, onPgn, onFens }: ExportProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), holder);
  const pick = (make: () => void) => () => { make(); setOpen(false); };
  return (
    <div className="rd-contents rd-export" ref={holder}>
      <button type="button" className={`rd-icon ${open ? "on" : ""}`} onClick={() => setOpen(!open)} disabled={!total} aria-expanded={open} aria-label={t("readExport")} title={t("readExport")} data-testid="read-export-open">
        <Icon d="M12 4v11M7 11l5 5 5-5M5 20h14" />
      </button>
      {open && (
        <ul className="rd-contents-list" data-testid="read-export">
          <li className="rd-export-about">{about}</li>
          <li><button type="button" onClick={pick(onPgn)} data-testid="read-export-pgn"><span>{t("readExportPgn")}</span><span className="rd-contents-page">.pgn</span></button></li>
          <li><button type="button" onClick={pick(onFens)} data-testid="read-export-fen"><span>{t("readExportFen")}</span><span className="rd-contents-page">.txt</span></button></li>
        </ul>
      )}
    </div>
  );
}

export interface DiagramNavProps {
  /** How many diagrams were found so far, and which of them is open (0-based, -1 for none). */
  total: number;
  index: number;
  /** Pages searched, of the book's pages: the count is still growing while they differ. */
  searched: number;
  pages: number;
  /** A search is going on or waiting (on a phone the book is searched some pages ahead of the reader, not whole). */
  busy: boolean;
  /** What the search is counting, when not pages: in an EPUB, the book's pictures. */
  unit?: "pages" | "pictures";
  onStep(step: -1 | 1): void;
}

function DiagramNav({ total, index, searched, pages, busy, unit = "pages", onStep }: DiagramNavProps) {
  const t = useT();
  const finding = busy && searched < pages;
  const about = searched < pages ? t(unit === "pictures" ? "readFindingPictures" : "readFinding", { done: searched, pages }) : t("readDiagrams", { n: total });
  return (
    <div className={`rd-nav ${finding ? "finding" : ""}`} title={about} data-testid="read-nav">
      <button type="button" className="rd-icon" onClick={() => onStep(-1)} disabled={!total} aria-label={t("readDiagramPrev")} data-testid="read-nav-prev"><Icon d="M15 6l-6 6 6 6" /></button>
      {/* As wide as "22 / 22" from the start: the arrows do not move while the reader steps through. */}
      <span className="rd-nav-count" style={{ minWidth: `calc(${String(total).length * 2 + 3.4}ch + 21px)` }} aria-label={about} data-testid="read-nav-count">
        <svg viewBox="0 0 24 24" aria-hidden><rect x="3.5" y="3.5" width="17" height="17" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M3.5 3.5h8.5v8.5H3.5zM12 12h8.5v8.5H12z" fill="currentColor" opacity="0.55" /></svg>
        {index >= 0 ? <><b>{index + 1}</b><i>/ {total}</i></> : <b>{total}</b>}
      </span>
      <button type="button" className="rd-icon" onClick={() => onStep(1)} disabled={!total} aria-label={t("readDiagramNext")} data-testid="read-nav-next"><Icon d="M9 6l6 6-6 6" /></button>
      {finding && <span className="rd-nav-progress" aria-hidden><span style={{ width: `${(searched / pages) * 100}%` }} /></span>}
    </div>
  );
}

const PAGE_ICON = "M7 3h7l4 4v14H7zM14 3v4h4";

/**
 * A phone's bar keeps what is used page after page: back, the diagrams, the page. The rest is one press away, in a
 * sheet from the bottom with rows a thumb can hit (founder 2026-12-12: "the header is cramped, the controls too small
 * and crowded").
 */
function MoreSheet({ chapters, showPage, exported, select, search, onChapter }: {
  chapters: Chapter[]; showPage: boolean; exported: ExportProps; select?: { on: boolean; toggle(): void }; search?: { on: boolean; toggle(): void }; onChapter(c: Chapter): void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"menu" | "contents">("menu");
  const holder = useRef<HTMLDivElement>(null);
  const close = () => { setOpen(false); setView("menu"); };
  useDismiss(open, close, holder);
  const then = (act: () => void) => () => { act(); close(); };
  return (
    <div className="rd-more" ref={holder}>
      <button type="button" className={`rd-icon ${open ? "on" : ""}`} onClick={() => (open ? close() : setOpen(true))} aria-expanded={open} aria-label={t("readMore")} data-testid="read-more">
        <svg viewBox="0 0 24 24" aria-hidden><circle cx="5" cy="12" r="1.9" fill="currentColor" /><circle cx="12" cy="12" r="1.9" fill="currentColor" /><circle cx="19" cy="12" r="1.9" fill="currentColor" /></svg>
      </button>
      {open && (
        <div className="rd-sheet" role="menu" data-testid="read-more-sheet">
          <span className="rd-sheet-grip" aria-hidden />
          {view === "menu" ? (
            <>
              {search && (
                <button type="button" role="menuitem" className={search.on ? "on" : ""} onClick={then(search.toggle)} data-testid="read-more-search">
                  <Icon d="M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM21 21l-4.35-4.35" /><span>{t("readSearch")}</span>
                </button>
              )}
              {select && (
                <button type="button" role="menuitem" className={select.on ? "on" : ""} onClick={then(select.toggle)} data-testid="read-more-select">
                  <Icon d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M12 9v6M9 12h6" />
                  <span>{select.on ? t("readCancel") : t("readSelect")}</span>
                </button>
              )}
              {chapters.length > 0 && (
                <button type="button" role="menuitem" onClick={() => setView("contents")}>
                  <Icon d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" /><span>{t("readContents")}</span>
                  <Icon d="M9 6l6 6-6 6" />
                </button>
              )}
              <div className="rd-sheet-head">{t("readExport")}<small>{exported.about}</small></div>
              <button type="button" role="menuitem" disabled={!exported.total} onClick={then(exported.onPgn)} data-testid="read-export-pgn">
                <Icon d="M12 4v11M7 11l5 5 5-5M5 20h14" /><span>{t("readExportPgn")}</span><small>.pgn</small>
              </button>
              <button type="button" role="menuitem" disabled={!exported.total} onClick={then(exported.onFens)} data-testid="read-export-fen">
                <Icon d="M12 4v11M7 11l5 5 5-5M5 20h14" /><span>{t("readExportFen")}</span><small>.txt</small>
              </button>
            </>
          ) : (
            <>
              <button type="button" className="rd-sheet-back" onClick={() => setView("menu")}>
                <Icon d="M15 6l-6 6 6 6" /><span>{t("readContents")}</span>
              </button>
              <div className="rd-sheet-list">
                {chapters.map((c, i) => (
                  <button key={i} type="button" role="menuitem" style={{ paddingInlineStart: 16 + c.depth * 14 }} onClick={then(() => onChapter(c))}>
                    <span>{c.title}</span>{showPage && <small>{c.page}</small>}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function ReaderBar({ chapters, pages, name, page, nav, exported, select, zoom, search, onLibrary, onPage, onChapter }: {
  chapters: Chapter[];
  /** The book's pages, for the box that goes to a page; none for an EPUB, which has no pages. */
  pages?: number;
  name: string; page: number; nav: DiagramNavProps; exported: ExportProps;
  /** The search of the book's words is open (BookSearch.tsx); the button opens and closes it. A book without it
   *  (an EPUB: its words are the page's own, and the browser's search finds them) has no button. */
  search?: { on: boolean; toggle(): void };
  /** The reader draws a box around a diagram that was not found (a PDF; an EPUB's diagrams are its pictures). */
  select?: { on: boolean; toggle(): void };
  /** The size of the pages in percent; a step of 0 is back to 100%. */
  zoom: { percent: number; by(step: number): void; canOut: boolean; canIn: boolean };
  onLibrary(): void; onPage(n: number): void; onChapter(c: Chapter): void;
}) {
  const t = useT();
  return (
    <header className="rd-bar">
      <button type="button" className="rd-back" onClick={onLibrary} data-testid="read-library">
        <Icon d="M15 6l-6 6 6 6" />
        <span>{t("readLibrary")}</span>
      </button>
      <span className="rd-title" title={name}>{name}</span>
      <Contents chapters={chapters} showPage={pages !== undefined} onChapter={onChapter} />
      <DiagramNav {...nav} />
      {select && (
        <button type="button" className={`rd-chip rd-select ${select.on ? "on" : ""}`} onClick={select.toggle} aria-pressed={select.on} title={t("readSelectTitle")} data-testid="read-select">
          <Icon d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M12 9v6M9 12h6" />
          <span>{select.on ? t("readCancel") : t("readSelect")}</span>
        </button>
      )}
      {search && (
        <button type="button" className={`rd-icon rd-search-btn ${search.on ? "on" : ""}`} onClick={search.toggle} aria-pressed={search.on} aria-label={t("readSearch")} title={t("readSearch")} data-testid="read-search-open">
          <Icon d="M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM21 21l-4.35-4.35" />
        </button>
      )}
      <Export {...exported} />
      {pages !== undefined && (
        <label className="rd-pagebox" title={t("readGoToPage")} style={{ ["--digits" as string]: String(pages).length }}>
          <svg className="rd-pagebox-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden><path d={PAGE_ICON} /></svg>
          <input type="number" inputMode="numeric" min={1} max={pages} value={page} aria-label={t("readGoToPage")} onFocus={(e) => e.target.select()} onChange={(e) => onPage(Number(e.target.value))} data-testid="read-page" />
          <span>/ {pages}</span>
        </label>
      )}
      <MoreSheet chapters={chapters} showPage={pages !== undefined} exported={exported} select={select} search={search} onChapter={onChapter} />
      <div className="rd-zoom">
        <button type="button" className="rd-icon" onClick={() => zoom.by(-1)} disabled={!zoom.canOut} aria-label={t("readZoomOut")} title={t("readZoomOut")} data-testid="read-zoom-out"><Icon d="M5 12h14" width={2.2} /></button>
        <button type="button" className="rd-zoom-now" onClick={() => zoom.by(0)} disabled={zoom.percent === 100} title={t("readZoomReset")} aria-label={t("readZoomReset")} data-testid="read-zoom">{zoom.percent}%</button>
        <button type="button" className="rd-icon" onClick={() => zoom.by(1)} disabled={!zoom.canIn} aria-label={t("readZoomIn")} title={t("readZoomIn")} data-testid="read-zoom-in"><Icon d="M12 5v14M5 12h14" width={2.2} /></button>
      </div>
    </header>
  );
}
