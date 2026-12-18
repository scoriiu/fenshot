import { StrictMode, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Lightsquare } from "@kibitzo/lightsquare/react";
import "@kibitzo/lightsquare/lightsquare.css";
import { wireHeader } from "./header-wire";
import { wireNativeApp } from "./native-app";
import { currentLang, loadStrings, StringsContext, type Strings } from "./i18n";
import "./paper.css";
import "./site.css";
import "./pages.css";

/**
 * The content pages (the extension, the accuracy report, the guides): written whole in their index.html, header
 * included (header.ts), so they read without a script. This wires the header and, on the extension page, its film's
 * play button and the little game in the "whole games" card.
 */

/** The Ruy Lopez to move 3, the game in the card: 1. e4 e5 2. Nf3 Nc6 3. Bb5 (positions from chess.js). */
const RUY_LOPEZ = [
  "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR",
  "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR",
  "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR",
  "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R",
  "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R",
  "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R",
];
const MOVES = ["e4", "e5", "Nf3", "Nc6", "Bb5"];

/** A board and its moves: a press on a move shows the position after it, as the popup's game card does. */
function LittleGame() {
  const [ply, setPly] = useState(MOVES.length);
  return (
    <>
      <Lightsquare className="game-board-ls" position={RUY_LOPEZ[ply]} movable="none" coordinates={false} />
      <p className="game-moves" translate="no" dir="ltr">
        {MOVES.map((m, i) => (
          <span key={m}>
            {i % 2 === 0 && <b>{i / 2 + 1}.</b>}
            <button type="button" className={i + 1 === ply ? "on" : ""} onClick={() => setPly(i + 1)}>{m}</button>
          </span>
        ))}
      </p>
    </>
  );
}

function mount(id: string, strings: Strings, node: ReactNode) {
  const slot = document.getElementById(id);
  if (!slot) return;
  createRoot(slot).render(
    <StrictMode>
      <StringsContext.Provider value={strings}>{node}</StringsContext.Provider>
    </StrictMode>,
  );
}

wireHeader();
wireNativeApp();

// The film waits on its still, in the page from the first frame, and plays when asked (founder 2026-12-11: a film
// that started by itself changed the page under the reader's eyes).
document.querySelectorAll<HTMLElement>(".film").forEach((film) => {
  const video = film.querySelector("video"), play = film.querySelector<HTMLButtonElement>(".film-play");
  if (!video || !play) return;
  play.addEventListener("click", () => { film.classList.add("playing"); void video.play(); });
  video.addEventListener("ended", () => film.classList.remove("playing"));
});
void loadStrings(currentLang()).then((strings) => {
  mount("game-slot", strings, <LittleGame />);
});
