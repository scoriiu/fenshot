/**
 * The reader's library: the visitor's books, kept on this device and nowhere else (IndexedDB). A book's file, its
 * name (the visitor may change it), the page he stopped on, and the diagrams found on each page so far, so a page
 * is read once and opens at once the next time.
 */
export interface Book {
  id: string;
  /** The file's name without ".pdf" or ".epub", until the reader gives the book another (`renamed`). */
  name: string;
  /** An EPUB book; a book without it is a PDF. */
  kind?: "epub";
  renamed?: boolean;
  size: number;
  pages: number;
  /** The page last read, 1-based (in an EPUB, the part of the book). */
  page: number;
  /** In an EPUB, how far into that part the reader was, 0..1. */
  at?: number;
  added: number;
  opened: number;
  /** The first page as a small picture (a data URL). */
  cover?: string;
}

/** A diagram on a page: where it is (fractions of the page) and what was read. */
export interface Diagram {
  x0: number; y0: number; x1: number; y1: number;
  placement: string;
  flipped: boolean;
  /** The least and the mean confidence over the 64 squares, 0..1. */
  min: number;
  mean: number;
  /** Who is to move, when the book says so beside the diagram. */
  turn?: "w" | "b";
  /** In an EPUB, the picture of its part the diagram is in (0-based); the box is then in fractions of that picture. */
  image?: number;
}

const DB = "fenshot-read", VERSION = 1;
let opening: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains("books")) d.createObjectStore("books", { keyPath: "id" });
      if (!d.objectStoreNames.contains("files")) d.createObjectStore("files");
      if (!d.objectStoreNames.contains("diagrams")) d.createObjectStore("diagrams");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return opening;
}

const done = <T,>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
const ended = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error); });

/** The name of the file a book came from: its id is "<time>:<file name>". */
export const fileNameOf = (book: Book) => book.id.slice(book.id.indexOf(":") + 1);

export async function listBooks(): Promise<Book[]> {
  const books = await done((await db()).transaction("books").objectStore("books").getAll() as IDBRequest<Book[]>);
  // A book the reader has not renamed is called by its file's name, also one first named by the title inside the PDF
  // (founder 2026-12-05: a PDF's own title is often a tool's word, "Print Diagram", not the book's name).
  return books.map((b) => (b.renamed ? b : { ...b, name: titleOf(fileNameOf(b)) })).sort((a, b) => b.opened - a.opened);
}

/** A file's name without ".pdf" or ".epub", as the book's first name. */
export const titleOf = (fileName: string) => fileName.replace(/\.(pdf|epub)$/i, "").replace(/[_]+/g, " ").trim() || "Book";

/** Keep a file in the library. The same file (name and size) dropped again is the book already there. */
export async function addBook(file: File, pages: number, about: { cover?: string; kind?: "epub" } = {}): Promise<Book> {
  const known = (await listBooks()).find((b) => b.size === file.size && b.id.endsWith(`:${file.name}`));
  if (known) return known;
  const now = Date.now();
  const book: Book = { id: `${now.toString(36)}:${file.name}`, name: titleOf(file.name), size: file.size, pages, page: 1, added: now, opened: now, cover: about.cover, ...(about.kind ? { kind: about.kind } : {}) };
  const tx = (await db()).transaction(["books", "files"], "readwrite");
  tx.objectStore("books").put(book);
  tx.objectStore("files").put(file, book.id);
  await ended(tx);
  return book;
}

export async function fileOf(id: string): Promise<Blob | undefined> {
  return done((await db()).transaction("files").objectStore("files").get(id) as IDBRequest<Blob | undefined>);
}

export async function saveBook(book: Book): Promise<void> {
  const tx = (await db()).transaction("books", "readwrite");
  tx.objectStore("books").put(book);
  await ended(tx);
}

