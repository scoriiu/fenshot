import { memo, useEffect, useRef, useState } from "react";
import { drawPage, ratioOf, type Doc } from "./pdf";
import type { Box } from "./protocol";
import type { Diagram } from "./store";
import type { PageHits } from "./BookSearch";

/** A point of a page, in fractions of its width and height. */
export type Point = { page: number; fx: number; fy: number };
/** A box smaller than this on screen was a slip of the hand, not a diagram. */
const BOX_MIN = 28;

/**
 * One page of the book: its picture when it is near the screen (`live`), the diagrams found on it as buttons, the
 * reader's double-click (or two quick taps) told as a point of the page, and the box he draws around a diagram
 * that was not found (while `selecting`, or with Shift held).
 */
export const PageView = memo(function PageView({ doc, n, width, ratio0, live, found, picked, busy, selecting, hits, onPoint, onDiagram, onBox, holder }: {
  doc: Doc; n: number; width: number; ratio0: number; live: boolean; found: Diagram[] | undefined; picked: Diagram | null; busy: Point | null; selecting: boolean;
  /** The words a search found on this page (BookSearch.tsx); the one gone to is `on`. */
  hits: PageHits[] | undefined;
  onPoint(p: Point): void; onDiagram(n: number, d: Diagram): void; onBox(n: number, box: Box): void; holder(n: number, el: HTMLDivElement | null): void;
}) {
  const [drawn, setDrawn] = useState<Box | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ratio, setRatio] = useState(ratio0);
  const tap = useRef<{ at: number; x: number; y: number } | null>(null);

  useEffect(() => {
    if (!live) return;
    let gone = false;
    void ratioOf(doc, n).then((r) => { if (!gone) setRatio(r); });
    return () => { gone = true; };
  }, [doc, n, live]);

  useEffect(() => {
    const el = canvas.current;
    if (!live || !el || width < 50) return;
    let task: { cancel(): void } | null = null, gone = false;
    const px = Math.min(2400, Math.round(width * Math.min(2, window.devicePixelRatio || 1)));
    void drawPage(doc, n, px, el).then((t) => { t.promise.catch(() => {}); if (gone) t.cancel(); else task = t; });
    return () => { gone = true; task?.cancel(); };
  }, [doc, n, live, width]);

  const point = (clientX: number, clientY: number, el: HTMLElement): Point => {
    const r = el.getBoundingClientRect();
    return { page: n, fx: (clientX - r.left) / r.width, fy: (clientY - r.top) / r.height };
  };
  /** A phone has no double-click: two taps close in time and place are one. */
  const tapped = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch" || selecting) return;
    const now = performance.now(), was = tap.current;
    if (was && now - was.at < 340 && Math.hypot(e.clientX - was.x, e.clientY - was.y) < 32) {
      tap.current = null;
      onPoint(point(e.clientX, e.clientY, e.currentTarget));
    } else tap.current = { at: now, x: e.clientX, y: e.clientY };
  };

  /** A box drawn from where the pointer went down to where it is let go. */
  const draw = (down: React.PointerEvent<HTMLDivElement>) => {
    if (down.button > 0 || !(selecting || down.shiftKey)) return;
    const el = down.currentTarget, from = point(down.clientX, down.clientY, el);
    down.preventDefault();
    el.setPointerCapture(down.pointerId);
    const boxTo = (e: PointerEvent): Box => {
      const to = point(e.clientX, e.clientY, el), hold = (v: number) => Math.min(1, Math.max(0, v));
      return { x0: hold(Math.min(from.fx, to.fx)), y0: hold(Math.min(from.fy, to.fy)), x1: hold(Math.max(from.fx, to.fx)), y1: hold(Math.max(from.fy, to.fy)) };
    };
    const move = (e: PointerEvent) => setDrawn(boxTo(e));
    const end = (e: PointerEvent) => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      setDrawn(null);
      const b = boxTo(e), r = el.getBoundingClientRect();
      if (e.type === "pointerup" && (b.x1 - b.x0) * r.width >= BOX_MIN && (b.y1 - b.y0) * r.height >= BOX_MIN) onBox(n, b);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };

  const box = (d: Box) => ({ left: `${d.x0 * 100}%`, top: `${d.y0 * 100}%`, width: `${(d.x1 - d.x0) * 100}%`, height: `${(d.y1 - d.y0) * 100}%` });
  return (
    <div className="rd-page" ref={(el) => holder(n, el)} data-page={n} style={{ width, height: Math.round(width * ratio) }}
      onDoubleClick={(e) => { if (!selecting) onPoint(point(e.clientX, e.clientY, e.currentTarget)); }} onPointerUp={tapped} onPointerDown={draw}>
      {live && <canvas ref={canvas} />}
      {(found ?? []).map((d, i) => (
        <button key={i} type="button" className={`rd-diagram ${picked === d ? "on" : ""}`} style={box(d)} aria-label={`Diagram ${i + 1}`} data-testid="read-diagram"
          onClick={(e) => { e.stopPropagation(); onDiagram(n, d); }} onDoubleClick={(e) => e.stopPropagation()} />
      ))}
      {picked && !(found ?? []).includes(picked) && <span className="rd-diagram on" style={box(picked)} />}
      {(hits ?? []).flatMap((h, i) => h.boxes.map((b, j) => <span key={`${i}-${j}`} className={`rd-hit ${h.on ? "on" : ""}`} style={box(b)} data-testid={h.on ? "read-hit-on" : "read-hit"} />))}
      {drawn && <span className="rd-marquee" style={box(drawn)} />}
      {busy?.page === n && <span className="rd-busy" style={{ left: `${busy.fx * 100}%`, top: `${busy.fy * 100}%` }} />}
      <span className="rd-page-no">{n}</span>
    </div>
  );
});
