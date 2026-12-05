import { useCallback, useEffect, useRef, useState } from "react";
import { ReaderHostProvider, useReaderHost, useT, useTrack, type ReaderHost } from "./host";
import { Library } from "./Library";
import { addBook, diagramCounts, fileOf, listBooks, removeBook, saveBook, takeIncoming, type Book } from "./store";
import { configurePdf, coverOf, openPdf, type Doc } from "./pdf";
import { Reader } from "./Reader";

/**
 * A chess book read in the browser (founder 2026-12-05): the library, or a book open; a PDF dropped anywhere on
 * the page opens it. The address keeps the open book (#<id>), so a reload stays in it. The site around it is the
 * host's (ReaderHost): fenshot.com/read and kibitzo.com/read are this same reader.
 */
export function BookReader({ host }: { host: ReaderHost }) {
  configurePdf(host.pdf);
  return <ReaderHostProvider value={host}><ReadApp /></ReaderHostProvider>;
}

function ReadApp() {
  const t = useT();
  const count = useTrack();
  const { header } = useReaderHost();
  const [books, setBooks] = useState<Book[]>([]);
  const [open, setOpen] = useState<{ book: Book; doc: Doc } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [counts, setCounts] = useState<Map<string, number>>(new Map());
  const refresh = useCallback(() => {
    void diagramCounts().then(setCounts).catch(() => setCounts(new Map()));
    return listBooks().then(setBooks).catch(() => setBooks([]));
  }, []);

  const openBook = useCallback(async (book: Book) => {
    setBusy(true);
    setError(null);
    try {
      const file = await fileOf(book.id);
      if (!file) throw new Error("gone");
      const doc = await openPdf(file);
      const now = { ...book, pages: doc.numPages, page: Math.min(book.page, doc.numPages), opened: Date.now() };
      await saveBook(now);
      history.replaceState(null, "", `#${encodeURIComponent(book.id)}`);
      count("read-reopen", { pages: doc.numPages, page: now.page });
      setOpen({ book: now, doc });
    } catch {
      count("read-fail", { why: "cant-reopen" });
      setError(t("readCantOpen"));
    } finally {
      setBusy(false);
    }
  }, [t, count]);

  const openFile = useCallback(async (file: File) => {
    if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) { count("read-fail", { why: "not-pdf" }); setError(t("readNotPdf")); return; }
    setBusy(true);
    setError(null);
    try {
      const doc = await openPdf(file);
      const book = await addBook(file, doc.numPages, { cover: await coverOf(doc) });
      count("read-open", { pages: doc.numPages });
      history.replaceState(null, "", `#${encodeURIComponent(book.id)}`);
      setOpen({ book: { ...book, opened: Date.now() }, doc });
    } catch {
      count("read-fail", { why: "cant-open" });
      setError(t("readCantOpen"));
    } finally {
      setBusy(false);
    }
  }, [t, count]);

  // Once, on arrival: the library, and the book the address names.
  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current) return;
    arrived.current = true;
    void listBooks().then(async (all) => {
      setBooks(all);
      void diagramCounts().then(setCounts).catch(() => {});
      const id = decodeURIComponent(location.hash.slice(1));
      if (id === "incoming") {
        const file = await takeIncoming();
        if (file) return void openFile(file);
      }
      const book = id ? all.find((b) => b.id === id) : undefined;
      if (book) void openBook(book);
    }).catch(() => setBooks([]));
  }, [openBook, openFile]);

  // A PDF dropped anywhere on the page, in the library or over a book.
  useEffect(() => {
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); };
    const drop = (e: DragEvent) => { const f = e.dataTransfer?.files[0]; if (f) { e.preventDefault(); void openFile(f); } };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => { window.removeEventListener("dragover", over); window.removeEventListener("drop", drop); };
  }, [openFile]);

  const toLibrary = useCallback(() => {
    void open?.doc.loadingTask.destroy();
    history.replaceState(null, "", location.pathname + location.search);
    setOpen(null);
    void refresh();
  }, [open, refresh]);
  const progress = useCallback((page: number) => {
    setOpen((now) => {
      if (!now || now.book.page === page) return now;
      const book = { ...now.book, page, opened: Date.now() };
      void saveBook(book);
      return { ...now, book };
    });
  }, []);

  useEffect(() => { document.body.classList.toggle("reading", open !== null); }, [open]);

  if (open) return <Reader key={open.book.id} book={open.book} doc={open.doc} onLibrary={toLibrary} onProgress={progress} />;
  return (
    <div className="fsr-library">
      {header}
      <Library books={books} counts={counts} busy={busy} error={error} onFile={(f) => void openFile(f)} onOpen={(b) => void openBook(b)}
        onRename={(b, name) => void saveBook({ ...b, name, renamed: true }).then(refresh)} onRemove={(b) => void removeBook(b.id).then(refresh)} />
    </div>
  );
}
