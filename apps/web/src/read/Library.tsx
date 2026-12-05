import { useEffect, useRef, useState } from "react";
import { DemoVideo } from "../Demo";
import { useT } from "../i18n";
import { fileNameOf, sizeText, type Book } from "./store";

/**
 * The reader's first screen: the door for a new book, the books kept on this device as a list, the one opened last
 * first (each row: the first page, the name, how many diagrams, how far the reader got, when he last opened it,
 * and the way back in), and what the reader does.
 */
const COVER_ICON = "M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19";

/** When a book was last opened, in the page's language: "today", "yesterday", "3 Dec", "3 Dec 2025". */
function openedOn(at: number): string {
  const lang = document.documentElement.lang || "en";
  const day = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  const ago = Math.round((day(Date.now()) - day(at)) / 86400000);
  if (ago <= 1) {
    const words = new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(-ago, "day");
    return words.charAt(0).toLocaleUpperCase(lang) + words.slice(1);
  }
  const sameYear = new Date(at).getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) }).format(at);
}

/** Rename and Remove, behind one button: a row shows one action, the one most wanted. */
function RowMenu({ onRename, onRemove }: { onRename(): void; onRemove(): void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!holder.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("pointerdown", away); window.removeEventListener("keydown", key); };
  }, [open]);
  const pick = (run: () => void) => () => { setOpen(false); run(); };
  return (
    <div className="lib-menu" ref={holder}>
      <button type="button" className="rd-icon" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={t("readMore")} title={t("readMore")} data-testid="read-book-menu">
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>
      </button>
      {open && (
        <ul className="lib-menu-list" role="menu">
          <li><button type="button" role="menuitem" onClick={pick(onRename)} data-testid="read-rename">{t("readRename")}</button></li>
          <li><button type="button" role="menuitem" className="lib-danger" onClick={pick(onRemove)} data-testid="read-remove">{t("readRemove")}</button></li>
        </ul>
      )}
    </div>
  );
}

function BookRow({ book, diagrams, onOpen, onRename, onRemove }: { book: Book; diagrams: number; onOpen(): void; onRename(name: string): void; onRemove(): void }) {
  const t = useT();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState(book.name);
  const share = book.pages > 1 ? Math.round(((book.page - 1) / (book.pages - 1)) * 100) : 0;
  const save = () => {
    const next = name.trim();
    if (next && next !== book.name) onRename(next);
    else setName(book.name);
    setNaming(false);
  };
  return (
    <li className="lib-row" data-testid="read-book">
      <button type="button" className="lib-cover" onClick={onOpen} aria-label={book.name} tabIndex={-1}>
        {book.cover ? <img src={book.cover} alt="" /> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={COVER_ICON} /></svg>}
      </button>
      <div className="lib-about">
        {naming ? (
          <form className="lib-rename" onSubmit={(e) => { e.preventDefault(); save(); }}>
            <input autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Escape") { setName(book.name); setNaming(false); } }} aria-label={t("readRename")} data-testid="read-rename-input" />
          </form>
        ) : (
          <button type="button" className="lib-name" onClick={onOpen} title={book.renamed ? fileNameOf(book) : book.name}>{book.name}</button>
        )}
        <p className="lib-meta">
          {diagrams > 0 && <><b>{t("readDiagramsShort", { n: diagrams })}</b><span aria-hidden> · </span></>}
          {t("readPageOf", { page: book.page, pages: book.pages })}<span className="lib-size"><span aria-hidden> · </span>{sizeText(book.size)}</span>
          <span className="lib-when-inline" aria-hidden> · {openedOn(book.opened)}</span>
        </p>
        <div className="lib-progress" role="progressbar" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${share}%` }} /></div>
      </div>
      <time className="lib-when" dateTime={new Date(book.opened).toISOString()} title={new Date(book.opened).toLocaleString()} data-testid="read-book-when">{openedOn(book.opened)}</time>
      <button type="button" className="btn btn-primary btn-quiet lib-open" onClick={onOpen} data-testid="read-continue">
        {book.page > 1 ? t("readOpenAt", { page: book.page }) : t("readOpen")}
      </button>
      <RowMenu onRename={() => { setName(book.name); setNaming(true); }} onRemove={() => { if (window.confirm(t("readRemoveAsk"))) onRemove(); }} />
    </li>
  );
}

export function Library({ books, counts, busy, error, onFile, onOpen, onRename, onRemove }: {
  books: Book[]; counts: Map<string, number>; busy: boolean; error: string | null;
  onFile(file: File): void; onOpen(book: Book): void; onRename(book: Book, name: string): void; onRemove(book: Book): void;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const points = [
    { title: "readWhy1", sub: "readWhy1Sub", icon: "M4 6h16M4 12h10M4 18h6M17 15l2 2 3-4" },
    { title: "readWhy2", sub: "readWhy2Sub", icon: "M5 3h14v14H5zM5 10h14M12 3v14M8 21h8" },
    { title: "readWhy3", sub: "readWhy3Sub", icon: "M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4" },
  ] as const;
  return (
    <main className="lib">
      <div
        className={`dropzone lib-drop ${over ? "dropzone-active" : ""} ${busy ? "dropzone-busy" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}
        onClick={() => input.current?.click()}
        data-testid="read-drop"
      >
        {busy ? (
          <div className="scan-status"><div className="spinner" />{t("readOpening")}</div>
        ) : (
          <>
            <div className="drop-title">{books.length ? t("readAddBook") : t("readDropTitle")}</div>
            <button type="button" className="btn btn-primary lib-choose" onClick={(e) => { e.stopPropagation(); input.current?.click(); }} data-testid="read-choose">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z" /><path d="M14 3v5h5M12 18v-6M9 15l3-3 3 3" /></svg>
              {t("readChoose")}
            </button>
            <div className="drop-sub">{t("readDropSub")}</div>
            <div className="drop-hint">{t("readPrivate")}</div>
            {error && <div className="noboard">{error}</div>}
          </>
        )}
        <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
      </div>

      {books.length === 0 && <DemoVideo src="/read/reader-demo.mp4" poster="/read/reader-demo-poster.jpg" seenKey="fenshot-reader-demo-seen" ratio="1748 / 1080" />}

      {books.length > 0 && (
        <section className="lib-section">
          <div className="lib-head">
            <h2>{t("readShelf")}</h2>
            <span>{books.length === 1 ? t("readShelfOne") : t("readShelfCount", { n: books.length })}</span>
          </div>
          <ul className="lib-list">
            {books.map((b) => <BookRow key={b.id} book={b} diagrams={counts.get(b.id) ?? 0} onOpen={() => onOpen(b)} onRename={(name) => onRename(b, name)} onRemove={() => onRemove(b)} />)}
          </ul>
        </section>
      )}

      <ul className="lib-points">
        {points.map((point) => (
          <li key={point.title}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={point.icon} /></svg>
            <p className="lib-point-title">{t(point.title)}</p>
            <p className="lib-point-sub">{t(point.sub)}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}
