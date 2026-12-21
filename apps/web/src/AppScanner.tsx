import { useEffect, useRef, useState, type ReactNode } from "react";
import type { BoardScanResult } from "@scoriiu/fenshot";
import { BLACK, Board, SpareRow, WHITE, type BoardHandle, type Tool } from "./Board";
import { StaticBoard } from "./StaticBoard";
import { homeOf, useT } from "./i18n";
import { readShelf, type Book } from "@kibitzo/chess-book-reader";
import { canPastePicture, copyText, haptic, pagePath, shareText } from "./native-app";
import { readRecents, type RecentScan, type ScanSource } from "./recents";
import { BoardPanel } from "./read/BoardPanel";
import "@kibitzo/chess-book-reader/reader.css";
import "./read/read.css";
import "./app-native.css";

/**
 * The store app's scanner (founder 2026-12-21, docs/design/app-redesign-proposal.html in the app's repository): an
 * instrument, not the website's first screen. Scan: the recent positions, and the three ways in under the thumb.
 * Check the position: the board from edge to edge, the read checked, the side to move. Analysis: the engine on the
 * board, from edge to edge. The website keeps its own pages (App.tsx); this is drawn only in the app.
 */

export interface AppResult {
  scan: BoardScanResult | null;
  placement: string;
  flipped: boolean;
  turn: "w" | "b";
  imageUrl: string | null;
  read: { placement: string; flipped: boolean } | null;
}

/** A square the recognizer was unsure of, as the board shows it: the board looks like the picture, so the tile's
 *  place in the picture is its place on the screen (row 0 at the top). */
function unsureSquares(scan: BoardScanResult | null, placementAsRead: boolean): { row: number; col: number }[] {
  if (!scan || !placementAsRead) return [];
  const out: { row: number; col: number }[] = [];
  scan.confidences.forEach((c, i) => { if (c < 0.7) out.push({ row: 7 - Math.floor(i / 8), col: i % 8 }); });
  return out;
}

const CAMERA = <svg viewBox="0 0 24 24" aria-hidden><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.6" /></svg>;
const PHOTOS = <svg viewBox="0 0 24 24" aria-hidden><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M4 16l5-5 4 4 3-3 4 4" /><circle cx="15.5" cy="8.5" r="1.4" /></svg>;
const PASTE = <svg viewBox="0 0 24 24" aria-hidden><rect x="6" y="5" width="12" height="16" rx="2" /><path d="M9.5 3.5h5v3h-5z" /></svg>;
const CHEVRON = <svg viewBox="0 0 24 24" aria-hidden className="app-chev"><path d="M9 6l6 6-6 6" /></svg>;
const BACK = <svg viewBox="0 0 24 24" aria-hidden><path d="M15 5l-7 7 7 7" /></svg>;
const HAND = <svg viewBox="0 0 24 24" aria-hidden><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M4 12h16M12 4v16" /></svg>;
const SPARK = <svg viewBox="0 0 24 24" aria-hidden><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" /></svg>;
const RING = "M40 22 C 120 2, 250 6, 286 60 C 312 120, 300 230, 250 268 C 180 300, 60 292, 24 240 C -6 180, 2 70, 44 20 C 60 8, 96 6, 120 10";

function ago(at: number, lang: string): string {
  const s = (Date.now() - at) / 1000;
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto", style: "short" });
  if (s < 60) return rtf.format(0, "second");
  if (s < 3600) return rtf.format(-Math.round(s / 60), "minute");
  if (s < 86400) return rtf.format(-Math.round(s / 3600), "hour");
  if (s < 7 * 86400) return rtf.format(-Math.round(s / 86400), "day");
  return new Date(at).toLocaleDateString(lang, { day: "numeric", month: "short" });
}

/** A book begun in Books, to go back to from the Scan tab: the one opened last, past its first page. */
function useContinueBook(): Book | null {
  const [book, setBook] = useState<Book | null>(null);
  useEffect(() => {
    void readShelf().then(({ books }) => {
      const begun = books.filter((b) => b.page > 1).sort((a, b) => b.opened - a.opened)[0];
      setBook(begun ?? null);
    }).catch(() => {});
  }, []);
  return book;
}

const EXAMPLE_PICTURE = "/art/capablanca-example-11.jpg";
const EXAMPLE = "5rk1/1b3p1p/ppq3p1/2p5/8/1P1P1R1Q/PBP3PP/7K";

/**
 * The Scan tab (founder 2026-12-21: "too simple and empty"). First use: what a scan does, shown (a picture becoming a
 * board, with an example to try), the ways in, each said once, and where it is read. Later: the last scan large, a book
 * to go back to, the recent ones, and the same ways in, under the thumb in the dock.
 */
