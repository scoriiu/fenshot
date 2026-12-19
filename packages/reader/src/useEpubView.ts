import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Epub } from "./epub";
import { buildPart, type Figure } from "./epubDom";
import type { Box } from "./protocol";

/**
 * An EPUB's column: the whole book as one flowing page of text (its parts in order), the part being read and how
 * far into it, the size of its letters, and the ways to move: to a part, to a place in it, to a diagram. A picture
 * is taken out of the zip only when it comes near the screen. The column is made once, outside React, and kept:
 * a book of 150 parts is not drawn again for every diagram found.
 */
const SIZES = [80, 90, 100, 110, 125, 140, 160, 180];
const FIT = SIZES.indexOf(100);
const SIZE_KEY = "fenshot-read-epub-size";
/** A picture smaller than this on its shortest side is not a diagram (useEpubDiagrams reads none like it). */
export const LEAST_SIDE = 96;
/** Pictures this far below and above the screen are loaded before they come into it. */
const AHEAD = "1200px 0px";

function storedSize(): number {
  try {
    const kept = SIZES.indexOf(Number(localStorage.getItem(SIZE_KEY)));
    return kept >= 0 ? kept : FIT;
  } catch {
    return FIT;
  }
}

export function useEpubView(epub: Epub, start: { page: number; at?: number }) {
  const pane = useRef<HTMLDivElement>(null);
  const built = useMemo(() => epub.parts.map((p) => buildPart(epub, p, document)), [epub]);
  const figures = useMemo<Figure[][]>(() => built.map((b) => b.figures), [built]);
  const [part, setPart] = useState(Math.min(Math.max(1, start.page), epub.parts.length));
  const [size, setSize] = useState(storedSize);
  const where = useRef({ part, at: start.at ?? 0 });
  const [at, setAt] = useState(start.at ?? 0);

  /** The part at the top of the screen, and how far into it the screen's top is (0..1). */
  const placeNow = useCallback(() => {
    const el = pane.current;
    if (!el) return null;
    const top = el.getBoundingClientRect().top + 8;
    for (const b of built) {
      const r = b.el.getBoundingClientRect();
      if (r.bottom > top) return { part: Number(b.el.dataset.part), at: r.height > 0 ? Math.min(1, Math.max(0, (top - r.top) / r.height)) : 0 };
    }
    return null;
  }, [built]);
  const goToPlace = useCallback((n: number, into: number) => {
    const el = pane.current, b = built[n - 1];
    if (!el || !b) return;
    el.scrollTop += b.el.getBoundingClientRect().top + into * b.el.offsetHeight - el.getBoundingClientRect().top - 8;
  }, [built]);

  useLayoutEffect(() => {
    const el = pane.current;
    if (!el) return;
    const book = document.createElement("div");
    book.className = "rd-ep-book";
    book.append(...built.map((b) => b.el));
    el.append(book);
    goToPlace(where.current.part, where.current.at);
    return () => book.remove();
  }, [built, goToPlace]);

  // Pictures near the screen are loaded; the rest wait. Their space is kept by the size the book gives them, if any.
  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    const watcher = new IntersectionObserver((seen) => {
      for (const s of seen) {
        if (!s.isIntersecting) continue;
        const img = s.target as HTMLImageElement, url = img.dataset.path && epub.url(img.dataset.path);
        // A piece set in a line of text, or an ornament, is no diagram: it is not offered as one.
        img.onload = () => { if (Math.min(img.naturalWidth, img.naturalHeight) < LEAST_SIDE) img.parentElement?.classList.add("rd-ep-small"); };
        if (url) img.src = url;
        watcher.unobserve(img);
      }
    }, { root: el, rootMargin: AHEAD });
    for (const list of figures) for (const f of list) { const img = f.el.querySelector("img"); if (img) watcher.observe(img); }
    return () => watcher.disconnect();
  }, [epub, figures]);

  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const now = placeNow();
        if (!now) return;
        where.current = now;
        setPart(now.part);
        setAt(Math.round(now.at * 100) / 100);
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => { el.removeEventListener("scroll", onScroll); cancelAnimationFrame(frame); };
  }, [placeNow]);

  /** Larger or smaller letters, the reader staying where he was; no step is back to the size the book came with. */
  const zoomBy = useCallback((step: number) => {
    const keep = placeNow();
    setSize((z) => {
      const next = step === 0 ? FIT : Math.min(SIZES.length - 1, Math.max(0, z + step));
      try { localStorage.setItem(SIZE_KEY, String(SIZES[next])); } catch { /* kept for this visit only */ }
      return next;
    });
    if (keep) requestAnimationFrame(() => goToPlace(keep.part, keep.at));
  }, [placeNow, goToPlace]);

  /** To a part of the book, or a place in it (an id the column gave it: "p<part>-<id>"). */
  const goTo = useCallback((n: number, anchor?: string) => {
    const el = pane.current;
    const target = anchor ? el?.querySelector<HTMLElement>(`#${CSS.escape(anchor)}`) : null;
    if (el && target) el.scrollTop += target.getBoundingClientRect().top - el.getBoundingClientRect().top - 8;
    else goToPlace(n, 0);
  }, [goToPlace]);

  /** A diagram brought to the middle of the screen (on a phone, under the board's sheet: to its top). */
  const goToDiagram = useCallback((n: number, d: Box & { image?: number }) => {
    const el = pane.current, figure = figures[n - 1]?.[d.image ?? 0];
    if (!el || !figure) return;
    const r = figure.el.getBoundingClientRect(), view = el.getBoundingClientRect();
    const sheet = window.matchMedia("(max-width: 900px)").matches;
    const want = sheet ? view.top + 12 + ((d.y1 - d.y0) * r.height) / 2 : view.top + el.clientHeight / 2;
    el.scrollTop += r.top + ((d.y0 + d.y1) / 2) * r.height - want;
  }, [figures]);

  return { pane, figures, part, at, goTo, goToDiagram, zoomBy, size: SIZES[size], canZoomOut: size > 0, canZoomIn: size < SIZES.length - 1 };
}
