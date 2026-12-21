import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BookReader, readShelf, type ReaderHost } from "@kibitzo/chess-book-reader";
import "@kibitzo/chess-book-reader/reader.css";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import ortMjsUrl from "../ort/ort-wasm-simd-threaded.mjs?url";
import ortWasmUrl from "../ort/ort-wasm-simd-threaded.wasm?url";
import modelUrl from "../../../../packages/fenshot/model/chess-tiles-v2.onnx?url";
import { currentLang, loadStrings, StringsContext, type Strings } from "../i18n";
import { wireHeader } from "../header-wire";
import { isNativeApp, wireNativeApp } from "../native-app";
import { keepCopy } from "../snapshot";
import { BoardPanel } from "./BoardPanel";
import "../paper.css";
import "../site.css";
import "../app.css";
import "../pages.css";
import "./read.css";

/** fenshot.com/read: the reader (@kibitzo/chess-book-reader) with fenshot's header, words, board and counting. */
wireHeader();
wireNativeApp();
const lang = currentLang();
const fill = (s: string, vars?: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (m, v: string) => (vars && v in vars ? String(vars[v]) : m));

const root = document.getElementById("root")!;
// At rest: the library, no book open, nothing being opened, no message.
keepCopy(root, "read", lang, () => !!root.querySelector(".lib") && !document.body.classList.contains("reading") && !root.querySelector(".rd-drop-busy, .rd-drop-active, .rd-error, .lib-rename"));

// The words and the shelf before the first drawing: the library is then drawn whole at once (ReaderHost.shelf).
void Promise.all([loadStrings(lang), readShelf().catch(() => undefined)]).then(([strings, shelf]: [Strings, Awaited<ReturnType<typeof readShelf>> | undefined]) => {
  const host: ReaderHost = {
    recognition: { modelUrl, wasmPaths: { mjs: ortMjsUrl, wasm: ortWasmUrl } },
    searchWorker: () => new Worker(new URL("./search.worker.ts", import.meta.url), { type: "module" }),
    pdf: { workerSrc, assets: "/pdfjs/" },
    t: (key, vars) => fill(strings[key], vars),
    track: (event, data) => (window as unknown as { fenshotTrack?: (name: string, data?: object) => void }).fenshotTrack?.(event, data),
    BoardPanel,
    // On the shelf at the first visit, read already (scripts/sample-diagrams.mjs writes the .json beside it).
    // Capablanca's Chess Fundamentals (1921, public domain): the Preface and the first 13 examples of Chapter I, set
    // from the 1921 edition's text and diagrams. Every one of its 13 diagrams reads right (checked square by square,
    // 2026-12-10); the examples after the 13th were left out because their scans read wrong.
    sampleBook: { url: "/read/capablanca-chess-fundamentals-sample.pdf", fileName: "Chess Fundamentals, Capablanca (sample).pdf", diagramsUrl: "/read/capablanca-chess-fundamentals-sample.json" },
    shelf,
    // On a phone the board is a drawer the reader drags (founder 2026-12-15); fenshot only, Kibitzo keeps its sheet.
    boardDrawer: true,
    // In the store app the library is a screen of its own: its large title, as the Scan tab has (site.css).
    header: isNativeApp() ? <h1 className="app-title app-books-title">{strings.navBooks}</h1> : undefined,
  };
  const app = (
    <StrictMode>
      <StringsContext.Provider value={strings}>
        <div className="page lib-page-host"><BookReader host={host} /></div>
      </StringsContext.Provider>
    </StrictMode>
  );
  // Over a kept copy (snapshot.ts) the app's first drawing replaces it in one step, the same page drawn live.
  createRoot(root).render(app);
});