export function AppHome(p: {
  lang: string;
  scanning: boolean;
  noBoard: boolean;
  noPaste: boolean;
  onFile(file: File, source: ScanSource): void;
  onPaste(): void;
  onRecent(r: RecentScan, analyze?: boolean): void;
  onSetUp(): void;
  onExample(): void;
  onWarm(): void;
}) {
  const t = useT();
  const camera = useRef<HTMLInputElement>(null), photos = useRef<HTMLInputElement>(null);
  const [recents, setRecents] = useState(readRecents);
  const book = useContinueBook();
  useEffect(() => {
    p.onWarm();
    const update = () => setRecents(readRecents());
    window.addEventListener("fenshot-recents", update);
    return () => window.removeEventListener("fenshot-recents", update);
  }, []);
  const sourceName: Record<ScanSource, string> = { camera: t("scanSourceCamera"), photo: t("scanSourcePhoto"), paste: t("scanSourcePaste"), hand: t("scanSourceHand") };
  const chosen = (source: ScanSource) => (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; if (f) p.onFile(f, source); e.target.value = ""; };
  const [last, ...older] = recents;
  const bookHref = book ? pagePath(`${homeOf(p.lang)}read/#${encodeURIComponent(book.id)}`) : "";
  const ways = (
    <>
      <h2 className="app-section">{t("waysTitle")}</h2>
      <div className="app-list app-ways">
        <button type="button" onClick={() => camera.current?.click()} disabled={p.scanning}><i className="app-way-icon">{CAMERA}</i><span><b>{t("scanSourceCamera")}</b><small>{t("wayCamera")}</small></span>{CHEVRON}</button>
        <button type="button" onClick={() => photos.current?.click()} disabled={p.scanning}><i className="app-way-icon">{PHOTOS}</i><span><b>{t("scanPhotos")}</b><small>{t("wayPhotos")}</small></span>{CHEVRON}</button>
        {canPastePicture() && <button type="button" onClick={p.onPaste} disabled={p.scanning}><i className="app-way-icon">{PASTE}</i><span><b>{t("scanPaste")}</b><small>{t("wayPaste")}</small></span>{CHEVRON}</button>}
        <button type="button" onClick={p.onSetUp}><i className="app-way-icon">{HAND}</i><span><b>{t("setUpShort")}</b><small>{t("wayHand")}</small></span>{CHEVRON}</button>
      </div>
    </>
  );
  return (
    <main className="app-screen app-home" data-testid="app-home">
      <h1 className="app-title">{t("navScan")}</h1>
      {p.scanning && <div className="app-status" role="status"><span className="spinner" />{t("scanning")}</div>}
      {p.noBoard && <div className="app-notice" role="alert">{t("noBoard")}</div>}
      {p.noPaste && <div className="app-notice" role="alert">{t("pasteNothing")}</div>}

      {last ? (
        <>
          <h2 className="app-section">{t("lastScan")}</h2>
          <div className="app-last">
            <button type="button" className="app-last-board" onClick={() => p.onRecent(last)} aria-label={t("readOpen")}>
              <StaticBoard className="app-recent-board" placement={last.placement} />
            </button>
            <div className="app-last-side">
              <p className="app-last-turn">{t("readToMove", { side: t(last.turn === "b" ? "black" : "white") })}</p>
              <p className="app-last-meta">{sourceName[last.source] ?? ""} · {ago(last.at, p.lang)}</p>
              <button type="button" className="app-small-primary" onClick={() => p.onRecent(last, true)}>{t("analyze")}</button>
              <button type="button" className="app-small-secondary" onClick={() => p.onRecent(last)}>{t("readOpen")}</button>
            </div>
          </div>
          {book && (
            <a className="app-book" href={bookHref}>
              {book.cover ? <img src={book.cover} alt="" /> : <span className="app-book-cover" aria-hidden />}
              <span><small>{t("continueReading")}</small><b>{book.name}</b><small>{t("readPageOf", { page: book.page, pages: book.pages })}</small></span>
              {CHEVRON}
            </a>
          )}
          {older.length > 0 && (
            <>
              <h2 className="app-section">{t("scanRecent")}</h2>
              <div className="app-recents">
                {older.map((r) => (
                  <button type="button" key={r.at} className="app-recent" onClick={() => p.onRecent(r)}>
                    <StaticBoard className="app-recent-board" placement={r.placement} />
                    <span className="app-recent-meta"><span>{sourceName[r.source] ?? ""}</span><small>{ago(r.at, p.lang)}</small></span>
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="app-chips">
            <button type="button" onClick={p.onSetUp}>{HAND}{t("setUpShort")}</button>
            <button type="button" onClick={p.onExample} disabled={p.scanning}>{SPARK}{t("tryExample")}</button>
          </div>
        </>
      ) : (
        <>
          <div className="app-intro">
            <div className="app-intro-art" aria-hidden>
              <figure className="app-intro-picture"><img src={EXAMPLE_PICTURE} alt="" /><svg viewBox="0 0 306 296" preserveAspectRatio="none"><path d={RING} /></svg></figure>
              <svg className="app-intro-arrow" viewBox="0 0 40 24"><path d="M3 14 C 12 4, 26 4, 35 11" /><path d="M28 6 L 36 11 L 29 16" /></svg>
              <StaticBoard className="app-recent-board app-intro-board" placement={EXAMPLE} />
            </div>
            <p>{t("homeExampleTitle")}</p>
            <button type="button" className="app-small-primary" onClick={p.onExample} disabled={p.scanning}>{t("tryExample")}</button>
          </div>
          {book && (
            <a className="app-book" href={bookHref}>
              {book.cover ? <img src={book.cover} alt="" /> : <span className="app-book-cover" aria-hidden />}
              <span><small>{t("continueReading")}</small><b>{book.name}</b><small>{t("readPageOf", { page: book.page, pages: book.pages })}</small></span>
              {CHEVRON}
            </a>
          )}
          {ways}
        </>
      )}
      <p className="app-hint">{t("privacyLine")}</p>

      <div className="app-dock">
        <button type="button" className="app-dock-side" onClick={() => photos.current?.click()} disabled={p.scanning}>{PHOTOS}<span>{t("scanPhotos")}</span></button>
        <button type="button" className="app-dock-main" onClick={() => camera.current?.click()} disabled={p.scanning} data-testid="app-scan">{CAMERA}<span>{t("navScan")}</span></button>
        {canPastePicture()
          ? <button type="button" className="app-dock-side" onClick={p.onPaste} disabled={p.scanning}>{PASTE}<span>{t("scanPaste")}</span></button>
          : <span className="app-dock-side app-dock-spacer" aria-hidden />}
      </div>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={chosen("camera")} />
      <input ref={photos} type="file" accept="image/*" hidden onChange={chosen("photo")} />
    </main>
  );
}

/** A sheet from the bottom, as the settings are: a title, what it holds, a backdrop that closes it. */
function Sheet({ title, open, onClose, children }: { title: string; open: boolean; onClose(): void; children: ReactNode }) {
  const t = useT();
  const [shown, setShown] = useState(open);
  useEffect(() => {
    if (open) { setShown(true); return; }
    const id = setTimeout(() => setShown(false), 280);
    return () => clearTimeout(id);
  }, [open]);
  if (!shown && !open) return null;
  return (
    <div className={`app-sheet ${open ? "open" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
      <div className="app-sheet-backdrop" onClick={onClose} />
      <section className="app-sheet-body">
        <div className="app-sheet-head"><h2>{title}</h2><button type="button" className="app-sheet-close" onClick={onClose} aria-label={t("readClose")}><svg viewBox="0 0 24 24" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg></button></div>
        {children}
      </section>
    </div>
  );
}

/** Check the position: the board as large as the screen is wide, with its palettes; what is left in reach under it. */
export function AppCheck(p: {
  result: AppResult;
  fen: string;
  warning: string | null;
  tool: Tool;
  boardRef: React.RefObject<BoardHandle | null>;
  onTool(tool: Tool): void;
  onCarry(piece: Parameters<BoardHandle["carry"]>[0], e: PointerEvent): void;
  onEdit(placement: string): void;
  onTurn(turn: "w" | "b"): void;
  onBack(): void;
  onAnalyze(): void;
  options: ReactNode;
  lichessUrl: string;
  kibitzoUrl: string;
}) {
  const t = useT();
  const { result } = p;
  const [sheet, setSheet] = useState<"options" | "open" | "picture" | null>(null);
  const [copied, setCopied] = useState(false);
  // The ring is drawn once, as the board lands from a picture: fenshot's one flourish in the app.
  const [ring] = useState(!!result.imageUrl);
  const asRead = !!result.read && result.placement === result.read.placement && result.flipped === result.read.flipped;
  const unsure = unsureSquares(result.scan, asRead);
  const labels = (side: "white" | "black") => ({ move: t("moveTool"), erase: t("eraseTool"), side: t(side) });
  const copy = async () => { await copyText(p.fen); haptic(); setCopied(true); setTimeout(() => setCopied(false), 1400); };
  return (
    <main className="app-screen app-position" data-testid="app-check">
      <nav className="app-nav">
        <button type="button" className="app-nav-back" onClick={p.onBack}>{BACK}<span>{t("navScan")}</span></button>
        <h1>{t("checkTitle")}</h1>
        {result.imageUrl ? <button type="button" className="app-nav-picture" onClick={() => setSheet("picture")} aria-label={t("yourScreenshot")}><img src={result.imageUrl} alt="" /></button> : <span className="app-nav-picture" aria-hidden />}
      </nav>
      <div className="app-board-block">
        <SpareRow pieces={result.flipped ? WHITE : BLACK} tool={p.tool} labels={labels(result.flipped ? "white" : "black")} onPick={p.onTool} onCarry={p.onCarry} />
        <div className="app-board">
          <Board ref={p.boardRef} placement={result.placement} flipped={result.flipped} tool={p.tool} onEdit={p.onEdit} />
          {unsure.length > 0 && (
            <div className="app-unsure" aria-hidden>
              {unsure.map(({ row, col }) => <i key={`${row}-${col}`} style={{ top: `${row * 12.5}%`, left: `${col * 12.5}%` }} />)}
            </div>
          )}
          {ring && <svg className="app-ring" viewBox="0 0 306 296" preserveAspectRatio="none" aria-hidden><path d={RING} /></svg>}
        </div>
        <SpareRow pieces={result.flipped ? BLACK : WHITE} tool={p.tool} labels={labels(result.flipped ? "black" : "white")} onPick={p.onTool} onCarry={p.onCarry} />
      </div>
      <div className="app-under">
        {(p.warning || unsure.length > 0) && <div className="app-notice">{p.warning ?? t("checkUnsure")}</div>}
        <div className="app-seg" role="group" aria-label={t("sideToMove")}>
          <button type="button" aria-pressed={result.turn === "w"} onClick={() => p.onTurn("w")}>{t("readToMove", { side: t("white") })}</button>
          <button type="button" aria-pressed={result.turn === "b"} onClick={() => p.onTurn("b")}>{t("readToMove", { side: t("black") })}</button>
        </div>
        <div className="app-list">
          <button type="button" onClick={() => setSheet("options")}><span>{t("positionOptions")}</span>{CHEVRON}</button>
          <button type="button" onClick={copy} className="app-fen-row"><code dir="ltr">{p.fen}</code><small>{copied ? t("copied") : t("copy")}</small></button>
        </div>
      </div>
      <div className="app-actions">
        <button type="button" className="app-primary" onClick={p.onAnalyze} data-testid="app-analyze">{t("analyze")}</button>
        <button type="button" className="app-secondary" onClick={() => setSheet("open")}>{t("openIn")}</button>
      </div>

      <Sheet title={t("positionOptions")} open={sheet === "options"} onClose={() => setSheet(null)}>
        <div className="app-options">{p.options}</div>
      </Sheet>
      <Sheet title={t("openIn")} open={sheet === "open"} onClose={() => setSheet(null)}>
        <div className="app-list">
          <a href={p.lichessUrl} target="_blank" rel="noreferrer" data-track="analyze-lichess"><span>Lichess</span>{CHEVRON}</a>
          <a href={p.kibitzoUrl} target="_blank" rel="noopener" data-track="analyze-kibitzo"><span>Kibitzo</span>{CHEVRON}</a>
          <button type="button" onClick={copy}><span>{t("copyFen")}</span><small>{copied ? t("copied") : ""}</small></button>
          <button type="button" onClick={() => { void shareText(p.fen); setSheet(null); }}><span>{t("share")}</span>{CHEVRON}</button>
        </div>
      </Sheet>
      {sheet === "picture" && result.imageUrl && (
        <div className="app-picture" role="dialog" aria-label={t("yourScreenshot")} onClick={() => setSheet(null)}>
          <img src={result.imageUrl} alt={t("yourScreenshot")} />
        </div>
      )}
    </main>
  );
}

/** Analysis: the reader's board with the engine on, from edge to edge, and the way back. */
export function AppAnalysis(p: { placement: string; turn: "w" | "b"; flipped: boolean; onBack(): void }) {
  const t = useT();
  const [picked] = useState(() => ({ page: 0, diagram: { x0: 0, y0: 0, x1: 1, y1: 1, placement: p.placement, flipped: p.flipped, min: 1, mean: 1, turn: p.turn } }));
  return (
    <main className="app-screen app-analysis" data-testid="app-analysis">
      <nav className="app-nav">
        <button type="button" className="app-nav-back" onClick={p.onBack}>{BACK}<span>{t("checkTitle")}</span></button>
        <h1>{t("analysisTitle")}</h1>
        <span className="app-nav-picture" aria-hidden />
      </nav>
      <div className="rd-side app-analysis-board"><BoardPanel picked={picked} onClose={p.onBack} engineOn /></div>
    </main>
  );
}
