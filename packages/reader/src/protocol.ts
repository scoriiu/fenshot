import type { Diagram } from "./store";

/**
 * What the page and the search worker say to each other (search.ts on the page, worker.ts in the worker). The
 * page draws a book's page into a picture and hands it over; everything after that (finding the boards, the
 * model, the marks beside a board) happens in the worker, so the page's own thread stays free for the reader.
 */
/** Raised when the finder finds more than it did: pages it searched before are then searched again. */
export const FINDER = 8;

export type Box = { x0: number; y0: number; x1: number; y1: number };
/** Where the model and its runtime are, as absolute addresses (a worker cannot resolve the page's relative ones). */
export interface Recognition { modelUrl: string; wasmPaths: string | { mjs: string; wasm: string } }

export type Ask =
  | { type: "init"; recognition: Recognition }
  /** Every diagram of a page. `hints`: where the PDF places pictures shaped like a diagram (fractions). */
  | { type: "page"; id: number; bitmap: ImageBitmap; hints?: Box[] }
  /** The diagram at a point of a page (fractions). */
  | { type: "at"; id: number; bitmap: ImageBitmap; fx: number; fy: number }
  /** The diagram in a box the reader drew (fractions). */
  | { type: "box"; id: number; bitmap: ImageBitmap; box: Box }
  /** The diagram a picture of an EPUB is: the picture stands at `at` on a page made for it (useEpubDiagrams). */
  | { type: "picture"; id: number; bitmap: ImageBitmap; at: Box };

export type Tell =
  | { type: "found"; id: number; diagram: Diagram }
  | { type: "page"; id: number; diagrams: Diagram[] }
  | { type: "read"; id: number; diagram: Diagram | null }
  | { type: "error"; id: number; message: string };
