import { useEffect, useState } from "react";

/**
 * The hand-drawn pieces of fenshot's look (paper.css): the filter that makes a line wobble like a pen's, the theme
 * switch, a small chessboard drawn in pencil, and a frame drawn round a box. All still pictures: a frame draws
 * itself once, when the page opens, and nothing moves at rest.
 */
export function InkDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
      <defs>
        <filter id="fs-rough" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency=".03" numOctaves="2" seed="7" result="t" />
          <feDisplacementMap in="SourceGraphic" in2="t" scale="4.5" />
        </filter>
      </defs>
    </svg>
  );
}

const THEME_KEY = "fenshot-theme";
type Theme = "light" | "dark";
const currentTheme = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

/** The switch between the book (light) and the blackboard (dark), kept on this device. */
export function ThemeSwitch({ labels }: { labels: { toDark: string; toLight: string } }) {
  const [theme, setTheme] = useState<Theme>(currentTheme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* a private window keeps nothing */ }
  }, [theme]);
  const label = theme === "dark" ? labels.toLight : labels.toDark;
  return (
    <button type="button" className="theme-switch" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={label} title={label} data-testid="theme-switch">
      {theme === "dark" ? (
        <svg viewBox="0 0 22 22" aria-hidden><circle className="ink" cx="11" cy="11" r="4.2" /><path className="ink" d="M11 1.5v3M11 17.5v3M1.5 11h3M17.5 11h3M4.3 4.3l2.1 2.1M15.6 15.6l2.1 2.1M4.3 17.7l2.1-2.1M15.6 6.4l2.1-2.1" /></svg>
      ) : (
        <svg viewBox="0 0 22 22" aria-hidden><path className="ink" d="M17 14A8 8 0 0 1 8 3.2 8 8 0 1 0 17 14z" /></svg>
      )}
    </button>
  );
}

/** A small chessboard drawn in pencil: frame, lines, and hatching on the dark squares. */
export function BoardDoodle({ className = "" }: { className?: string }) {
  const j = (n: number) => (((n * 37) % 7) - 3) * 0.45;
  const o = 8, c = 24;
  const lines: string[] = [];
  for (let k = 1; k < 4; k++) {
    lines.push(`M${o + k * c + j(k)} ${o + j(k + 3)} L ${o + k * c + j(k + 5)} ${o + 4 * c + j(k + 1)}`);
    lines.push(`M${o + j(k + 2)} ${o + k * c + j(k)} L ${o + 4 * c + j(k + 4)} ${o + k * c + j(k + 6)}`);
  }
  const hatch: string[] = [];
  for (let r = 0; r < 4; r++) {
    for (let col = 0; col < 4; col++) {
      if ((r + col) % 2 === 0) continue;
      const x = o + col * c, y = o + r * c;
      for (const t of [6, 12, 18, 24, 30, 36, 42]) {
        const [x0, y0] = t <= c ? [x + t, y] : [x + c, y + t - c];
        const [x1, y1] = t <= c ? [x, y + t] : [x + t - c, y + c];
        hatch.push(`M${x0 - 1.5 + j(t + r)} ${y0 + 1.5} L ${x1 + 1.5} ${y1 - 1.5 + j(t + col)}`);
      }
    }
  }
  return (
    <svg className={`doodle ${className}`} viewBox="0 0 112 112" aria-hidden>
      <path className="ink" style={{ strokeWidth: 2.3 }} d={`M${o + j(1)} ${o + j(2)} L ${o + 4 * c + j(3)} ${o + j(4)} L ${o + 4 * c + j(5)} ${o + 4 * c + j(6)} L ${o + j(7)} ${o + 4 * c + j(8)} Z`} />
      {lines.map((d) => <path key={d} className="ink" d={d} />)}
      <path className="ink pencil" style={{ strokeWidth: 1.1 }} d={hatch.join(" ")} />
    </svg>
  );
}

/** A frame drawn round its box twice, as a pen does; it draws itself once when the page opens. */
export function DrawnFrame() {
  return (
    <svg className="drawn-frame" viewBox="0 0 560 244" preserveAspectRatio="none" aria-hidden>
      <path pathLength={1} className="ink f1" d="M16 12 C 190 5, 380 9, 546 14 C 555 76, 551 172, 548 230 C 372 237, 176 232, 13 228 C 6 168, 9 72, 16 12 C 60 8, 110 7, 150 8" />
      <path pathLength={1} className="ink f2" d="M11 17 C 180 12, 400 6, 550 9 C 549 80, 556 168, 552 234 C 380 231, 190 238, 9 233 C 12 170, 5 76, 11 17" />
    </svg>
  );
}

/** A wavy line under a word, in red ink. */
export function Underline({ className = "" }: { className?: string }) {
  return (
    <svg className={`underline ${className}`} viewBox="0 0 200 16" preserveAspectRatio="none" aria-hidden>
      <path className="ink red" d="M3 9 C 40 3, 70 13, 110 7 S 170 4, 197 10" />
    </svg>
  );
}
