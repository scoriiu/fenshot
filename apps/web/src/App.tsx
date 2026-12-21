import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import {
  createRecognizer,
  flipPlacement,
  inferCastling,
  resolveOrientation,
  type BoardScanResult,
} from "@scoriiu/fenshot";
import { BLACK, Board, SpareRow, WHITE, type BoardHandle, type Tool } from "./Board";
import { homeOf, useT } from "./i18n";
import { handOver } from "@kibitzo/chess-book-reader";
import { Hero } from "./Home";
import { copyText, haptic, isNativeApp, pagePath, pastedPicture } from "./native-app";
import { keepRecent, type RecentScan, type ScanSource } from "./recents";
// src/ort/ is synced from onnxruntime-web by scripts/sync-ort.mjs
// (predev/prebuild); ?url makes Vite emit the files as hashed assets.
import ortMjsUrl from "./ort/ort-wasm-simd-threaded.mjs?url";
import ortWasmUrl from "./ort/ort-wasm-simd-threaded.wasm?url";
import modelUrl from "../../../packages/fenshot/model/chess-tiles-v2.onnx?url";

const BASE = import.meta.env.BASE_URL;

// The store app's own screens, with their styles and the analysis board: loaded only in the app, never on the website.
const AppHome = lazy(() => import("./AppScanner").then((m) => ({ default: m.AppHome })));
const AppCheck = lazy(() => import("./AppScanner").then((m) => ({ default: m.AppCheck })));
const AppAnalysis = lazy(() => import("./AppScanner").then((m) => ({ default: m.AppAnalysis })));
/** The books the reader opens (fenshot.com/read/). */
const BOOK_TYPES = ["application/pdf", "application/epub+zip"];

const STORES = {
  Chrome:
    "https://chromewebstore.google.com/detail/fenshot-chess-board-to-fe/fpkdijjlnafehkdkjmkppcekocjdomkc",
  Firefox: "https://addons.mozilla.org/en-US/firefox/addon/fenshot/",
  Edge: "https://microsoftedge.microsoft.com/addons/detail/fenshot-chess-board-to-f/cjcpedpebpfcedbcfejppadobfohbaif",
} as const;

type StoreName = keyof typeof STORES;

