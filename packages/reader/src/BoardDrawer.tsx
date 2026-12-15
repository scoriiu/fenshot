import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * On a phone the board is a drawer over the pages, and the reader drags it by its grip or its head (founder
 * 2026-12-15) to one of three places: open (as tall as the board and its controls, at most 82% of the screen), half
 * (half the screen, the board smaller: --rd-drawer-board for the site's board), or down (only the grip, the whole page
 * to read; the board and its moves are kept). While it is dragged the place it will go to is lit in the accent, and
 * it goes there when let go: the nearest, or the next one the way it was flung. A tap on the grip of a sheet that is
 * down opens it again, as does the next diagram. A wider screen has the board beside the pages and the sheet is no
 * box at all (reader.css): the side is laid out as it always was.
 */
export type DrawerPlace = "full" | "half" | "down";

const ORDER: DrawerPlace[] = ["down", "half", "full"];
const FLING = 0.5; // px per ms: faster than this, the sheet goes on to the next place the way it was flung
const MOVED = 6; // px: less is a tap
const ON_A_PHONE = "(max-width: 900px)";

/** How far the phone's bottom bar reaches into the screen (env(safe-area-inset-bottom)): a CSS value JS cannot read. */
function insetBottom(): number {
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;visibility:hidden;padding-bottom:env(safe-area-inset-bottom)";
  document.body.appendChild(probe);
  const inset = parseFloat(getComputedStyle(probe).paddingBottom) || 0;
  probe.remove();
  return inset;
}

export function BoardDrawer({ label, opened, children }: { label: string; /** Changes when another diagram is opened. */ opened: unknown; children: ReactNode }) {
  const [place, setPlace] = useState<DrawerPlace>("full");
  /** Where the sheet was last open, to go back to from down. */
  const lastOpen = useRef<Exclude<DrawerPlace, "down">>("full");
  const sheet = useRef<HTMLDivElement>(null);
  const grip = useRef<HTMLButtonElement>(null);
  /** The open sheet's own height, measured while it is open: the place "full" while it is somewhere else. */
  const fullHeight = useRef(0);
  const [drag, setDrag] = useState<{ snaps: Record<DrawerPlace, number>; to: DrawerPlace } | null>(null);

  const go = (to: DrawerPlace) => {
    if (to !== "down") lastOpen.current = to;
    setPlace(to);
  };

  // Another diagram comes up where the sheet was last open, never down out of sight.
  useEffect(() => {
    setPlace((p) => (p === "down" ? lastOpen.current : p));
  }, [opened]);

  useLayoutEffect(() => {
    const el = sheet.current;
    if (!el || place !== "full") return;
    const keep = () => { if (!el.style.height) fullHeight.current = el.getBoundingClientRect().height; };
    keep();
    const watch = new ResizeObserver(keep);
    watch.observe(el);
    return () => watch.disconnect();
  }, [place]);

  /** Each place's height, as the sheet is now: down is the grip and the phone's bottom bar. */
  const snapsNow = (): Record<DrawerPlace, number> => {
    const screen = window.innerHeight;
    const full = Math.min(fullHeight.current || screen * 0.82, screen * 0.82);
    const down = (grip.current?.offsetHeight ?? 28) + insetBottom();
    return { full, half: Math.min(screen * 0.5, full), down };
  };

  const press = (start: React.PointerEvent<HTMLDivElement>) => {
    if (start.button > 0 || !matchMedia(ON_A_PHONE).matches) return;
    const target = start.target as Element;
    const onGrip = !!grip.current?.contains(target);
    // The head drags too, but its buttons stay buttons.
    if (!onGrip && !(target.closest(".rd-side-head") && !target.closest("button, a, input, select, textarea"))) return;
    const el = sheet.current;
    if (!el) return;
    // Held from the start: a drag up leaves the drawer at once, and its moves must still come here.
    el.setPointerCapture(start.pointerId);
    const startY = start.clientY, startH = el.getBoundingClientRect().height;
    const snaps = snapsNow();
    let moved = false, to: DrawerPlace = place, lastY = startY, lastT = start.timeStamp, speed = 0;
    const nearest = (h: number) => ORDER.reduce((a, b) => (Math.abs(snaps[b] - h) < Math.abs(snaps[a] - h) ? b : a));
    const move = (e: PointerEvent) => {
      if (!moved) {
        if (Math.abs(e.clientY - startY) < MOVED) return;
        moved = true;
        el.classList.add("rd-drawer-dragging");
        setDrag({ snaps, to });
      }
      e.preventDefault();
      const h = Math.max(snaps.down, Math.min(snaps.full, startH + startY - e.clientY));
      el.style.height = `${h}px`;
      speed = (lastY - e.clientY) / Math.max(1, e.timeStamp - lastT); // up is positive
      lastY = e.clientY;
      lastT = e.timeStamp;
      let next = nearest(h);
      if (Math.abs(speed) > FLING) {
        const ahead = ORDER.filter((p) => (speed > 0 ? snaps[p] > h + 1 : snaps[p] < h - 1));
        next = (speed > 0 ? ahead[0] : ahead.at(-1)) ?? next;
      }
      if (next !== to) { to = next; setDrag({ snaps, to }); }
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      // A tap: on the grip of a drawer that is down, it opens again.
      if (!moved) { if (onGrip && place === "down") go(lastOpen.current); return; }
      setDrag(null);
      // From where it was let go to its place; then its height is its place's own again (reader.css).
      el.classList.remove("rd-drawer-dragging");
      el.style.height = `${snaps[to]}px`;
      let cleared = false;
      const done = () => { if (cleared) return; cleared = true; el.style.height = ""; el.removeEventListener("transitionend", done); };
      el.addEventListener("transitionend", done);
      setTimeout(done, 400);
      go(to);
    };
    el.addEventListener("pointermove", move, { passive: false });
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  const key = (e: React.KeyboardEvent) => {
    const i = ORDER.indexOf(place);
    if (e.key === "ArrowUp" && i < 2) { e.preventDefault(); go(ORDER[i + 1]); }
    if (e.key === "ArrowDown" && i > 0) { e.preventDefault(); go(ORDER[i - 1]); }
  };

  return (
    <>
      <div ref={sheet} className="rd-drawer" data-sheet={place} onPointerDown={press}>
        <button ref={grip} type="button" className="rd-drawer-grip" aria-label={label} title={label} aria-expanded={place !== "down"}
          onKeyDown={key} onClick={(e) => { if (e.detail === 0 && place === "down") go(lastOpen.current); }} data-testid="read-drawer-grip">
          <span aria-hidden />
        </button>
        <aside className="rd-side" data-testid="read-board-panel">{children}</aside>
      </div>
      {drag && (
        <div className="rd-snaps" aria-hidden>
          {ORDER.map((p) => (
            <div key={p} className={`rd-snap ${p === drag.to ? "on" : ""}`} style={{ top: `${window.innerHeight - drag.snaps[p]}px` }} />
          ))}
        </div>
      )}
    </>
  );
}