export async function removeBook(id: string): Promise<void> {
  const tx = (await db()).transaction(["books", "files", "diagrams"], "readwrite");
  tx.objectStore("books").delete(id);
  tx.objectStore("files").delete(id);
  tx.objectStore("diagrams").delete(IDBKeyRange.bound(`${id}#`, `${id}#\uffff`));
  await ended(tx);
}

/** A book dropped on the scanner's page goes to the reader through here: kept under one name, taken once. */
const INCOMING = "incoming";

export async function handOver(file: File): Promise<void> {
  const tx = (await db()).transaction("files", "readwrite");
  tx.objectStore("files").put(file, INCOMING);
  await ended(tx);
}

export async function takeIncoming(): Promise<File | undefined> {
  const tx = (await db()).transaction("files", "readwrite");
  const file = await done(tx.objectStore("files").get(INCOMING) as IDBRequest<File | undefined>);
  tx.objectStore("files").delete(INCOMING);
  await ended(tx);
  return file;
}

/** What is known of a page's diagrams. `full`: the whole page was searched; without it only the diagrams the
 *  reader double-clicked are there, and the page is still to be searched. */
export interface PageDiagrams {
  full: boolean;
  list: Diagram[];
  /** Which finder searched the page (find.ts): a page searched by an older one is searched again. */
  finder?: number;
}

export async function diagramsOf(id: string, page: number): Promise<PageDiagrams | undefined> {
  return done((await db()).transaction("diagrams").objectStore("diagrams").get(`${id}#${page}`) as IDBRequest<PageDiagrams | undefined>);
}

/** Everything known of a book's diagrams, by page. */
export async function allDiagrams(id: string): Promise<Map<number, PageDiagrams>> {
  const store = (await db()).transaction("diagrams").objectStore("diagrams");
  const range = IDBKeyRange.bound(`${id}#`, `${id}#\uffff`);
  const [keys, values] = await Promise.all([done(store.getAllKeys(range)), done(store.getAll(range) as IDBRequest<PageDiagrams[]>)]);
  return new Map(keys.map((key, i) => [Number(String(key).slice(id.length + 1)), values[i]]));
}

/** How many diagrams are known in each book, by book. */
/** The shelf at once: the books and their diagram counts (host.tsx, ReaderHost.shelf). */
export async function readShelf(): Promise<{ books: Book[]; counts: Map<string, number> }> {
  const [books, counts] = await Promise.all([listBooks(), diagramCounts().catch(() => new Map<string, number>())]);
  return { books, counts };
}

export async function diagramCounts(): Promise<Map<string, number>> {
  const store = (await db()).transaction("diagrams").objectStore("diagrams");
  const [keys, values] = await Promise.all([done(store.getAllKeys()), done(store.getAll() as IDBRequest<PageDiagrams[]>)]);
  const counts = new Map<string, number>();
  keys.forEach((key, i) => {
    const id = String(key).slice(0, String(key).lastIndexOf("#"));
    counts.set(id, (counts.get(id) ?? 0) + values[i].list.length);
  });
  return counts;
}

export async function saveDiagrams(id: string, page: number, known: PageDiagrams): Promise<void> {
  const tx = (await db()).transaction("diagrams", "readwrite");
  tx.objectStore("diagrams").put(known, `${id}#${page}`);
  await ended(tx);
}

/** "4.9 MB", "812 KB". */
export function sizeText(bytes: number): string {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** A book already read, shipped beside it: the diagrams of each page, by the finder that found them. */
export interface SampleDiagrams { finder: number; pages: Record<string, Diagram[]> }

const SAMPLE_SHELVED = "chess-book-reader:sample-shelved";
/** The sample was put on the shelf once: it is not put there again (the visitor may have removed it). */
export function sampleShelved(): boolean {
  try { return localStorage.getItem(SAMPLE_SHELVED) === "1"; } catch { return true; }
}
export function markSampleShelved(): void {
  try { localStorage.setItem(SAMPLE_SHELVED, "1"); } catch { /* a private window keeps nothing */ }
}
