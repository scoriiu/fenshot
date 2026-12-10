import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BookReader, type ReaderHost } from "@kibitzo/chess-book-reader";
import "@kibitzo/chess-book-reader/reader.css";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import ortMjsUrl from "../ort/ort-wasm-simd-threaded.mjs?url";
import ortWasmUrl from "../ort/ort-wasm-simd-threaded.wasm?url";
import modelUrl from "../../../../packages/fenshot/model/chess-tiles-v2.onnx?url";
import { DemoVideo } from "../Demo";
import { currentLang, homeOf, loadStrings, StringsContext, type Strings } from "../i18n";
import { LanguagePicker } from "../LanguagePicker";
import { BoardPanel } from "./BoardPanel";
import "../app.css";
import "./read.css";

/** fenshot.com/read: the reader (@kibitzo/chess-book-reader) with fenshot's header, words, board and counting. */
const lang = currentLang();
const fill = (s: string, vars?: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (m, v: string) => (vars && v in vars ? String(vars[v]) : m));

void loadStrings(lang).then((strings: Strings) => {
  const host: ReaderHost = {
    recognition: { modelUrl, wasmPaths: { mjs: ortMjsUrl, wasm: ortWasmUrl } },
    searchWorker: () => new Worker(new URL("./search.worker.ts", import.meta.url), { type: "module" }),
    pdf: { workerSrc, assets: "/pdfjs/" },
    t: (key, vars) => fill(strings[key], vars),
    track: (event, data) => (window as unknown as { fenshotTrack?: (name: string, data?: object) => void }).fenshotTrack?.(event, data),
    BoardPanel,
    header: (
      <header className="header">
        <h1 className="brand"><a href={homeOf(lang)}><span className="brand-accent">fen</span>shot</a></h1>
        <p className="tagline">{strings.readTagline}</p>
        <div className="header-end">
          <LanguagePicker current={lang} path="read/" />
          <a className="gh-link" href="https://github.com/scoriiu/fenshot" target="_blank" rel="noreferrer">{strings.github}</a>
        </div>
      </header>
    ),
    // On the shelf at the first visit, read already (scripts/sample-diagrams.mjs writes the .json beside it).
    // Capablanca's Chess Fundamentals (1921, public domain): the Preface and the first 13 examples of Chapter I, set
    // from the 1921 edition's text and diagrams. Every one of its 13 diagrams reads right (checked square by square,
    // 2026-12-10); the examples after the 13th were left out because their scans read wrong.
    sampleBook: { url: "/read/capablanca-chess-fundamentals-sample.pdf", fileName: "Chess Fundamentals, Capablanca (sample).pdf", diagramsUrl: "/read/capablanca-chess-fundamentals-sample.json" },
    emptyLibrary: <DemoVideo src="/read/reader-demo.mp4" poster="/read/reader-demo-poster.jpg" seenKey="fenshot-reader-demo-seen" ratio="1748 / 1080" />,
  };
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <StringsContext.Provider value={strings}>
        <div className="page lib-page-host"><BookReader host={host} /></div>
      </StringsContext.Provider>
    </StrictMode>,
  );
});
