/**
 * Stockfish for the reader's board: one engine in a worker, started the first time the reader asks for it
 * (1.8 MB, public/engine). `watch` searches a position and tells what it thinks as it goes deeper; the function it
 * returns stops the search. One position at a time: a new watch ends the one before.
 */
export interface Thought {
  depth: number;
  /** Centipawns for White, or null when a mate is seen. */
  cp: number | null;
  /** Moves to mate: positive when White mates, negative when Black does. */
  mate: number | null;
  /** The best line, as moves like "e2e4". */
  line: string[];
}

const ENGINE_URL = "/engine/stockfish-19-lite-single.js";
const DEPTH = 20, MOVETIME_MS = 6000;
let worker: Worker | null = null;
let ready: Promise<Worker> | null = null;
let listener: ((line: string) => void) | null = null;
/** A search is running: the next one waits for its "bestmove". */
let running = false;
let next: (() => void) | null = null;

function start(): Promise<Worker> {
  ready ??= new Promise((resolve, reject) => {
    const w = new Worker(ENGINE_URL);
    w.onerror = () => { ready = null; reject(new Error("engine")); };
    w.onmessage = (e: MessageEvent) => {
      const line = typeof e.data === "string" ? e.data : "";
      if (line === "uciok") w.postMessage("isready");
      else if (line === "readyok" && !worker) { worker = w; resolve(w); }
      else if (line.startsWith("bestmove")) { running = false; const go = next; next = null; go?.(); }
      else listener?.(line);
    };
    w.postMessage("uci");
  });
  return ready;
}

/** One "info" line of the engine as a thought, or null for a line that carries no move. */
export function thoughtOf(line: string, blackToMove: boolean): Thought | null {
  if (!line.startsWith("info") || !line.includes(" pv ") || line.includes("bound")) return null;
  const depth = Number(/ depth (\d+)/.exec(line)?.[1] ?? 0);
  const cp = / score cp (-?\d+)/.exec(line), mate = / score mate (-?\d+)/.exec(line);
  if (!cp && !mate) return null;
  const sign = blackToMove ? -1 : 1;
  return { depth, cp: cp ? sign * Number(cp[1]) : null, mate: mate ? sign * Number(mate[1]) : null, line: line.slice(line.indexOf(" pv ") + 4).trim().split(/\s+/) };
}

export function watch(fen: string, onThought: (t: Thought) => void): () => void {
  let stopped = false;
  const blackToMove = fen.split(" ")[1] === "b";
  void start().then((w) => {
    if (stopped) return;
    const go = () => {
      if (stopped) return;
      running = true;
      listener = (line) => { const t = thoughtOf(line, blackToMove); if (t && !stopped) onThought(t); };
      w.postMessage(`position fen ${fen}`);
      w.postMessage(`go depth ${DEPTH} movetime ${MOVETIME_MS}`);
    };
    if (running) { next = go; w.postMessage("stop"); } else go();
  }).catch(() => { /* no engine: the board works without it */ });
  return () => {
    if (stopped) return;
    stopped = true;
    listener = null;
    if (running && !next) worker?.postMessage("stop");
  };
}

/** "+1.3", "-0.4", "M3", "-M2": the score as White sees it. */
export function scoreText(t: Thought): string {
  if (t.mate !== null) return `${t.mate < 0 ? "-" : ""}M${Math.abs(t.mate)}`;
  const pawns = Math.round((t.cp ?? 0) / 10) / 10;
  return `${pawns > 0 ? "+" : ""}${(pawns || 0).toFixed(1)}`;
}