// Monochrome brand marks (simple-icons, CC0), rendered in currentColor.
const ICON_PATHS: Record<StoreName, string> = {
  Chrome:
    "M12 0C8.21 0 4.831 1.757 2.632 4.501l3.953 6.848A5.454 5.454 0 0 1 12 6.545h10.691A12 12 0 0 0 12 0zM1.931 5.47A11.943 11.943 0 0 0 0 12c0 6.012 4.42 10.991 10.189 11.864l3.953-6.847a5.45 5.45 0 0 1-6.865-2.29zm13.342 2.166a5.446 5.446 0 0 1 1.45 7.09l.002.001h-.002l-5.344 9.257c.206.01.413.016.621.016 6.627 0 12-5.373 12-12 0-1.54-.29-3.011-.818-4.364zM12 16.364a4.364 4.364 0 1 1 0-8.728 4.364 4.364 0 0 1 0 8.728Z",
  Firefox:
    "M8.824 7.287c.008 0 .004 0 0 0zm-2.8-1.4c.006 0 .003 0 0 0zm16.754 2.161c-.505-1.215-1.53-2.528-2.333-2.943.654 1.283 1.033 2.57 1.177 3.53l.002.02c-1.314-3.278-3.544-4.6-5.366-7.477-.091-.147-.184-.292-.273-.446a3.545 3.545 0 01-.13-.24 2.118 2.118 0 01-.172-.46.03.03 0 00-.027-.03.038.038 0 00-.021 0l-.006.001a.037.037 0 00-.01.005L15.624 0c-2.585 1.515-3.657 4.168-3.932 5.856a6.197 6.197 0 00-2.305.587.297.297 0 00-.147.37c.057.162.24.24.396.17a5.622 5.622 0 012.008-.523l.067-.005a5.847 5.847 0 011.957.222l.095.03a5.816 5.816 0 01.616.228c.08.036.16.073.238.112l.107.055a5.835 5.835 0 01.368.211 5.953 5.953 0 012.034 2.104c-.62-.437-1.733-.868-2.803-.681 4.183 2.09 3.06 9.292-2.737 9.02a5.164 5.164 0 01-1.513-.292 4.42 4.42 0 01-.538-.232c-1.42-.735-2.593-2.121-2.74-3.806 0 0 .537-2 3.845-2 .357 0 1.38-.998 1.398-1.287-.005-.095-2.029-.9-2.817-1.677-.422-.416-.622-.616-.8-.767a3.47 3.47 0 00-.301-.227 5.388 5.388 0 01-.032-2.842c-1.195.544-2.124 1.403-2.8 2.163h-.006c-.46-.584-.428-2.51-.402-2.913-.006-.025-.343.176-.389.206-.406.29-.787.616-1.136.974-.397.403-.76.839-1.085 1.303a9.816 9.816 0 00-1.562 3.52c-.003.013-.11.487-.19 1.073-.013.09-.026.181-.037.272a7.8 7.8 0 00-.069.667l-.002.034-.023.387-.001.06C.386 18.795 5.593 24 12.016 24c5.752 0 10.527-4.176 11.463-9.661.02-.149.035-.298.052-.448.232-1.994-.025-4.09-.753-5.844z",
  Edge: "M21.86 17.86q.14 0 .25.12.1.13.1.25t-.11.33l-.32.46-.43.53-.44.5q-.21.25-.38.42l-.22.23q-.58.53-1.34 1.04-.76.51-1.6.91-.86.4-1.74.64t-1.67.24q-.9 0-1.69-.28-.8-.28-1.48-.78-.68-.5-1.22-1.17-.53-.66-.92-1.44-.38-.77-.58-1.6-.2-.83-.2-1.67 0-1 .32-1.96.33-.97.87-1.8.14.95.55 1.77.41.82 1.02 1.5.6.68 1.38 1.21.78.54 1.64.9.86.36 1.77.56.92.2 1.8.2 1.12 0 2.18-.24 1.06-.23 2.06-.72l.2-.1.2-.05zm-15.5-1.27q0 1.1.27 2.15.27 1.06.78 2.03.51.96 1.24 1.77.74.82 1.66 1.4-1.47-.2-2.8-.74-1.33-.55-2.48-1.37-1.15-.83-2.08-1.9-.92-1.07-1.58-2.33T.36 14.94Q0 13.54 0 12.06q0-.81.32-1.49.31-.68.83-1.23.53-.55 1.2-.96.66-.4 1.35-.66.74-.27 1.5-.39.78-.12 1.55-.12.7 0 1.42.1.72.12 1.4.35.68.23 1.32.57.63.35 1.16.83-.35 0-.7.07-.33.07-.65.23v-.02q-.63.28-1.2.74-.57.46-1.05 1.04-.48.58-.87 1.26-.38.67-.65 1.39-.27.71-.42 1.44-.15.72-.15 1.38zM11.96.06q1.7 0 3.33.39 1.63.38 3.07 1.15 1.43.77 2.62 1.93 1.18 1.16 1.98 2.7.49.94.76 1.96.28 1 .28 2.08 0 .89-.23 1.7-.24.8-.69 1.48-.45.68-1.1 1.22-.64.53-1.45.88-.54.24-1.11.36-.58.13-1.16.13-.42 0-.97-.03-.54-.03-1.1-.12-.55-.1-1.05-.28-.5-.19-.84-.5-.12-.09-.23-.24-.1-.16-.1-.33 0-.15.16-.35.16-.2.35-.5.2-.28.36-.68.16-.4.16-.95 0-1.06-.4-1.96-.4-.91-1.06-1.64-.66-.74-1.52-1.28-.86-.55-1.79-.89-.84-.3-1.72-.44-.87-.14-1.76-.14-1.55 0-3.06.45T.94 7.55q.71-1.74 1.81-3.13 1.1-1.38 2.52-2.35Q6.68 1.1 8.37.58q1.7-.52 3.58-.52Z",
};

