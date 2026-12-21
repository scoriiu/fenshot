import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Square } from "chess.js";
import { flipPlacement, placementToFen } from "@scoriiu/fenshot";
import type { Board as LsBoard } from "@kibitzo/lightsquare";
import { Lightsquare } from "@kibitzo/lightsquare/react";
import { promotion, type Promotion } from "@kibitzo/lightsquare/promotion";
import { shapes, type Shapes } from "@kibitzo/lightsquare/shapes";
import "@kibitzo/lightsquare/lightsquare.css";
import "@kibitzo/lightsquare/pieces/kibitzo.css";
import { BLACK, Board, SpareRow, WHITE, type BoardHandle, type Tool } from "../Board";
import { useT } from "../i18n";
import { scoreText, watch, type Thought } from "./engine";
import { EvalBar, type Over } from "./EvalBar";
import { MateMarks } from "./MateMarks";
import { MoveBand } from "./MoveBand";
import { playMoveSound, warmSounds } from "./sounds";
import type { BoardPanelProps } from "@kibitzo/chess-book-reader";

/**
 * A diagram of the book as a board to play on: legal moves only, stepped through back and forth, the board
 * turned, the side to move, and Stockfish when the reader asks for it (off until then: in a book of exercises the
 * engine's arrow is the answer). A read that is not sure, or simply wrong, is fixed in the editor of fenshot's
 * result screen (the same board with its palette). From here the position goes on to Kibitzo: its analysis, or a game against Boris.
 */

const ENGINE_KEY = "fenshot-read-engine";

function count(event: string, data?: Record<string, string | number | boolean>): void {
  (window as unknown as { fenshotTrack?: (name: string, data?: object) => void }).fenshotTrack?.(event, data);
}

/** The game from a position and the moves played on it, or null when the position is not a legal one. */
function gameOf(placement: string, turn: "w" | "b", moves: string[]): Chess | null {
  try {
    const game = new Chess(placementToFen(placement, turn));
    for (const san of moves) game.move(san);
    return game;
  } catch {
    return null;
  }
}

function targetsOf(game: Chess): Map<Square, Square[]> {
  const targets = new Map<Square, Square[]>();
  for (const m of game.moves({ verbose: true })) targets.set(m.from, [...(targets.get(m.from) ?? []), m.to]);
  return targets;
}

function kingOf(game: Chess): Square | null {
  for (const row of game.board()) for (const s of row) if (s && s.type === "k" && s.color === game.turn()) return s.square;
  return null;
}

/** The engine's line in the book's notation, as far as it can be played. */
function lineText(fen: string, line: string[]): string {
  const game = new Chess(fen), out: string[] = [];
  try {
    for (const uci of line.slice(0, 6)) out.push(game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san);
  } catch { /* the rest of the line belongs to another position */ }
  return out.join(" ");
}

/** What the engine thinks of a position, deeper as it goes; null while it is off or has nothing yet. */
function useEngine(on: boolean, fen: string | null): Thought | null {
  const [thought, setThought] = useState<{ fen: string; t: Thought } | null>(null);
  useEffect(() => {
    if (!on || !fen) return;
    return watch(fen, (t) => setThought({ fen, t }));
  }, [on, fen]);
  return on && thought && thought.fen === fen ? thought.t : null;
}

