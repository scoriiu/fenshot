import { useRef } from "react";

/**
 * The edge between the book and the board: drag it to give the board more room or less, press the arrow keys for
 * small steps, double-click for the width it came with. The width is kept on this device. While the edge is
 * dragged only a CSS variable on the reader changes (no render); the reader learns the new width when it is let go.
 */
export const SIDE_DEFAULT = 480;
const SIDE_MIN = 340, STEP = 24, KEY = "fenshot-read-side";

const widest = () => Math.max(SIDE_MIN, Math.round(window.innerWidth * 0.62));
const held = (w: number) => Math.round(Math.min(widest(), Math.max(SIDE_MIN, w)));

export function storedSide(): number {
  try {
    const kept = Number(localStorage.getItem(KEY));
    return kept > 0 ? held(kept) : SIDE_DEFAULT;
  } catch {
    return SIDE_DEFAULT;
  }
}

export function SideGrip({ width, label, onWidth }: { width: number; label: string; onWidth(width: number): void }) {
  const now = useRef(width);
  const settle = (w: number) => {
    const next = held(w);
    try { localStorage.setItem(KEY, String(next)); } catch { /* a private window: the width lasts the visit */ }
    onWidth(next);
  };
  const press = (down: React.PointerEvent<HTMLDivElement>) => {
    if (down.button > 0) return;
    const grip = down.currentTarget, reader = grip.closest<HTMLElement>(".rd");
    if (!reader) return;
    down.preventDefault();
    grip.setPointerCapture(down.pointerId);
    const rtl = getComputedStyle(reader).direction === "rtl";
    reader.classList.add("rd-resizing");
    const move = (e: PointerEvent) => {
      now.current = held(rtl ? e.clientX : window.innerWidth - e.clientX);
      reader.style.setProperty("--rd-side", `${now.current}px`);
    };
    const up = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", up);
      reader.classList.remove("rd-resizing");
      settle(now.current);
    };
    now.current = width;
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  };
  const key = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const wider = rtl ? "ArrowRight" : "ArrowLeft", narrower = rtl ? "ArrowLeft" : "ArrowRight";
    if (e.key !== wider && e.key !== narrower) return;
    e.preventDefault();
    settle(width + (e.key === wider ? STEP : -STEP));
  };
  return (
    <div className="rd-grip" role="separator" aria-orientation="vertical" aria-label={label} aria-valuenow={width} aria-valuemin={SIDE_MIN} aria-valuemax={widest()}
      tabIndex={0} onPointerDown={press} onKeyDown={key} onDoubleClick={() => settle(SIDE_DEFAULT)} data-testid="read-grip" />
  );
}
