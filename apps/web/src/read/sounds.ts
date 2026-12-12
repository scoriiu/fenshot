/**
 * The board's sounds, the same as Kibitzo's (founder 2026-12-05: "the sounds as on kibitzo"). They are played
 * from kibitzo.com, not copied into this public repository: Kibitzo's move and capture sounds are not ours to
 * publish. A move plays its sound when it is played on the board, never when a diagram is opened. The end of a
 * game has one sound, the checkmate's, in place of the move's own (as on Kibitzo, src/lib/sounds.ts).
 *
 * Played through Web Audio from sounds decoded once: an <audio> element starts late on an iPhone, often by a tenth
 * of a second or more (founder 2026-12-12: "sounds are heard with delay"). Decoding needs kibitzo.com to let this
 * site fetch the files (Access-Control-Allow-Origin on /sounds/); until it does, or wherever Web Audio is missing,
 * the <audio> elements play as before.
 */
import type { Move } from "chess.js";

const BASE = "https://kibitzo.com/sounds/";
/**
 * The address the decoder fetches: a new one, so that neither Cloudflare nor a browser answers with a copy cached
 * before kibitzo.com sent the header (the files are immutable for a year). Never asked for before that release is
 * live: Cloudflare would keep this address without the header too.
 */
const DECODE_VERSION = "?v=cors1";
const FILES = { move: "Move.mp3", capture: "Capture.mp3", castle: "Castle.mp3", check: "Check.mp3", mate: "Checkmate.mp3" } as const;
type Kind = keyof typeof FILES;

const loaded = new Map<Kind, HTMLAudioElement>();
function audio(kind: Kind): HTMLAudioElement {
  let a = loaded.get(kind);
  if (!a) {
    a = new Audio(BASE + FILES[kind]);
    a.preload = "auto";
    loaded.set(kind, a);
  }
  return a;
}

let context: AudioContext | null = null;
const decoded = new Map<Kind, AudioBuffer>();

/** A browser lets sound start only after a press: the first press anywhere wakes the context. */
function wakeOnPress(ctx: AudioContext): void {
  const wake = () => {
    void ctx.resume();
    if (ctx.state === "running") for (const t of ["pointerdown", "keydown", "touchend"]) window.removeEventListener(t, wake, true);
  };
  for (const t of ["pointerdown", "keydown", "touchend"]) window.addEventListener(t, wake, true);
}

function decodeAll(): void {
  if (context || typeof AudioContext === "undefined") return;
  const ctx = new AudioContext();
  context = ctx;
  wakeOnPress(ctx);
  for (const kind of Object.keys(FILES) as Kind[]) {
    fetch(BASE + FILES[kind] + DECODE_VERSION, { mode: "cors" })
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => decoded.set(kind, buffer))
      .catch(() => { /* not allowed or not reachable: that sound plays from its <audio> element */ });
  }
}

/** Fetch the sounds before the first move, so that one is not late. */
export function warmSounds(): void {
  for (const kind of Object.keys(FILES) as Kind[]) audio(kind);
  decodeAll();
}

export function playMoveSound(move: Move, mate: boolean): void {
  const kind: Kind = mate ? "mate" : move.san.includes("+") ? "check" : move.isKingsideCastle() || move.isQueensideCastle() ? "castle" : move.isCapture() ? "capture" : "move";
  const buffer = decoded.get(kind);
  if (context && buffer) {
    if (context.state !== "running") void context.resume();
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start();
    return;
  }
  const a = audio(kind);
  a.currentTime = 0;
  void a.play().catch(() => { /* a browser that will not play before a gesture: the move stays silent */ });
}
