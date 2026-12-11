import "@kibitzo/lightsquare/lightsquare.css";
import "@kibitzo/lightsquare/pieces/kibitzo.css";

const DARK_SQUARES = Array.from({ length: 64 }, (_, i) => [i % 8, Math.floor(i / 8)])
  .filter(([c, r]) => (c + r) % 2 === 1)
  .map(([c, r]) => `M${c} ${r}h1v1h-1z`)
  .join("");

/**
 * A board to look at, drawn as plain HTML in Lightsquare's own classes and look (the picture on the home page). No
 * script draws it, so a copy of the page (snapshot.ts) holds it exactly and the page takes the copy over unchanged.
 * `placement`: the first field of a FEN, White at the bottom.
 */
export function StaticBoard({ placement, className = "" }: { placement: string; className?: string }) {
  const pieces: { key: string; piece: string; x: number; y: number }[] = [];
  placement.split("/").forEach((rank, row) => {
    let col = 0;
    for (const ch of rank) {
      if (/\d/.test(ch)) { col += Number(ch); continue; }
      const piece = (ch === ch.toUpperCase() ? "w" : "b") + ch.toLowerCase();
      pieces.push({ key: `${col}${row}`, piece, x: col * 12.5, y: row * 12.5 });
      col += 1;
    }
  });
  return (
    <div className={className}>
      <div className="ls-board">
        <svg className="ls-layer ls-squares" viewBox="0 0 8 8" preserveAspectRatio="none" aria-hidden="true"><path d={DARK_SQUARES} /></svg>
        <div className="ls-layer ls-pieces">
          {pieces.map((p) => <div key={p.key} className={`ls-piece ls-${p.piece}`} style={{ transform: `translate(${p.x}cqw, ${p.y}cqw)` }} />)}
        </div>
      </div>
    </div>
  );
}
