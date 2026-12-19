import type { Ask, Box, Recognition, Tell } from "./protocol";
import type { Diagram } from "./store";

/**
 * The page's side of the search worker: hand over a picture of a book's page, get its diagrams back. The worker
 * does one job at a time, in the order asked.
 */
export interface Search {
  /** Every diagram of a page, each told through `onFound` as soon as it is found. `hints`: the PDF's own pictures. */
  page(bitmap: ImageBitmap, onFound: (d: Diagram) => void, hints?: Box[]): Promise<Diagram[]>;
  /** The diagram at a point of a page (fractions), or null. */
  at(bitmap: ImageBitmap, fx: number, fy: number): Promise<Diagram | null>;
  /** The diagram in a box the reader drew (fractions), or null. */
  box(bitmap: ImageBitmap, box: Box): Promise<Diagram | null>;
  /** The diagram a picture is, the picture standing at `at` on the page handed over (fractions), or null. */
  picture(bitmap: ImageBitmap, at: Box): Promise<Diagram | null>;
  /** The worker stopped (it could not be loaded, or this browser cannot run it): nothing more will be answered. */
  readonly stopped: boolean;
  close(): void;
}

const absolute = (url: string) => new URL(url, location.href).href;

export function openSearch(worker: Worker, recognition: Recognition): Search {
  type Waiting = { found?: (d: Diagram) => void; done(value: never): void; fail(err: Error): void };
  const waiting = new Map<number, Waiting>();
  let next = 1, stopped = false;
  const send = (ask: Ask, transfer: Transferable[] = []) => worker.postMessage(ask, transfer);
  worker.onmessage = (e: MessageEvent<Tell>) => {
    const tell = e.data, w = waiting.get(tell.id);
    if (!w) return;
    if (tell.type === "found") { w.found?.(tell.diagram); return; }
    waiting.delete(tell.id);
    if (tell.type === "error") w.fail(new Error(tell.message));
    else w.done((tell.type === "page" ? tell.diagrams : tell.diagram) as never);
  };
  worker.onerror = () => {
    stopped = true;
    for (const w of waiting.values()) w.fail(new Error("the search worker stopped"));
    waiting.clear();
  };
  const { wasmPaths } = recognition;
  send({ type: "init", recognition: { modelUrl: absolute(recognition.modelUrl), wasmPaths: typeof wasmPaths === "string" ? absolute(wasmPaths) : { mjs: absolute(wasmPaths.mjs), wasm: absolute(wasmPaths.wasm) } } });
  const ask = <T,>(make: (id: number) => Ask, bitmap: ImageBitmap, found?: (d: Diagram) => void) => new Promise<T>((done, fail) => {
    if (stopped) { bitmap.close(); fail(new Error("the search worker stopped")); return; }
    const id = next++;
    waiting.set(id, { found, done: done as (value: never) => void, fail });
    send(make(id), [bitmap]);
  });
  return {
    page: (bitmap, onFound, hints) => ask<Diagram[]>((id) => ({ type: "page", id, bitmap, hints }), bitmap, onFound),
    at: (bitmap, fx, fy) => ask<Diagram | null>((id) => ({ type: "at", id, bitmap, fx, fy }), bitmap),
    box: (bitmap, box) => ask<Diagram | null>((id) => ({ type: "box", id, bitmap, box }), bitmap),
    picture: (bitmap, at) => ask<Diagram | null>((id) => ({ type: "picture", id, bitmap, at }), bitmap),
    get stopped() { return stopped; },
    close: () => { worker.terminate(); waiting.clear(); },
  };
}