/** The board to play on: the game's legal moves, a picker for a pawn that arrives, the engine's move as an arrow. */
function PlayBoard({ game, flipped, best, onPlay }: { game: Chess; flipped: boolean; best: string | null; onPlay(from: string, to: string, piece?: string): void }) {
  const board = useRef<LsBoard | null>(null);
  const arrows = useRef<Shapes | null>(null);
  const picker = useRef<Promotion | null>(null);
  const last = game.history({ verbose: true }).at(-1);
  const position = useRef({ game, flipped });
  position.current = { game, flipped };
  // Once for a board: a ref that changed with every render would add the arrows' layer again each time.
  const attach = useCallback((b: LsBoard | null) => {
    board.current = b;
    // The reader draws his own arrows and circles: right-drag, right-click. As on Kibitzo (founder 2026-12-11): from
    // the other side's piece red, from his own or an empty square green (Alt blue, Shift yellow), each side's
    // numbered from 1 in the order drawn.
    const nameFor = (keys: { shiftKey: boolean; altKey: boolean }, from: string) => {
      const piece = position.current.game.get(from as Square);
      const bottom = position.current.flipped ? "b" : "w";
      if (piece && piece.color !== bottom) return "theirs";
      return keys.shiftKey ? "yellow" : keys.altKey ? "blue" : "green";
    };
    const labelFor = (arrow: { name?: string }, drawn: readonly { name?: string }[]) => {
      const theirs = arrow.name === "theirs";
      return String(drawn.filter((a) => (a.name === "theirs") === theirs).indexOf(arrow) + 1);
    };
    arrows.current = b ? b.use(shapes({ draw: true, nameFor, labelFor })) : null;
    picker.current = b ? b.use(promotion()) : null;
  }, []);
  useEffect(() => {
    arrows.current?.set({ arrows: best ? [{ from: best.slice(0, 2), to: best.slice(2, 4), name: "green" }] : [] });
  }, [best]);
  // A drawing belongs to the position it was drawn on: a move, a takeback or another diagram clears it.
  const fen = game.fen();
  useEffect(() => { arrows.current?.clear(); }, [fen]);
  const move = async (from: string, to: string) => {
    const arrives = game.moves({ verbose: true }).some((m) => m.from === from && m.to === to && m.promotion);
    if (!arrives) return onPlay(from, to);
    const piece = await picker.current?.ask(to, game.turn() === "w" ? "white" : "black");
    if (piece) onPlay(from, to, piece);
    else board.current?.set({ position: game.fen() });
  };
  return (
    <Lightsquare
      ref={attach}
      className="board-host"
      position={game.fen()}
      orientation={flipped ? "black" : "white"}
      movable={game.isGameOver() ? "none" : game.turn() === "w" ? "white" : "black"}
      targets={targetsOf(game)}
      lastMove={last ? [last.from, last.to] : null}
      check={game.inCheck() ? kingOf(game) : null}
      onMove={(m) => void move(m.from, m.to)}
    />
  );
}

function EngineRow({ on, thought, line, onToggle }: { on: boolean; thought: Thought | null; line: string; onToggle(): void }) {
  const t = useT();
  return (
    <div className={`rd-engine ${on ? "on" : ""}`} data-testid="read-engine">
      <button type="button" role="switch" aria-checked={on} className="rd-switch" onClick={onToggle} data-testid="read-engine-switch">
        <span className="rd-switch-knob" aria-hidden />
        <span>{t("readEngine")}</span>
      </button>
      {on && (
        <>
          <span className="rd-score" data-testid="read-score">{thought ? scoreText(thought) : "…"}</span>
          <span className="rd-engine-line" dir="ltr">{line}</span>
          {thought && <span className="rd-depth">{thought.depth}</span>}
        </>
      )}
    </div>
  );
}

const SCALE_KEY = "fenshot-read-board", SCALE_MIN = 0.55;
const clampScale = (x: number) => Math.min(1, Math.max(SCALE_MIN, Math.round(x * 100) / 100));
function storedScale(): number {
  try { const x = Number(localStorage.getItem(SCALE_KEY)); return x > 0 ? clampScale(x) : 1; } catch { return 1; }
}

/**
 * The grip at the board's bottom right corner, as on Kibitzo's boards (its BoardResizeHandle; founder 2026-12-06:
 * "resize only the board, not the whole container"): the board from SCALE_MIN of the width it fits up to that
 * width, the side around it unchanged. While dragged only a CSS variable on the board changes; the size is kept
 * on this device when it is let go. Double-click for the full size, arrow keys for steps of 5%.
 */
