import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useT, useTrack } from "./host";
import type { Doc } from "./pdf";
import type { Box } from "./protocol";
import { bookText, hitsOn, type Hit, type PageText } from "./textSearch";

/**
 * Searching the book's words: Ctrl or ⌘+F opens it (the browser's own search sees nothing on a page, which is a
 * picture), Enter goes to the next place and Shift+Enter back, Escape closes. Every place found is marked on its
 * page and the one gone to is marked stronger. A book that is a scan has no words, and the box says so.
 */
export interface PageHits { boxes: Box[]; on: boolean }

export function useBookSearch(doc: Doc, goTo: (page: number, box: Box) => void) {
  const count = useTrack();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [text, setText] = useState<PageText[] | null>(null);
  const [read, setRead] = useState(0);
  const [at, setAt] = useState(0);

  // The book's text is read once, the first time the search opens.
  useEffect(() => {
    if (!open || text) return;
    let gone = false;
    void bookText(doc, (n) => { if (!gone) setRead(n); }).then((all) => { if (!gone) setText(all); });
    return () => { gone = true; };
  }, [open, text, doc]);

  const [wanted, setWanted] = useState("");
  useEffect(() => { const id = setTimeout(() => setWanted(query), 180); return () => clearTimeout(id); }, [query]);
  const hits = useMemo(() => (text && wanted.trim().length >= 2 ? text.flatMap((p) => hitsOn(p, wanted)) : []), [text, wanted]);
  const scan = text !== null && text.every((p) => p.pieces.length === 0);

  // A new search starts at the first place; it is counted once, never with its words.
  const found = hits.length > 0;
  useEffect(() => {
    setAt(0);
    if (text && wanted.trim().length >= 2) count("read-search", { found });
  }, [wanted, text, found, count]);

  const goRef = useRef(goTo);
  goRef.current = goTo;
  const show = useCallback((i: number) => {
    const hit = hits[i];
    if (!hit) return;
    const b = hit.boxes;
    goRef.current(hit.page, { x0: Math.min(...b.map((x) => x.x0)), y0: Math.min(...b.map((x) => x.y0)), x1: Math.max(...b.map((x) => x.x1)), y1: Math.max(...b.map((x) => x.y1)) });
  }, [hits]);
  useEffect(() => { if (open && hits.length) show(Math.min(at, hits.length - 1)); }, [hits, at, open, show]);

  const step = (by: 1 | -1) => { if (hits.length) setAt((i) => (i + by + hits.length) % hits.length); };
  const close = () => { setOpen(false); setQuery(""); setWanted(""); };

  /** The places on each page, for its marks. */
  const byPage = useMemo(() => {
    const out = new Map<number, PageHits[]>();
    if (!open) return out;
    hits.forEach((h: Hit, i) => out.set(h.page, [...(out.get(h.page) ?? []), { boxes: h.boxes, on: i === at }]));
    return out;
  }, [hits, at, open]);

  return { open, setOpen, query, setQuery, hits, at, step, close, byPage, reading: open && !text, read, pages: doc.numPages, scan, searched: wanted.trim().length >= 2 };
}

export type BookSearch = ReturnType<typeof useBookSearch>;

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);

/** The search box, a row under the bar over the pages. */
export function SearchRow({ search }: { search: BookSearch }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (search.open) input.current?.focus(); }, [search.open]);
  if (!search.open) return null;
  const { hits, at, query } = search;
  const note = search.reading ? t("readSearchReading", { done: search.read, pages: search.pages })
    : search.scan ? t("readSearchScan")
    : !search.searched ? ""
    : hits.length ? t("readSearchCount", { i: at + 1, n: hits.length }) : t("readSearchNone");
  const key = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") { e.preventDefault(); search.step(e.shiftKey ? -1 : 1); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); search.close(); }
  };
  return (
    <div className="rd-search" role="search" data-testid="read-search">
      <Icon d="M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM21 21l-4.35-4.35" />
      <input ref={input} type="search" value={query} onChange={(e) => search.setQuery(e.target.value)} onKeyDown={key}
        placeholder={t("readSearchPlaceholder")} aria-label={t("readSearchPlaceholder")} enterKeyHint="search" data-testid="read-search-input" />
      <span className={`rd-search-note ${search.searched && !hits.length && !search.reading ? "none" : ""}`} role="status" data-testid="read-search-note">{note}</span>
      <button type="button" className="rd-icon" onClick={() => search.step(-1)} disabled={!hits.length} aria-label={t("readSearchPrev")} title={t("readSearchPrev")} data-testid="read-search-prev"><Icon d="M18 15l-6-6-6 6" /></button>
      <button type="button" className="rd-icon" onClick={() => search.step(1)} disabled={!hits.length} aria-label={t("readSearchNext")} title={t("readSearchNext")} data-testid="read-search-next"><Icon d="M6 9l6 6 6-6" /></button>
      <button type="button" className="rd-icon" onClick={search.close} aria-label={t("readSearchClose")} title={t("readSearchClose")} data-testid="read-search-close"><Icon d="M6 6l12 12M18 6 6 18" /></button>
    </div>
  );
}
