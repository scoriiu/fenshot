import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ratioOf, type Doc } from "./pdf";
import type { Box } from "./protocol";

/**
 * The column of pages: how wide a page is drawn (the room there is, times the zoom), which pages are near the
 * screen and so are drawn, which page is being read, and the ways to move: to a page, to a diagram, larger and
 * smaller. When the pages change size (zoom, the board's edge dragged) the reader stays where he was.
 */
/** Sizes of a page, in percent of the size that fits the room. */
const ZOOMS = [50, 67, 80, 90, 100, 110, 125, 150, 175, 200];
const FIT = ZOOMS.indexOf(100);
const PAGE_MAX = 920;

export function usePages(doc: Doc, startPage: number) {
  const pages = doc.numPages;
  const pane = useRef<HTMLDivElement>(null);
  const holders = useRef(new Map<number, HTMLDivElement>());
  const [paneW, setPaneW] = useState(0);
  const [zoom, setZoom] = useState(FIT);
  const [ratio0, setRatio0] = useState(0);
  const [near, setNear] = useState<Set<number>>(new Set([startPage]));
  const [page, setPage] = useState(startPage);
  const width = Math.max(0, Math.round(Math.min(paneW - 24, PAGE_MAX) * ZOOMS[zoom] / 100));
  const laidOut = ratio0 > 0 && width > 50;

  useEffect(() => { void ratioOf(doc, 1).then(setRatio0); }, [doc]);

  /** Where the reader is (a page and how far down it), kept while the pages change size. */
  const place = useRef<{ page: number; part: number } | null>(null);
  const keepPlace = useCallback(() => {
    const el = pane.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    for (const [n, h] of holders.current) {
      const r = h.getBoundingClientRect();
      if (r.bottom > top && r.height > 0) { place.current = { page: n, part: (top - r.top) / r.height }; return; }
    }
  }, []);
  useLayoutEffect(() => {
    const el = pane.current;
    if (!el) return;
    // The pages are drawn again at a new width: once the edge of the board has come to rest, not at every step.
    let wait = 0;
    const ro = new ResizeObserver(() => { clearTimeout(wait); wait = window.setTimeout(() => { keepPlace(); setPaneW(el.clientWidth); }, 140); });
    ro.observe(el);
    setPaneW(el.clientWidth);
    return () => { ro.disconnect(); clearTimeout(wait); };
  }, [keepPlace]);
  useLayoutEffect(() => {
    const el = pane.current, at = place.current;
    place.current = null;
    const h = at && holders.current.get(at.page);
    if (el && h) el.scrollTop += h.getBoundingClientRect().top + at.part * h.offsetHeight - el.getBoundingClientRect().top;
  }, [width]);

  // Pages near the screen are drawn; the rest keep their place, empty.
  const watcher = useRef<IntersectionObserver | null>(null);
  const holder = useCallback((n: number, el: HTMLDivElement | null) => {
    const was = holders.current.get(n);
    if (was === el) return;
    if (was) watcher.current?.unobserve(was);
    if (el) { holders.current.set(n, el); watcher.current?.observe(el); } else holders.current.delete(n);
  }, []);
  useLayoutEffect(() => {
    if (!laidOut || !pane.current) return;
    const io = new IntersectionObserver((entries) => {
      setNear((old) => {
        const next = new Set(old);
        for (const e of entries) { const n = Number((e.target as HTMLElement).dataset.page); if (e.isIntersecting) next.add(n); else next.delete(n); }
        return next;
      });
    }, { root: pane.current, rootMargin: "900px 0px" });
    watcher.current = io;
    for (const el of holders.current.values()) io.observe(el);
    return () => { io.disconnect(); watcher.current = null; };
  }, [laidOut]);

  // Open on the page the reader stopped on, once the pages have their size.
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (placed.current || !laidOut) return;
    placed.current = true;
    if (startPage > 1) holders.current.get(startPage)?.scrollIntoView({ block: "start" });
  }, [laidOut, startPage]);

  // The page that holds the upper third of the screen is the one being read.
  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const line = el.getBoundingClientRect().top + el.clientHeight * 0.3;
      for (const [n, h] of holders.current) { const r = h.getBoundingClientRect(); if (r.top <= line && r.bottom > line) { setPage(n); break; } }
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(read); };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => { el.removeEventListener("scroll", onScroll); cancelAnimationFrame(frame); };
  }, []);

  const goTo = useCallback((n: number) => {
    const target = Math.min(pages, Math.max(1, Math.round(n)));
    holders.current.get(target)?.scrollIntoView({ block: "start" });
    setPage(target);
  }, [pages]);
  /** Bring a diagram, or the words found by a search, to the middle of what the reader sees of the page (its top,
   *  where a sheet covers the rest). */
  const goToDiagram = useCallback((n: number, d: Box) => {
    const el = pane.current, h = holders.current.get(n);
    if (!el || !h) return;
    const r = h.getBoundingClientRect(), view = el.getBoundingClientRect();
    const sheet = window.matchMedia("(max-width: 900px)").matches;
    const want = sheet ? view.top + 12 + ((d.y1 - d.y0) * r.height) / 2 : view.top + el.clientHeight / 2;
    el.scrollTop += r.top + ((d.y0 + d.y1) / 2) * r.height - want;
    // Zoomed in, the page is wider than its room: bring the diagram to the middle sideways too.
    if (el.scrollWidth > el.clientWidth) el.scrollLeft += r.left + ((d.x0 + d.x1) / 2) * r.width - (view.left + el.clientWidth / 2);
  }, []);
  /** A step larger or smaller; no step is back to 100%. */
  const zoomBy = useCallback((step: number) => {
    keepPlace();
    setZoom((z) => (step === 0 ? FIT : Math.min(ZOOMS.length - 1, Math.max(0, z + step))));
  }, [keepPlace]);

  return { pane, holder, pages, page, width, ratio0, laidOut, near, goTo, goToDiagram, zoomBy, zoom: ZOOMS[zoom], canZoomOut: zoom > 0, canZoomIn: zoom < ZOOMS.length - 1 };
}