function Corner({ scale, onScale, label }: { scale: number; onScale(scale: number): void; label: string }) {
  const press = (down: React.PointerEvent<HTMLDivElement>) => {
    if (down.button > 0) return;
    down.preventDefault();
    const grip = down.currentTarget, frame = grip.closest<HTMLElement>(".rd-boardbox");
    if (!frame) return;
    grip.setPointerCapture(down.pointerId);
    const x0 = down.clientX, y0 = down.clientY, start = frame.getBoundingClientRect().width, full = start / scale;
    let next = scale;
    frame.classList.add("rd-sizing");
    const move = (e: PointerEvent) => {
      next = clampScale((start + ((e.clientX - x0) + (e.clientY - y0)) / 2) / full);
      frame.style.setProperty("--rd-board-scale", String(next));
    };
    const up = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", up);
      frame.classList.remove("rd-sizing");
      onScale(next);
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  };
  const key = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowUp" || e.key === "ArrowRight" ? 0.05 : e.key === "ArrowDown" || e.key === "ArrowLeft" ? -0.05 : 0;
    if (!step) return;
    e.preventDefault();
    onScale(clampScale(scale + step));
  };
  return (
    <div role="slider" tabIndex={0} aria-label={label} title={label} aria-valuemin={Math.round(SCALE_MIN * 100)} aria-valuemax={100} aria-valuenow={Math.round(scale * 100)}
      className="rd-corner" onPointerDown={press} onKeyDown={key} onDoubleClick={() => onScale(1)} data-testid="read-corner">
      <svg viewBox="0 0 12 12" aria-hidden><path d="M11 4 4 11M11 8 8 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
    </div>
  );
}

/**
 * The board as it opens: from the side to move (founder 2026-12-07: "if black to move turn the board to black's
 * perspective"), as a puzzle is solved; from Black's side too when the page prints the board that way.
 */
function facing(diagram: BoardPanelProps["picked"]["diagram"]): boolean {
  return diagram.flipped || diagram.turn === "b";
}

/** `engineOn`: the scanner's Analysis screen opens with the engine running; a book's board keeps the reader's choice
 *  (off until he turns it on: in a book of exercises its arrow is the answer). */
