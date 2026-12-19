import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { ReaderHostProvider, useReaderHost, useT, useTrack, type ReaderHost } from "./host";
import { Library } from "./Library";
import { addBook, diagramCounts, fileOf, listBooks, markSampleShelved, readShelf, removeBook, sampleShelved, saveBook, saveDiagrams, takeIncoming, type Book, type SampleDiagrams } from "./store";
import { FINDER } from "./protocol";
import { configurePdf, coverOf, openPdf, type Doc } from "./pdf";
import { Reader } from "./Reader";
import type { Epub } from "./epub";

/** EPUB is read by its own code, loaded when an EPUB is opened: a reader of PDFs does not download it. */
const epubCode = () => import("./epub");
const EpubReader = lazy(() => import("./EpubReader").then((m) => ({ default: m.EpubReader })));

/** An EPUB is a zip whose first file is "mimetype", holding "application/epub+zip". */
async function isEpub(file: Blob, name: string): Promise<boolean> {
  if (/\.epub$/i.test(name) || file.type === "application/epub+zip") return true;
  const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  return head[0] === 0x50 && head[1] === 0x4b && new TextDecoder().decode(head.subarray(30)).startsWith("mimetypeapplication/epub+zip");
}

/**
 * A chess book read in the browser (founder 2026-12-05): the library, or a book open; a PDF dropped anywhere on
 * the page opens it. The address keeps the open book (#<id>), so a reload stays in it. The site around it is the
 * host's (ReaderHost): fenshot.com/read and kibitzo.com/read are this same reader.
 */
/**
 * Why a book could not be opened, counted without the book (founder 2026-12-08: 8 readers in a day could not open
 * their PDF and the count said only "cant-open"): the step that failed (pdf.js reading the file, or the browser
 * keeping it) and the error's name, as pdf.js and the browser give it (PasswordException, InvalidPDFException,
 * QuotaExceededError ...).
 */
const staged = (stage: "pdf" | "epub" | "store", err: unknown) => Object.assign(new Error(stage), { stage, cause: err });
function failureOf(err: unknown): { stage: string; error: string } {
  const e = err as { stage?: string; cause?: unknown; name?: string };
  const cause = (e?.cause ?? err) as { name?: string } | undefined;
  return { stage: e?.stage ?? "other", error: (cause?.name || "unknown").slice(0, 40) };
}
/** What the reader is told: a locked PDF and a full browser are his to fix, so he hears which it is. */
function messageFor(err: unknown): "readCantOpen" | "readLocked" | "readNoRoom" | "readDrm" {
  const { error } = failureOf(err);
  if (error === "PasswordException") return "readLocked";
  if (error === "DrmError") return "readDrm";
  if (error === "QuotaExceededError") return "readNoRoom";
  return "readCantOpen";
}

type Read = { doc: Doc; epub?: undefined } | { epub: Epub; doc?: undefined };
type Opened = Read & { book: Book };
async function readBook(file: Blob, epub: boolean): Promise<Read> {
  if (epub) return { epub: await epubCode().then((m) => m.openEpub(file)).catch((err) => { throw staged("epub", err); }) };
  return { doc: await openPdf(file).catch((err) => { throw staged("pdf", err); }) };
}
const pagesOf = (read: Read) => (read.epub ? read.epub.parts.length : read.doc.numPages);

export function BookReader({ host }: { host: ReaderHost }) {
  configurePdf(host.pdf);
  return <ReaderHostProvider value={host}><ReadApp /></ReaderHostProvider>;
}

