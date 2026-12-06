import type { CSSProperties } from "react";
import type { Chess, Square } from "chess.js";

/**
 * Checkmate on the board, as Kibitzo shows it (its BoardOverlays, founder 2026-10-28 and 2026-12-04): a crimson
 * glow and a rose "#" on the mated king, a green crown on the king that gave the mate. Both land at the same
 * instant with a drop, a bounce and a small burst, then hold still. Each mark is one square in percent of the
 * board, so it stays on its square at every size. The looks are in read.css (.fs-mated, .fs-won).
 */
const SPARKS = [10, 55, 100, 145, 190, 235, 280, 325];

function box(square: Square, flipped: boolean): CSSProperties {
  const file = square.charCodeAt(0) - 97, rank = Number(square[1]) - 1;
  const col = flipped ? 7 - file : file, row = flipped ? rank : 7 - rank;
  return { left: `${col * 12.5}%`, top: `${row * 12.5}%` };
}

/** The badge sits on the square's top right corner, pulled in on the board's right and top edges. */
function corner(square: Square, flipped: boolean): CSSProperties {
  const right = square[0] === (flipped ? "a" : "h"), top = square[1] === (flipped ? "1" : "8");
  return { left: right ? "80%" : "100%", top: top ? "20%" : "0%" };
}

function kingOf(game: Chess, color: "w" | "b"): Square | null {
  for (const row of game.board()) for (const s of row) if (s && s.type === "k" && s.color === color) return s.square;
  return null;
}

function Sparks({ won }: { won?: boolean }) {
  return (
    <span aria-hidden className="fs-sparks">
      {SPARKS.map((deg, i) => <span key={deg} className={`fs-spark ${won ? "fs-won" : "fs-mate"}-spark-${i % 3}`} style={{ "--a": `${deg}deg` } as CSSProperties} />)}
    </span>
  );
}

export function MateMarks({ game, flipped }: { game: Chess; flipped: boolean }) {
  if (!game.isCheckmate()) return null;
  const mated = kingOf(game, game.turn()), winner = kingOf(game, game.turn() === "w" ? "b" : "w");
  if (!mated) return null;
  // A key from the position, so a new mate lands again and a takeback clears it.
  const key = game.fen();
  return (
    <div className="fs-marks">
      <div key={`m${key}`} className="fs-square fs-mated" style={box(mated, flipped)} data-testid="read-mated">
        <span className="fs-badge fs-mated-badge" style={corner(mated, flipped)} role="img" aria-label="Checkmate">#<Sparks /></span>
      </div>
      {winner && (
        <div key={`w${key}`} className="fs-square fs-won" style={box(winner, flipped)} data-testid="read-won">
          <span className="fs-badge fs-won-badge" style={corner(winner, flipped)} role="img" aria-label="Winner">
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M3.2 8.2l4.3 3.6L12 5.2l4.5 6.6 4.3-3.6-1.7 9.3H4.9z" /><rect x="4.9" y="18.6" width="14.2" height="2.2" rx="1.1" /></svg>
            <Sparks won />
          </span>
        </div>
      )}
    </div>
  );
}