export function BoardPanel({ picked, onClose, engineOn }: BoardPanelProps & { engineOn?: boolean }) {
  const t = useT();
  const [placement, setPlacement] = useState(picked.diagram.placement);
  const [flipped, setFlipped] = useState(() => facing(picked.diagram));
  const [turn, setTurn] = useState<"w" | "b">(picked.diagram.turn ?? "w");
  const [moves, setMoves] = useState<string[]>([]);
  /** How many of the moves are on the board: the reader steps back and forth through them. */
  const [ply, setPly] = useState(0);
  const [fixing, setFixing] = useState(picked.byHand === true);
  const [tool, setTool] = useState<Tool>("move");
  const [copied, setCopied] = useState(false);
  const [engine, setEngine] = useState(() => { if (engineOn) return true; try { return localStorage.getItem(ENGINE_KEY) === "1"; } catch { return false; } });
  const editor = useRef<BoardHandle>(null);
  const [scale, setScale] = useState(storedScale);
  const keepScale = (x: number) => {
    try { localStorage.setItem(SCALE_KEY, String(x)); } catch { /* a private window: the size lasts the visit */ }
    setScale(x);
  };
  useEffect(warmSounds, []);

  // Another diagram of the book: its own position, nothing kept from the last.
  useEffect(() => {
    setPlacement(picked.diagram.placement);
    setFlipped(facing(picked.diagram));
    setTurn(picked.diagram.turn ?? "w");
    setMoves([]);
    setPly(0);
    setFixing(picked.byHand === true);
    setTool("move");
  }, [picked]);

  const game = useMemo(() => gameOf(placement, turn, moves.slice(0, ply)), [placement, turn, moves, ply]);
  const legal = useMemo(() => gameOf(placement, turn, []) !== null, [placement, turn]);
  const fen = game?.fen() ?? `${placement} ${turn} - - 0 1`;
  const unsure = picked.diagram.min < 0.7 && placement === picked.diagram.placement;
  const thought = useEngine(engine && !fixing, game && !game.isGameOver() ? fen : null);
  const line = useMemo(() => (thought ? lineText(fen, thought.line) : ""), [fen, thought]);
  // The bar while the engine is on and the board is played on: not while the position is fixed by hand.
  const bar = engine && !fixing && game !== null;
  const over: Over = !game ? null : game.isCheckmate() ? (game.turn() === "w" ? "white-mated" : "black-mated") : game.isDraw() ? "draw" : null;

  const play = (from: string, to: string, piece?: string) => {
    if (!game) return;
    try {
      const next = new Chess(game.fen()), made = next.move({ from, to, promotion: piece });
      playMoveSound(made, next.isCheckmate());
      // A move played from an earlier position replaces the moves after it.
      setMoves([...moves.slice(0, ply), made.san]);
      setPly(ply + 1);
      if (moves.length === 0) count("read-move");
    } catch { /* not a move: the board is set back by its position */ }
  };
  const restart = () => { setMoves([]); setPly(0); };
  const edit = (next: string) => { setPlacement(next); restart(); };
  /** While fixing, the position itself is turned (the book was read upside down); otherwise only the view. */
  const turnBoard = () => {
    if (fixing) { setPlacement(flipPlacement(placement)); restart(); }
    setFlipped(!flipped);
  };
  const copy = async () => {
    await navigator.clipboard.writeText(fen);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };
  const toggleEngine = () => {
    try { localStorage.setItem(ENGINE_KEY, engine ? "0" : "1"); } catch { /* a private window: the choice lasts the visit */ }
    if (!engine) count("read-engine");
    setEngine(!engine);
  };
  /** The side to move is at the bottom (founder 2026-12-07): choosing it turns the board too, except while the
   *  position is fixed by hand, where turning the board turns the position. */
  const side = (to: "w" | "b") => { setTurn(to); restart(); if (!fixing) setFlipped(to === "b"); };
  /** Step to a move: one forward is heard, as on Kibitzo; a jump is silent. */
  const goTo = (to: number) => {
    const n = Math.max(0, Math.min(moves.length, to));
    if (n === ply) return;
    if (n === ply + 1) {
      const before = gameOf(placement, turn, moves.slice(0, ply));
      if (before) { const made = before.move(moves[ply]); playMoveSound(made, before.isCheckmate()); }
    }
    setPly(n);
  };
  /** First and back before the moves, forward and last after them: one row under the board, as on Kibitzo. */
  const stepButtons = [["first", 0, "M17 18l-6-6 6-6M7 6v12", "readToDiagram"], ["prev", ply - 1, "M15 18l-6-6 6-6", "readPrevMove"], ["next", ply + 1, "M9 18l6-6-6-6", "readNextMove"], ["last", moves.length, "M7 18l6-6-6-6M17 6v12", "readLastMove"]] as const;
  const stepButton = ([name, to, d, label]: (typeof stepButtons)[number]) => (
    <button key={name} type="button" className="rd-step-btn" onClick={() => goTo(to)} disabled={name === "first" || name === "prev" ? ply === 0 : ply >= moves.length}
      aria-label={t(label)} title={t(label)} data-testid={`read-${name}`}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
    </button>
  );
  const stepRef = useRef(goTo);
  stepRef.current = goTo;
  // The arrow keys step through the moves while a board is open, not through the book's diagrams (founder
  // 2026-12-06). Caught before the reader's own keys, which leave a handled key alone.
  useEffect(() => {
    if (fixing) return;
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLInputElement) return;
      const to = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : e.key === "Home" ? -Infinity : e.key === "End" ? Infinity : 0;
      if (!to) return;
      e.preventDefault();
      stepRef.current(Number.isFinite(to) ? ply + to : to > 0 ? moves.length : 0);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [fixing, ply, moves.length]);
  const spareLabels = (color: "white" | "black") => ({ move: t("moveTool"), erase: t("eraseTool"), side: t(color) });
  const carry = (piece: Parameters<BoardHandle["carry"]>[0], e: PointerEvent) => editor.current?.carry(piece, e);

  const state = !game ? null : game.isCheckmate() ? t("readCheckmate") : game.isDraw() ? t("readDraw") : t("readToMove", { side: t(game.turn() === "w" ? "white" : "black") });
  // Both ways on lead to Kibitzo (founder 2026-12-05: no Lichess here). Analysis keeps the board as the reader
  // has it; against Boris he plays the side whose move it is: he came to find that move.
  const onward = (blackBelow: boolean) => `https://kibitzo.com/coach/position?fen=${encodeURIComponent(fen)}${blackBelow ? "&pov=black" : ""}&utm_source=fenshot&utm_medium=web&utm_campaign=read`;

  return (
    <>
      <div className="rd-side-head">
        <span className="rd-side-from">{picked.chapter ?? t("readFromPage", { page: picked.page })}</span>
        {state && !fixing && <span className="rd-side-state" data-testid="read-state">{state}</span>}
        <button type="button" className="rd-icon" onClick={onClose} aria-label={t("readClose")} title={t("readClose")} data-testid="read-close">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </div>

      {(unsure || !legal) && !fixing && <div className="warning rd-warning">{legal ? t("readCheck") : t("notLegal")}</div>}

      {fixing && <SpareRow pieces={flipped ? WHITE : BLACK} tool={tool} labels={spareLabels(flipped ? "white" : "black")} onPick={setTool} onCarry={carry} />}
      <div className="rd-boardbox" style={{ "--rd-board-scale": scale } as React.CSSProperties}>
      {bar && <EvalBar thought={thought} over={over} flipped={flipped} at="above" />}
      <div className="rd-board-row">
      {bar && <EvalBar thought={thought} over={over} flipped={flipped} at="beside" />}
      <div className="rd-board board-frame" data-testid="read-board" data-orientation={flipped ? "black" : "white"}>
        {fixing || !game ? (
          <Board ref={editor} placement={placement} flipped={flipped} tool={fixing ? tool : "move"} onEdit={edit} />
        ) : (
          <div className="rd-play">
            <PlayBoard game={game} flipped={flipped} best={thought?.line[0] ?? null} onPlay={play} />
            <MateMarks game={game} flipped={flipped} />
          </div>
        )}
        <Corner scale={scale} onScale={keepScale} label={t("readResize")} />
      </div>
      </div>
      {fixing && <SpareRow pieces={flipped ? BLACK : WHITE} tool={tool} labels={spareLabels(flipped ? "black" : "white")} onPick={setTool} onCarry={carry} />}

      {!fixing && (
        <div className="rd-nav-moves" data-testid="read-moves">
          {stepButtons.slice(0, 2).map(stepButton)}
          <MoveBand moves={moves} ply={ply} blackFirst={turn === "b"} empty={t("readToMove", { side: t(turn === "w" ? "white" : "black") })} onGo={goTo} />
          {stepButtons.slice(2).map(stepButton)}
        </div>
      )}
      </div>
      {!fixing && legal && <EngineRow on={engine} thought={thought} line={line} onToggle={toggleEngine} />}

      <div className="rd-controls">
        <div className="control-group">
          <span className="control-label">{t("sideToMove")}</span>
          <div className="toggle" role="group" aria-label={t("sideToMove")}>
            <button type="button" className={turn === "w" ? "on" : ""} onClick={() => side("w")} data-testid="read-white">{t("white")}</button>
            <button type="button" className={turn === "b" ? "on" : ""} onClick={() => side("b")} data-testid="read-black">{t("black")}</button>
          </div>
        </div>
        <div className="rd-controls-end">
        <button type="button" className="rd-icon rd-icon-framed" onClick={turnBoard} aria-label={t("readFlip")} title={t("readFlip")} data-testid="read-flip">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M7 4v16M7 20l-3-3M7 4l3 3M17 20V4M17 4l-3 3M17 20l3-3" /></svg>
        </button>
        <button type="button" className={`btn btn-quiet ${fixing ? "rd-on" : ""}`} title={fixing ? t("readFixDone") : t("readFix")} onClick={() => { setFixing(!fixing); setTool("move"); if (!fixing) count("read-fix"); }} data-testid="read-fix">
          {fixing ? t("readFixDone") : t("readFix")}
        </button>
        </div>
      </div>

      <div className="fen-row rd-fen">
        <code className="fen" data-testid="read-fen">{fen}</code>
        <button type="button" className="btn btn-quiet" onClick={() => void copy()}>{copied ? t("copied") : t("copy")}</button>
      </div>

      <div className="rd-actions">
        <a className={`btn ${legal ? "" : "rd-off"}`} href={onward(flipped)} target="_blank" rel="noopener" data-track="read-kibitzo">{t("analyzeKibitzo")}</a>
        <a className={`btn btn-primary ${legal ? "" : "rd-off"}`} href={`${onward(fen.split(" ")[1] === "b")}&vs=1`} target="_blank" rel="noopener" data-track="read-boris">{t("readPlayBoris")}</a>
      </div>
    </>
  );
}
