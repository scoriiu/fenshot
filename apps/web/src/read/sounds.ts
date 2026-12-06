/**
 * The board's sounds, the same as Kibitzo's (founder 2026-12-05: "the sounds as on kibitzo"). They are played
 * from kibitzo.com, not copied into this public repository: Kibitzo's move and capture sounds are not ours to
 * publish. A move plays its sound when it is played on the board, never when a diagram is opened. The end of a
 * game has one sound, the checkmate's, in place of the move's own (as on Kibitzo, src/lib/sounds.ts).
 */
import type { Move } from "chess.js";

const BASE = "https://kibitzo.com/sounds/";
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

/** Fetch the sounds before the first move, so that one is not late. */
export function warmSounds(): void {
  for (const kind of Object.keys(FILES) as Kind[]) audio(kind);
}

export function playMoveSound(move: Move, mate: boolean): void {
  const kind: Kind = mate ? "mate" : move.san.includes("+") ? "check" : move.isKingsideCastle() || move.isQueensideCastle() ? "castle" : move.isCapture() ? "capture" : "move";
  const a = audio(kind);
  a.currentTime = 0;
  void a.play().catch(() => { /* a browser that will not play before a gesture: the move stays silent */ });
}