function BrowserIcon({ name }: { name: StoreName }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden>
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

type Phase =
  | { kind: "idle" }
  | { kind: "scanning" }
  | { kind: "noboard" }
  /** The app's Paste button found no picture on the clipboard. */
  | { kind: "nopaste" }
  | {
      kind: "result";
      /** What the recognizer read, or null for a position the visitor sets up by hand. */
      scan: BoardScanResult | null;
      placement: string;
      flipped: boolean;
      turn: "w" | "b";
      /** Castling rights the user switched off (letters of "KQkq"). The rest follow from where the kings and rooks stand. */
      noCastling: string;
      imageUrl: string | null;
      /** The board as fenshot read it (placement after the orientation guess), to go back to; null when set up by hand. */
      read: { placement: string; flipped: boolean } | null;
      /** In the app: when it was read and from what, its key among the recent scans (src/recents.ts). */
      at?: number;
      source?: ScanSource;
    };

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
const EMPTY = "8/8/8/8/8/8/8/8";
/** Who may still castle, and to which side: a line per colour, with that colour's king as the board draws it. */
const CASTLING = [
  { side: "white", king: "wk", rights: ["K", "Q"] },
  { side: "black", king: "bk", rights: ["k", "q"] },
] as const;

/** One anonymous count of something a visitor did (OpenPanel through kibitzo.com, no cookie). Never the position or the image. */
function count(event: string, data?: Record<string, string | number | boolean>): void {
  (window as unknown as { fenshotTrack?: (name: string, data?: object) => void }).fenshotTrack?.(event, data);
}

export default function App({ lang }: { lang: string }) {
  const t = useT();
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [copied, setCopied] = useState(false);
  const [tool, setTool] = useState<Tool>("move");
  const boardRef = useRef<BoardHandle>(null);
  /** On a phone the picture and the board are two slides: the board first, the picture one swipe away. */
  const trackRef = useRef<HTMLDivElement>(null);
  const boardSlideRef = useRef<HTMLElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  /** Which film the panel beside the scanner shows: the book reader while it is new, then the extension. */

  const recognizer = useMemo(
    () =>
      createRecognizer({
        modelUrl,
        wasmPaths: { mjs: ortMjsUrl, wasm: ortWasmUrl },
      }),
    [],
  );

  /** The store app draws its own screens (AppScanner.tsx); the website keeps these pages. */
  const native = useMemo(isNativeApp, []);
  const [analysis, setAnalysis] = useState(false);

  const scan = useCallback(
    async (blob: Blob, source: ScanSource = "photo") => {
      setPhase({ kind: "scanning" });
      try {
        const result = await recognizer.recognize(blob);
        if (!result) {
          setPhase({ kind: "noboard" });
          return;
        }
        const oriented = resolveOrientation(result.placement);
        setTool("move");
        const at = Date.now();
        if (native) keepRecent({ placement: oriented.placement, flipped: oriented.orientation === "black", turn: "w", source, at });
        setPhase({
          at,
          source,
          kind: "result",
          scan: result,
          placement: oriented.placement,
          flipped: oriented.orientation === "black",
          turn: "w",
          noCastling: "",
          imageUrl: URL.createObjectURL(blob),
          read: { placement: oriented.placement, flipped: oriented.orientation === "black" },
        });
        count("scan", { reliable: result.reliable });
        haptic();
      } catch (err) {
        console.error(err);
        setPhase({ kind: "noboard" });
      }
    },
    [recognizer, native],
  );

  /** In the app: the position as it is now goes back on its recent scan (a side to move set, a piece fixed). */
  const remember = useCallback(() => {
    if (!native || phase.kind !== "result" || phase.at === undefined) return;
    keepRecent({ placement: phase.placement, flipped: phase.flipped, turn: phase.turn, source: phase.source ?? "photo", at: phase.at });
  }, [native, phase]);

  /** A recent scan opened again: its position, without its picture (never kept). */
  const openRecent = useCallback((r: RecentScan, analyze = false) => {
    setTool("move");
    setAnalysis(analyze);
    setPhase({ kind: "result", scan: null, placement: r.placement, flipped: r.flipped, turn: r.turn, noCastling: "", imageUrl: null, read: { placement: r.placement, flipped: r.flipped }, at: r.at, source: r.source });
  }, []);

  const reset = useCallback(() => {
    remember();
    setAnalysis(false);
    if (phase.kind === "result" && phase.imageUrl) URL.revokeObjectURL(phase.imageUrl);
    if (location.hash === "#setup") history.replaceState(null, "", location.pathname + location.search);
    setPhase({ kind: "idle" });
  }, [phase, remember]);

  /** No picture: the editor alone, on the starting position. (fenshot.com/#setup opens it directly.) */
  const setUp = useCallback(() => {
    setTool("move");
    setPhase({ kind: "result", scan: null, placement: START, flipped: false, turn: "w", noCastling: "", imageUrl: null, read: null });
    count("setup");
  }, []);
  useEffect(() => {
    const open = () => {
      if (location.hash === "#setup") setUp();
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [setUp]);

  /** What the page was given, however it came (dropped, chosen, pasted): a book (a PDF or an EPUB) goes to the
   *  reader, which opens it on arrival; a picture is read here (founder 2026-12-11: "it should automatically
   *  recognize"). */
  const take = useCallback(
    (files: File[], source: ScanSource = "photo") => {
      const book = files.find((f) => BOOK_TYPES.includes(f.type) || /\.(pdf|epub)$/i.test(f.name));
      if (book) return void handOver(book).then(() => location.assign(pagePath(`${homeOf(lang)}read/#incoming`)));
      const picture = files.find((f) => f.type.startsWith("image/"));
      if (picture) void scan(picture, source);
    },
    [scan, lang],
  );

  /** The app's Paste button: a phone has no Ctrl+V. */
  const pasteNow = useCallback(async () => {
    const picture = await pastedPicture();
    if (picture) take([picture], "paste");
    else setPhase({ kind: "nopaste" });
  }, [take]);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.items ?? [])
        .filter((i) => i.kind === "file" && (i.type.startsWith("image/") || BOOK_TYPES.includes(i.type)))
        .map((i) => i.getAsFile())
        .filter((f): f is File => !!f);
      if (files.length) {
        e.preventDefault();
        take(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [take]);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      take(Array.from(e.dataTransfer.files));
    },
    [take],
  );

  const result = phase.kind === "result" ? phase : null;
  /** The rights the position allows (king and rook at home), less those the user switched off. */
  const possible = result ? inferCastling(result.placement).replace("-", "") : "";
  const castling = [...possible].filter((c) => !result?.noCastling.includes(c)).join("") || "-";
  const fen = result ? `${result.placement} ${result.turn} ${castling} - 0 1` : null;
  const legality = useMemo(() => {
    if (!fen) return null;
    try {
      new Chess(fen);
      return null;
    } catch {
      return t("notLegal");
    }
  }, [fen, t]);

  /** Which side the image shows at the bottom. The recognizer reads the
   *  squares and guesses this from the pawns, which fails in endgames; the
   *  user can say. The board keeps looking like the image, the position
   *  turns around. */
  const setBottomSide = (black: boolean) => {
    if (!result || result.flipped === black) return;
    setPhase({ ...result, placement: flipPlacement(result.placement), flipped: black });
  };

  /** The user changed the board: with the hand, the eraser, a piece, or one of the buttons. */
  const edited = useRef(false);
  const edit = (placement: string) => {
    if (!result || placement === result.placement) return;
    if (!edited.current) count("edit");
    edited.current = true;
    setPhase({ ...result, placement });
  };
  useEffect(() => {
    if (!result) edited.current = false;
  }, [result]);
  const toggleCastling = (right: string) => {
    if (!result) return;
    setPhase({ ...result, noCastling: result.noCastling.includes(right) ? result.noCastling.replace(right, "") : result.noCastling + right });
  };
  /** Back to the board as fenshot read it: pieces, the side at the bottom, White to move, every castling right the board allows. */
  const changedSinceRead = !!result?.read && (result.placement !== result.read.placement || result.flipped !== result.read.flipped || result.turn !== "w" || result.noCastling !== "");
  const backToRead = () => {
    if (!result?.read) return;
    count("back-to-read");
    setPhase({ ...result, placement: result.read.placement, flipped: result.read.flipped, turn: "w", noCastling: "" });
  };
  const spareLabels = (side: "white" | "black") => ({ move: t("moveTool"), erase: t("eraseTool"), side: t(side) });
  const carry = (piece: Parameters<BoardHandle["carry"]>[0], e: PointerEvent) => boardRef.current?.carry(piece, e);

  const copyFen = async () => {
    if (!fen) return;
    count("copy-fen");
    await copyText(fen);
    haptic();
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const lichessFen = fen?.replaceAll(" ", "_");

  const imageUrl = result?.imageUrl;
  useLayoutEffect(() => {
    const track = trackRef.current, slide = boardSlideRef.current;
    if (!track || !slide || !imageUrl) return;
    track.scrollLeft = slide.offsetLeft - track.offsetLeft;
    // The board's slide sets the height of both: the picture is fitted into it, whatever its shape (an iPhone
    // screenshot made the slides as tall as itself, the board floating in the middle, founder 2026-12-11).
    const fit = () => track.style.setProperty("--slide-h", `${slide.offsetHeight}px`);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(slide);
    return () => watch.disconnect();
  }, [imageUrl]);
  // The board just read is brought into view, whole, however far the page was scrolled before (founder 2026-12-12).
  const landed = result ? (result.imageUrl ?? "set-up") : null;
  useEffect(() => {
    const card = boardSlideRef.current;
    if (!landed || !card) return;
    let check = 0;
    // A frame later, on the settled page: Safari drops a smooth scroll begun while the page is still changing size.
    const frame = requestAnimationFrame(() => {
      const board = card.querySelector(".ls-board") ?? card;
      const top = card.getBoundingClientRect().top + scrollY;
      // Judged by the board itself: the card's palette rows and caption may run below the screen.
      const fits = board.getBoundingClientRect().bottom + scrollY + 12 <= innerHeight;
      const target = fits ? 0 : Math.max(0, Math.round(top - 8));
      const far = Math.abs(scrollY - target) > innerHeight;
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      scrollTo({ top: target, behavior: calm || far ? "auto" : "smooth" });
      check = window.setTimeout(() => {
        if (Math.abs(scrollY - target) > 2) scrollTo({ top: target, behavior: "auto" });
      }, 800);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(check);
    };
  }, [landed]);

  const slideTo = (to: "picture" | "board") => {
    const track = trackRef.current, slide = boardSlideRef.current;
    if (!track || !slide) return;
    if (to === "picture") count("see-picture");
    track.scrollTo({ left: to === "picture" ? 0 : slide.offsetLeft - track.offsetLeft, behavior: "smooth" });
  };

  /** The board's options, shared by the website's panel and the app's sheet (AppScanner.tsx). */
  const bottomSideGroup = result && (
    <div className="control-group">
      <span className="control-label">{t("bottomSide")}</span>
      <div className="toggle">
        <button className={result.flipped ? "" : "on"} onClick={() => setBottomSide(false)}>
          {t("white")}
        </button>
        <button className={result.flipped ? "on" : ""} onClick={() => setBottomSide(true)}>
          {t("black")}
        </button>
      </div>
    </div>
  );
  const castlingGroup = result && (
    <div className="control-group castling-group">
      <span className="control-label">{t("castling")}</span>
      <div className="castling" dir="ltr" data-testid="castling">
        {CASTLING.map(({ side, king, rights }) => (
          <div key={side} className="castling-side">
            <span className="castling-king" title={t(side)}>
              <span className={`spare-piece ls-${king}`} />
            </span>
            {rights.map((right) => {
              const where = right.toLowerCase() === "k" ? t("kingside") : t("queenside");
              const on = castling.includes(right);
              return (
                <button key={right} className={`castling-right ${on ? "on" : ""}`} disabled={!possible.includes(right)} aria-pressed={on} aria-label={`${t(side)}: ${where}`} onClick={() => toggleCastling(right)}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                  <span className="cr-long">{where}</span>
                  <span className="cr-short" aria-hidden>{right.toLowerCase() === "k" ? "O-O" : "O-O-O"}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
  const presetsGroup = result && (
    <>
    {/* The board as read and the starting position exclude each other: one switch, lit on the one the
        board is on (neither, once edited). */}
    <div className="control-group presets">
      {result.read ? (
        <div className="toggle preset-toggle" role="group">
          <button className={changedSinceRead ? "" : "on"} aria-pressed={!changedSinceRead} onClick={backToRead} data-testid="back-to-read">
            {t("scannedPosition")}
          </button>
          <button className={changedSinceRead && result.placement === START ? "on" : ""} aria-pressed={changedSinceRead && result.placement === START} onClick={() => edit(START)}>
            {t("startPosition")}
          </button>
        </div>
      ) : (
        <button className="btn btn-quiet" onClick={() => edit(START)}>
          {t("startPosition")}
        </button>
      )}
      <button className="btn btn-quiet" onClick={() => edit(EMPTY)}>
        {t("clearBoard")}
      </button>
    </div>
    </>
  );

  const kibitzoUrl = `https://kibitzo.com/coach/position?fen=${encodeURIComponent(fen ?? "")}${result?.flipped ? "&pov=black" : ""}&utm_source=fenshot&utm_medium=app&utm_campaign=analyze`;
  if (native) {
    if (result && fen && analysis) {
      return <Suspense fallback={null}><AppAnalysis placement={result.placement} turn={result.turn} flipped={result.flipped} onBack={() => setAnalysis(false)} /></Suspense>;
    }
    if (result && fen) {
      return (
        <Suspense fallback={null}><AppCheck
          result={result}
          fen={fen}
          warning={legality ?? (result.scan && !result.scan.reliable ? t("lowConfidence", { pct: Math.round(result.scan.minConfidence * 100) }) : null)}
          tool={tool}
          boardRef={boardRef}
          onTool={setTool}
          onCarry={carry}
          onEdit={edit}
          onTurn={(turn) => setPhase({ ...result, turn })}
          onBack={reset}
          onAnalyze={() => { remember(); count("analyze-app"); setAnalysis(true); }}
          options={<>{bottomSideGroup}{castlingGroup}{presetsGroup}</>}
          lichessUrl={`https://lichess.org/analysis/standard/${lichessFen}`}
          kibitzoUrl={kibitzoUrl}
        /></Suspense>
      );
    }
    return (
      <Suspense fallback={null}><AppHome
        lang={lang}
        scanning={phase.kind === "scanning"}
        noBoard={phase.kind === "noboard"}
        noPaste={phase.kind === "nopaste"}
        onFile={(f, source) => take([f], source)}
        onPaste={pasteNow}
        onRecent={openRecent}
        onSetUp={setUp}
        onExample={() => void fetch("/art/capablanca-example-11.jpg").then((r) => r.blob()).then((b) => { count("try-example"); take([new File([b], "example.jpg", { type: b.type || "image/jpeg" })], "photo"); })}
        onWarm={() => recognizer.warmUp()}
      /></Suspense>
    );
  }

  return (
    <div className="page">

      {!result && (
        <Hero
          lang={lang}
          stores={STORES}
          icon={(name) => <BrowserIcon name={name} />}
          dragging={dragging}
          scanning={phase.kind === "scanning"}
          noBoard={phase.kind === "noboard"}
          noPaste={phase.kind === "nopaste"}
          fileInputRef={fileInputRef}
          onDragging={setDragging}
          onDrop={onDrop}
          onWarm={() => recognizer.warmUp()}
          onFile={(f) => take([f])}
          onPaste={pasteNow}
          onSetUp={setUp}
        />
      )}

      {result && fen && (
        <main className="result">
          <div ref={trackRef} className={`media-row ${result.imageUrl ? "" : "media-solo"}`}>
            {result.imageUrl && (
              <>
                {/* The picture as on the home page: taped on a sheet of paper, the board in it circled in red pencil,
                    and a pencil arrow to the board it became. */}
                <figure className="shot-card shot-paper">
                  <i className="tape" aria-hidden />
                  <div className="shot-frame">
                    <img src={result.imageUrl} alt={t("yourScreenshot")} />
                    <svg className="shot-ring" viewBox="0 0 306 296" preserveAspectRatio="none" aria-hidden><path className="ink red" d="M40 22 C 120 2, 250 6, 286 60 C 312 120, 300 230, 250 268 C 180 300, 60 292, 24 240 C -6 180, 2 70, 44 20 C 60 8, 96 6, 120 10" /></svg>
                  </div>
                  <figcaption className="hand">{t("yourScreenshot")}</figcaption>
                  <button type="button" className="slide-chip to-board" onClick={() => slideTo("board")} aria-label={t("yourPosition")}>
                    <span className="slide-chip-board" aria-hidden />
                    <svg viewBox="0 0 24 24" aria-hidden><path d="M9 6l6 6-6 6" /></svg>
                  </button>
                </figure>
                <div className="transform-arrow" aria-hidden>
                  <svg viewBox="0 0 64 40"><path className="ink pencil" d="M4 26 C 18 8, 40 6, 56 18" /><path className="ink pencil" d="M45 11 L 57 19 L 44 25" /></svg>
                </div>
              </>
            )}
            <figure ref={boardSlideRef} className="shot-card board-card">
              {/* The side at the top of the board has its pieces above it, the other below, as on Lichess. */}
              <SpareRow pieces={result.flipped ? WHITE : BLACK} tool={tool} labels={spareLabels(result.flipped ? "white" : "black")} onPick={setTool} onCarry={carry} />
              <div className="shot-frame board-frame">
                <div className="result-board">
                  <Board ref={boardRef} placement={result.placement} flipped={result.flipped} tool={tool} onEdit={edit} />
                </div>
              </div>
              <SpareRow pieces={result.flipped ? BLACK : WHITE} tool={tool} labels={spareLabels(result.flipped ? "black" : "white")} onPick={setTool} onCarry={carry} />
              <figcaption>
                {result.imageUrl && (
                  <button type="button" className="slide-chip to-picture" onClick={() => slideTo("picture")} aria-label={t("yourScreenshot")}>
                    <svg viewBox="0 0 24 24" aria-hidden><path d="M15 6l-6 6 6 6" /></svg>
                    <img src={result.imageUrl} alt="" />
                  </button>
                )}
                <span>{result.scan ? t("whatFenshotRead", { pct: Math.round(result.scan.meanConfidence * 100) }) : t("yourPosition")}</span>
              </figcaption>
            </figure>
          </div>
          <div className="result-panel">
            {result.scan && !result.scan.reliable && (
              <div className="warning">
                {t("lowConfidence", { pct: Math.round(result.scan.minConfidence * 100) })}
              </div>
            )}
            {legality && <div className="warning">{legality}</div>}

            <label className="fen-label">{t("fen")}</label>
            <div className="fen-row">
              <code className="fen">{fen}</code>
              <button className="btn btn-quiet" onClick={copyFen}>
                {copied ? t("copied") : t("copy")}
              </button>
            </div>

            <div className="panel-bottom">
              <div className="controls">
                <div className="control-group">
                  <span className="control-label">{t("sideToMove")}</span>
                  <div className="toggle">
                    <button
                      className={result.turn === "w" ? "on" : ""}
                      onClick={() => setPhase({ ...result, turn: "w" })}
                    >
                      {t("white")}
                    </button>
                    <button
                      className={result.turn === "b" ? "on" : ""}
                      onClick={() => setPhase({ ...result, turn: "b" })}
                    >
                      {t("black")}
                    </button>
                  </div>
                </div>
                {bottomSideGroup}
                {castlingGroup}
                {presetsGroup}
              </div>

              <div className="actions">
                <button className="btn btn-rescan" onClick={reset}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M3 12a9 9 0 1 0 3-6.7" />
                    <path d="M3 4v4h4" />
                  </svg>
                  {t("scanAnother")}
                </button>
                <a className="btn" href={`https://lichess.org/analysis/standard/${lichessFen}`} target="_blank" rel="noreferrer" data-track="analyze-lichess">
                  {t("analyzeLichess")}
                </a>
                <a
                  className="btn btn-primary"
                  data-track="analyze-kibitzo"
                  href={`https://kibitzo.com/coach/position?fen=${encodeURIComponent(fen ?? "")}${result?.flipped ? "&pov=black" : ""}&utm_source=fenshot&utm_medium=web&utm_campaign=analyze`}
                  target="_blank"
                  rel="noopener"
                >
                  {t("analyzeKibitzo")}
                </a>
              </div>
            </div>
          </div>
        </main>
      )}

    </div>
  );
}
