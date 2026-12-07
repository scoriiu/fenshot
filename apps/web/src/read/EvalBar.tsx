import type { Thought } from "./engine";
import { scoreText } from "./engine";

/**
 * The engine's verdict as a bar, as on Kibitzo's analysis board (founder 2026-12-07: "add eval bar as in kibitzo
 * when engine turned on"): beside the board on a computer ("beside"), a strip above it on a phone ("above");
 * read.css shows the one that fits the screen. The same look as Kibitzo's EvalBar.tsx: cream for White, deep
 * purple for Black, an amber seam, a glow on the side ahead, the score at that side's end. White's share follows
 * Kibitzo's curve, so a score fills the bar the same on both sites. Shown only while the engine is on: in a book
 * of exercises it gives the answer away.
 */

/** White's share of the bar, 0 to 100: Kibitzo's scoreToWinPercent. A mate fills it for the side that mates. */
export function whiteShare(t: Thought): number {
  if (t.mate !== null) return t.mate > 0 ? 100 : t.mate < 0 ? 0 : 50;
  return Math.round(50 + 50 * (2 / (1 + Math.exp(-0.004 * (t.cp ?? 0))) - 1));
}

/** Whether White stands better. A mate decides it before the score, which says nothing then. */
export function whiteAhead(t: Thought): boolean {
  if (t.mate !== null && t.mate !== 0) return t.mate > 0;
  return (t.cp ?? 0) >= 0;
}

/** How strongly the side ahead glows: nothing at equality, all of it from three pawns or a mate. */
export function glowOf(t: Thought): number {
  return t.mate !== null ? 1 : Math.min(Math.abs(t.cp ?? 0) / 300, 1);
}

/**
 * White's part starts at the board's White side: the bottom (beside) or the left (above) as the board stands,
 * the top or the right when it is turned, so the bar grows toward the player it speaks for. Before the first
 * thought the bar stands even, with no score.
 */
/** A game over on the board: the engine has nothing to search, the bar shows the result. */
export type Over = "white-mated" | "black-mated" | "draw" | null;

export function EvalBar({ thought, over = null, flipped, at }: { thought: Thought | null; over?: Over; flipped: boolean; at: "beside" | "above" }) {
  const share = over === "black-mated" ? 100 : over === "white-mated" ? 0 : over === "draw" ? 50 : thought ? whiteShare(thought) : 50;
  const ahead = over ? over !== "white-mated" : thought ? whiteAhead(thought) : true;
  const glow = over === "draw" ? 0 : over ? 1 : thought ? glowOf(thought) : 0;
  const label = over === "draw" ? "½" : over ? "#" : thought ? scoreText(thought) : "";
  const whiteFirst = !flipped;
  const labelFirst = ahead === whiteFirst;
  const cls = [
    "rd-eval",
    at === "beside" ? "rd-eval-v" : "rd-eval-h",
    whiteFirst ? "rd-eval-white-first" : "rd-eval-white-last",
    ahead ? "rd-eval-white-ahead" : "rd-eval-black-ahead",
    labelFirst ? "rd-eval-label-first" : "rd-eval-label-last",
  ].join(" ");
  return (
    <div className={cls} style={{ "--rd-eval-white": `${share}%`, "--rd-eval-glow": String(glow) } as React.CSSProperties}
      data-testid={at === "beside" ? "read-eval-bar" : "read-eval-strip"} data-white={share} role="img" aria-label={label}>
      <div className="rd-eval-fill" />
      <div className="rd-eval-seam" />
      {glow > 0.1 && <div className="rd-eval-glow" />}
      <span className={`rd-eval-label${at === "beside" && label.length > 4 ? " rd-eval-label-long" : ""}`}>{label}</span>
    </div>
  );
}
