import { createContext, useCallback, useContext, type ComponentType, type ReactNode } from "react";
import type { Recognition } from "./protocol";
import type { Diagram } from "./store";

/**
 * What a site gives the reader: where the model and pdf.js's files are, the search worker, its words, where to
 * count what readers do, and the board beside the page. fenshot.com and kibitzo.com each give their own; the
 * reader itself (finding diagrams, the pages, the library) is this one package, so the two can never drift.
 */
export interface Picked {
  /** The page the diagram is on (in an EPUB, the part of the book). */
  page: number;
  /** In an EPUB, which has no pages: the title of the part the diagram is in, for the board to say where it is from. */
  chapter?: string;
  diagram: Diagram;
  /** Nothing could be read where the reader pointed: an empty board to set up, the book beside it. */
  byHand?: boolean;
}

export interface BoardPanelProps {
  picked: Picked;
  onClose(): void;
}

export interface ReaderHost {
  /** Where the tile model (@scoriiu/fenshot's chess-tiles-v2.onnx) and onnxruntime-web's wasm files are served. */
  recognition: Recognition;
  /**
   * Start the search worker. The site has a file of one line, `import "@kibitzo/chess-book-reader/worker"`, and
   * answers here with `new Worker(new URL("./that-file", import.meta.url), { type: "module" })`, so its own
   * bundler builds the worker. Called once for a book that is opened; the reader ends it.
   */
  searchWorker(): Worker;
  /** pdf.js: its worker, and a base address holding wasm/, cmaps/, standard_fonts/ and iccs/ (scripts/sync-pdfjs.mjs). */
  pdf: { workerSrc: string; assets: string };
  t(key: ReaderKey, vars?: Record<string, string | number>): string;
  /** One anonymous count of something a reader did. Never the book, a page or a position. */
  track?(event: string, data?: Record<string, string | number | boolean>): void;
  /** The board beside the page, inside the reader's side panel (a bottom sheet on a phone). */
  BoardPanel: ComponentType<BoardPanelProps>;
  /** Over the library: the site's own header. */
  header?: ReactNode;
  /** Under the place to drop a book, while the library is empty (a demo film, say). */
  emptyLibrary?: ReactNode;
  /**
   * A book already on the shelf at the first visit, to see the reader work, kept like the visitor's own (he may
   * remove it, and it does not come back by itself). A public-domain book the site serves; `fileName` names it.
   * `diagramsUrl`: the book already read, as SampleDiagrams, so it opens with its diagrams found.
   */
  sampleBook?: { url: string; fileName: string; diagramsUrl?: string };
  /**
   * The shelf, read before the reader is drawn (readShelf): its first drawing is then the whole library, so a site
   * that shows the page as it last was (a copy taken on leaving) can take it over without a frame of change.
   */
  shelf?: Shelf;
  /**
   * On a narrow screen, the board as a drawer the reader drags to three places (open, half the screen, down to its
   * grip; BoardDrawer.tsx) instead of the fixed sheet. Off unless the site turns it on: a site keeps the sheet it
   * has until it chooses the drawer.
   */
  boardDrawer?: boolean;
}

/** The books on this device and how many diagrams each holds. */
export interface Shelf {
  books: import("./store").Book[];
  counts: Map<string, number>;
}

export const READER_EN = {
  "readWhy1": "Every diagram, counted",
  "readWhy1Sub": "fenshot goes through the whole book as you read. The bar says how many diagrams it holds, and its arrows take you from one to the next.",
  "readWhy2": "Play it, or play Boris",
  "readWhy2Sub": "A click puts a diagram on a board next to the page: legal moves, Stockfish if you ask for it, and a game against Kibitzo's coach from that position.",
  "readWhy3": "Your book stays with you",
  "readWhy3Sub": "The book is read by your browser and kept on this computer, never uploaded. It opens again on the page where you left it.",
  "readAddBook": "Add a book",
  "readByHand": "Set it up by hand",
  "readCancel": "Cancel",
  "readCantOpen": "This book could not be opened.",
  "readChoose": "Open a book",
  "readContents": "Contents",
  "readDiagramNext": "Next diagram",
  "readDiagramPrev": "Previous diagram",
  "readDiagrams": "{n} diagrams in this book",
  "readDiagramsShort": "{n} diagrams",
  "readDropSub": "or drop it anywhere on this page",
  "readDrm": "This EPUB is copy protected (DRM), so it cannot be read here. Books without DRM open.",
  "readDropTitle": "Open a chess book",
  "readExport": "Export the diagrams",
  "readExportFen": "FEN list",
  "readExportPgn": "PGN file",
  "readFinding": "Finding the diagrams: {done} of {pages} pages",
  "readFindingPictures": "Finding the diagrams: {done} of {pages} pictures",
  "readGoToPage": "Go to page",
  "readHint": "Double-click a diagram",
  "readHintSub": "It opens here as a board you can play on. The arrows at the top go from one diagram to the next.",
  "readHintEpub": "Click a diagram",
  "readLibrary": "Library",
  "readLocked": "This PDF is locked with a password, so it cannot be read here.",
  "readMore": "More",
  "readNoDiagram": "No diagram could be read there.",
  "readNoRoom": "This browser has no room left to keep the book. Remove a book from your library and try again.",
  "readNotPdf": "That file is not a PDF or an EPUB.",
  "readOpen": "Open",
  "readOpenAt": "Open at page {page}",
  "readPart": "Part {n}",
  "readOpening": "Opening your book…",
  "readPageOf": "Page {page} of {pages}",
  "readPercent": "{percent}% read",
  "readPrivate": "Read inside your browser. Your book is never uploaded.",
  "readRemove": "Remove",
  "readRemoveAsk": "Remove this book from this device?",
  "readRename": "Rename",
  "readResize": "Resize the board",
  "readSearch": "Search the book",
  "readSearchClose": "Close the search",
  "readSearchCount": "{i} of {n}",
  "readSearchNext": "Next place",
  "readSearchNone": "Not in this book",
  "readSearchPlaceholder": "Search the book",
  "readSearchPrev": "Previous place",
  "readSearchReading": "Reading the text: {done} of {pages} pages",
  "readSearchScan": "This book is a scan: it has no text to search",
  "readSample": "No book at hand? Open a sample book",
  "readSelect": "Select diagram",
  "readSelectHint": "Drag a box around the diagram.",
  "readSelectTitle": "Draw a box around a diagram that was not found",
  "readShelf": "On this device",
  "readShelfCount": "{n} books",
  "readShelfOne": "1 book",
  "readZoomIn": "Larger",
  "readZoomOut": "Smaller",
  "readZoomReset": "Back to 100%"
} as const;
export type ReaderKey = keyof typeof READER_EN;

/** English words with {placeholders} filled, for a site with no translations of its own. */
export function englishWords(key: ReaderKey, vars?: Record<string, string | number>): string {
  return READER_EN[key].replace(/\{(\w+)\}/g, (m, v: string) => (vars && v in vars ? String(vars[v]) : m));
}

const HostContext = createContext<ReaderHost | null>(null);
export const ReaderHostProvider = HostContext.Provider;
export function useReaderHost(): ReaderHost {
  const host = useContext(HostContext);
  if (!host) throw new Error("the reader needs a ReaderHostProvider");
  return host;
}
/** The site's words, as `t`. */
export const useT = () => useReaderHost().t;
/** `track`, safe to call when the site counts nothing. The same function from one render to the next. */
export function useTrack() {
  const { track } = useReaderHost();
  return useCallback((event: string, data?: Record<string, string | number | boolean>) => track?.(event, data), [track]);
}