function ReadApp() {
  const t = useT();
  const count = useTrack();
  const { header, sampleBook, shelf } = useReaderHost();
  // null until the shelf has been read from this device: the library is drawn once, whole, never empty first. A site
  // that read it already (ReaderHost.shelf) has it drawn in the first frame.
  const [books, setBooks] = useState<Book[] | null>(shelf?.books ?? null);
  const [open, setOpen] = useState<Opened | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [counts, setCounts] = useState<Map<string, number>>(shelf?.counts ?? new Map());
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
      const read = await readBook(file, book.kind === "epub");
      const pages = pagesOf(read);
      const now = { ...book, pages, page: Math.min(book.page, pages), opened: Date.now() };
      await saveBook(now);
      history.replaceState(null, "", `#${encodeURIComponent(book.id)}`);
      count("read-reopen", { pages, page: now.page, ...(read.epub ? { epub: true } : {}) });
      setOpen({ book: now, ...read });
    } catch (err) {
      count("read-fail", { why: "cant-reopen", ...failureOf(err) });
      setError(t(messageFor(err)));
    } finally {
      setBusy(false);
    }
  }, [t, count]);

  const openFile = useCallback(async (file: File) => {
    const epub = await isEpub(file, file.name).catch(() => false);
    if (!epub && file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) { count("read-fail", { why: "not-pdf" }); setError(t("readNotPdf")); return; }
    setBusy(true);
    setError(null);
    try {
      const read = await readBook(file, epub);
      const cover = read.epub ? await epubCode().then((m) => m.epubCover(read.epub)) : await coverOf(read.doc);
      const pages = pagesOf(read);
      const book = await addBook(file, pages, { cover, ...(read.epub ? { kind: "epub" as const } : {}) }).catch((err) => { read.epub?.close(); throw staged("store", err); });
      count("read-open", { pages, ...(read.epub ? { epub: true } : {}) });
      history.replaceState(null, "", `#${encodeURIComponent(book.id)}`);
      setOpen({ book: { ...book, opened: Date.now() }, ...read });
    } catch (err) {
      count("read-fail", { why: "cant-open", mb: Math.round(file.size / 1048576), ...failureOf(err) });
      setError(t(messageFor(err)));
    } finally {
      setBusy(false);
    }
  }, [t, count]);

  /** The site's sample book, fetched and opened as a file the visitor dropped: it joins his library. */
  const openSample = useCallback(async () => {
    if (!sampleBook) return;
    count("read-sample");
    try {
      const response = await fetch(sampleBook.url);
      if (!response.ok) throw new Error(String(response.status));
      await openFile(new File([await response.blob()], sampleBook.fileName, { type: "application/pdf" }));
    } catch {
      setError(t("readCantOpen"));
    }
  }, [sampleBook, count, openFile, t]);

  /** At the first visit, the sample is put on the shelf, read already when the site ships its diagrams. */
  const shelveSample = useCallback(async () => {
    if (!sampleBook || sampleShelved()) return;
    markSampleShelved();
    try {
      const response = await fetch(sampleBook.url);
      if (!response.ok) return;
      const file = new File([await response.blob()], sampleBook.fileName, { type: "application/pdf" });
      const doc = await openPdf(file);
      const book = await addBook(file, doc.numPages, { cover: await coverOf(doc) });
      void doc.loadingTask.destroy();
      const read = sampleBook.diagramsUrl ? await fetch(sampleBook.diagramsUrl).then((r) => (r.ok ? (r.json() as Promise<SampleDiagrams>) : null)).catch(() => null) : null;
      if (read?.finder === FINDER) {
        for (let n = 1; n <= book.pages; n++) await saveDiagrams(book.id, n, { full: true, finder: FINDER, list: read.pages[n] ?? [] });
      }
      await refresh();
    } catch { /* the reader works as well without it */ }
  }, [sampleBook, refresh]);

  // Once, on arrival: the library, and the book the address names.
  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current) return;
    arrived.current = true;
    void (shelf ? Promise.resolve(shelf) : readShelf()).then(async ({ books: all, counts: found }) => {
      setCounts(found);
      setBooks(all);
      if (!all.length) void shelveSample();
      const id = decodeURIComponent(location.hash.slice(1));
      if (id === "incoming") {
        const file = await takeIncoming();
        if (file) return void openFile(file);
      }
      const book = id ? all.find((b) => b.id === id) : undefined;
      if (book) void openBook(book);
    }).catch(() => setBooks([]));
  }, [openBook, openFile, shelveSample, shelf]);

  // A PDF dropped anywhere on the page, in the library or over a book.
  useEffect(() => {
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); };
    const drop = (e: DragEvent) => { const f = e.dataTransfer?.files[0]; if (f) { e.preventDefault(); void openFile(f); } };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => { window.removeEventListener("dragover", over); window.removeEventListener("drop", drop); };
  }, [openFile]);

  const toLibrary = useCallback(() => {
    void open?.doc?.loadingTask.destroy();
    open?.epub?.close();
    history.replaceState(null, "", location.pathname + location.search);
    setOpen(null);
    void refresh();
  }, [open, refresh]);
  const progress = useCallback((page: number, at?: number) => {
    setOpen((now) => {
      if (!now || (now.book.page === page && now.book.at === at)) return now;
      const book = { ...now.book, page, opened: Date.now(), ...(at !== undefined ? { at } : {}) };
      void saveBook(book);
      return { ...now, book };
    });
  }, []);

  useEffect(() => { document.body.classList.toggle("reading", open !== null); }, [open]);

  if (open?.epub) return <Suspense fallback={<div className="fsr-library" />}><EpubReader key={open.book.id} book={open.book} epub={open.epub} onLibrary={toLibrary} onProgress={progress} /></Suspense>;
  if (open?.doc) return <Reader key={open.book.id} book={open.book} doc={open.doc} onLibrary={toLibrary} onProgress={progress} />;
  if (!books) return <div className="fsr-library" />;
  return (
    <div className="fsr-library">
      {header}
      <Library books={books} counts={counts} busy={busy} error={error} onFile={(f) => void openFile(f)} onSample={() => void openSample()} onOpen={(b) => void openBook(b)}
        onRename={(b, name) => void saveBook({ ...b, name, renamed: true }).then(refresh)} onRemove={(b) => void removeBook(b.id).then(refresh)} />
    </div>
  );
}
