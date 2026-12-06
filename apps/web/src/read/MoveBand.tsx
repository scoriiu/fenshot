import { useEffect, useRef } from "react";

/**
 * The moves played on the board, as Kibitzo's MoveRibbon shows them (founder 2026-12-06: "the moves on a
 * scrolling band underneath"): one line of moves that scrolls sideways, the current one centred under a small
 * caret, bigger and underlined; a tap on a move goes to it. Pieces as figures, move numbers in grey.
 */
const FIGURE: Record<string, string> = { K: "\u265A", Q: "\u265B", R: "\u265C", B: "\u265D", N: "\u265E" };

function Figurine({ san }: { san: string }) {
  const f = FIGURE[san[0]];
  return f ? <span><span className="rd-fig">{f}</span>{san.slice(1)}</span> : <>{san}</>;
}

export function MoveBand({ moves, ply, blackFirst, empty, onGo }: { moves: string[]; ply: number; blackFirst: boolean; empty: string; onGo(ply: number): void }) {
  const band = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  const smooth = useRef(false);
  useEffect(() => {
    const scroller = band.current, chip = current.current;
    if (!scroller) return;
    const left = chip ? chip.offsetLeft - scroller.clientWidth / 2 + chip.clientWidth / 2 : 0;
    scroller.scrollTo({ left, behavior: smooth.current ? "smooth" : "auto" });
    smooth.current = true;
  }, [ply, moves.length]);

  if (!moves.length) return <div className="rd-band rd-band-empty">{empty}</div>;
  return (
    <div className="rd-band-wrap">
      <span aria-hidden className="rd-band-caret" />
      <div ref={band} className="rd-band" dir="ltr" data-testid="read-band">
        <span aria-hidden className="rd-band-pad" />
        {moves.map((san, i) => {
          const n = i + (blackFirst ? 1 : 0), white = n % 2 === 0, at = i + 1;
          const number = white ? `${n / 2 + 1}.` : i === 0 ? `${Math.floor(n / 2) + 1}...` : null;
          return (
            <span key={i} className="rd-band-item">
              {number && <span className="rd-band-num">{number}</span>}
              <button type="button" ref={at === ply ? current : undefined} aria-current={at === ply ? "step" : undefined}
                className={`rd-band-move ${at === ply ? "on" : ""}`} onClick={() => onGo(at)}>
                <Figurine san={san} />
              </button>
            </span>
          );
        })}
        <span aria-hidden className="rd-band-pad" />
      </div>
    </div>
  );
}
