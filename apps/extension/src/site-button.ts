/**
 * "Analyze in Kibitzo" on finished chess.com and Lichess games. Registered
 * only after the user opts in (site-access.ts). It reads nothing but the
 * game's id, the player names the page shows and the board's orientation,
 * and adds a plain link; kibitzo.com fetches the game itself.
 *
 * Fair play: the button is anchored ONLY in UI the sites render after a
 * game ends (chess.com's Game Review link, Lichess's post-game row or a
 * finished game's status line), and kibitzo.com refuses unfinished games
 * as a second gate. Nothing here runs a search or shows an evaluation.
 */
import { t } from "./i18n";

const ORIGIN = (import.meta.env.VITE_KIBITZO_ORIGIN as string | undefined) || "https://kibitzo.com";
const UTM = "utm_source=fenshot&utm_medium=extension&utm_campaign=site-button";
const MARK = "data-kibitzo-button";
const LABEL = t("siteButtonLabel");
const USERNAME = /^[A-Za-z0-9_-]{2,30}$/;

/** Set while running; the stop hook lets the popup remove the button live (site-access.ts). */
type Guarded = typeof globalThis & { __kibitzoSiteButton?: boolean; __kibitzoSiteButtonStop?: () => void };

function openUrl(params: Record<string, string>): string {
  return `${ORIGIN}/coach/open?${new URLSearchParams(params).toString()}&${UTM}`;
}

const SVG_NS = "http://www.w3.org/2000/svg";
/**
 * Kibitzo's logo, the knight K (kibitzo.com's public/favicon.svg, founder 2026-12-11: the buttons on Lichess and
 * chess.com carry it), in the text's colour. Its eye is a hole (even-odd), not a mask: no id that could meet one of
 * the site's, and inline, so no site CSP can block it.
 */
const K_PATH = "M 588 543 C 619 540 666 549 695 560 C 685 574 675 590 666 606 C 677 617 688 628 699 640 C 702 643 701 652 705 659 C 729 695 752 731 776 767 C 769 779 763 794 757 808 C 740 813 721 815 703 817 C 690 796 680 783 659 771 C 654 771 649 772 644 772 C 599 774 568 744 566 700 C 538 773 601 812 647 855 C 692 896 713 940 715 1001 L 601 1001 C 584 979 559 941 544 917 L 508 865 C 486 832 466 803 463 762 C 461 733 466 711 478 684 C 500 638 535 613 581 595 C 480 605 411 715 447 810 C 474 881 519 917 498 1001 L 315 1001 C 314 985 315 963 315 947 L 315 849 L 315 548 L 415 548 L 415 638 C 461 580 513 549 588 543 z M 636 648 C 648 650 682 670 684 682 L 683 682 C 675 684 671 686 664 685 C 650 683 645 672 648 659 L 648 658 C 645 654 640 651 636 648 z";

function kibitzoMark(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "314 540 462 461");
  svg.setAttribute("width", "15");
  svg.setAttribute("height", "15");
  svg.setAttribute("aria-hidden", "true");
  // The box ends at the K's foot (y 1001), so on the baseline the K stands where the letters beside it stand.
  svg.style.cssText = "vertical-align:baseline;margin-right:.4em";
  const p = document.createElementNS(SVG_NS, "path");
  p.setAttribute("d", K_PATH);
  p.setAttribute("fill", "currentColor");
  p.setAttribute("fill-rule", "evenodd");
  svg.append(p);
  return svg;
}

/**
 * Kibitzo's primary button (kibitzo.com's ds Button, founder 2026-12-11: the button carries Kibitzo's look, it leads
 * there): a deep amber gradient, white text, a soft dark shadow. The size and font stay the site's, so it sits in
 * their row.
 */
const KIBITZO_LOOK = "background: linear-gradient(90deg, #92400e, #b45309); color: #fff; border: 0; box-shadow: 0 10px 15px -3px rgba(0, 0, 0, .3), 0 4px 6px -4px rgba(0, 0, 0, .3); text-shadow: none;";
const KIBITZO_HOVER = "background: linear-gradient(90deg, #b45309, #b85500); color: #fff;";

function linkEl(href: string): HTMLAnchorElement {
  const a = document.createElement("a");
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener";
  a.title = t("siteButtonTitle");
  const label = document.createElement("span");
  label.style.whiteSpace = "nowrap";
  label.append(kibitzoMark(), LABEL);
  a.append(label);
  return a;
}

// ── chess.com ──────────────────────────────────────────────────────────

/** Game Review only exists for finished games; its href carries the id. */
const CC_REVIEW = /\/analysis\/game\/(?:live|daily)\/(\d{4,15})/;

function chessComPlayers(): string[] {
  const tags = [...document.querySelectorAll('[data-test-element="user-tagline-username"]')]
    .map((t) => (t.textContent ?? "").trim())
    .filter((u) => USERNAME.test(u));
  if (tags.length > 0) return [...new Set(tags)].slice(0, 2);
  const m = document.title.match(/^Chess: (\S+) vs (\S+) - \d+/);
  return m ? [m[1], m[2]].filter((u) => USERNAME.test(u)) : [];
}

/**
 * Our button is Game Review's twin in shape (height, corners, font, read live from it), in Kibitzo's amber
 * (founder 2026-12-11; until then chess.com's grey secondary colours, founder 2026-10-28, so as not to compete with
 * their green Game Review). Fallbacks measured on chess.com on 2026-10-28.
 */
const CC_REVIEW_SHAPE = { borderRadius: "10px", font: '800 22px/1 "Chess Sans", sans-serif', height: 64 };

function chessComShape(review: HTMLElement) {
  const cs = getComputedStyle(review);
  const h = Math.round(review.getBoundingClientRect().height);
  return {
    borderRadius: cs.borderRadius || CC_REVIEW_SHAPE.borderRadius,
    font: cs.fontFamily ? `${cs.fontWeight} ${cs.fontSize}/1 ${cs.fontFamily}` : CC_REVIEW_SHAPE.font,
    height: h > 0 ? h : CC_REVIEW_SHAPE.height,
  };
}

function chessComButton(href: string, review: HTMLElement): HTMLElement {
  const shape = chessComShape(review);
  const host = document.createElement("div");
  host.setAttribute(MARK, "");
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = `
    :host { all: initial; display: block; }
    a { box-sizing: border-box; display: flex; align-items: center; justify-content: center; width: 100%; height: ${shape.height}px;
        border-radius: ${shape.borderRadius}; text-decoration: none; font: ${shape.font}; ${KIBITZO_LOOK} }
    a:hover { ${KIBITZO_HOVER} }
    svg { width: 1em; height: 1em; }`;
  root.append(style, linkEl(href));
  return host;
}

/**
 * Next to chess.com's Game Review BUTTON only (its button component marks
 * it with data-variant): signed-in pages also link the review from a
 * move-quality summary strip, which must not get a second button. The
 * game-over popup is left alone: it is chess.com's moment, and a button in
 * it pushed its centred content up.
 */
function placeChessCom() {
  for (const review of document.querySelectorAll<HTMLAnchorElement>('a[href*="tab=review"][data-variant]')) {
    if (review.closest('[class*="game-over-modal"]')) continue;
    const id = review.getAttribute("href")?.match(CC_REVIEW)?.[1];
    const grid = review.parentElement;
    if (!id || !grid || grid.querySelector(`:scope > [${MARK}]`)) continue;
    const players = chessComPlayers();
    if (players.length === 0) continue;
    const flipped = document.querySelector("wc-chess-board.flipped") !== null;
    const params: Record<string, string> = { site: "chesscom", id, p: players.join(",") };
    if (flipped) params.pov = "black";
    grid.append(chessComButton(openUrl(params), review));
  }
}

// ── Lichess ────────────────────────────────────────────────────────────

const LICHESS_RESERVED = /^(training|analysis|practice|streamer|tournament|broadcast|study|editor)$/;

function lichessGameId(): string | null {
  const og = document.querySelector('meta[property="og:url"]')?.getAttribute("content") ?? "";
  const fromOg = og.match(/lichess\.org\/(?:game\/)?([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:[/?#]|$)/)?.[1];
  if (fromOg && !LICHESS_RESERVED.test(fromOg)) return fromOg;
  const fromPath = location.pathname.match(/^\/(?:game\/)?([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:\/|$)/)?.[1];
  return fromPath && !LICHESS_RESERVED.test(fromPath) ? fromPath : null;
}

/** Once per page: Kibitzo's look on our Lichess buttons, over Lichess's own button styles. */
function lichessLook() {
  if (document.getElementById("kibitzo-button-look")) return;
  const style = document.createElement("style");
  style.id = "kibitzo-button-look";
  const important = (css: string) => css.replace(/;/g, " !important;");
  style.textContent = `a[${MARK}] { ${important(KIBITZO_LOOK)} border-radius: 8px !important; }
    a[${MARK}]:hover { ${important(KIBITZO_HOVER)} }`;
  document.head.append(style);
}

function lichessButton(href: string, className: string): HTMLAnchorElement {
  lichessLook();
  const a = linkEl(href);
  a.className = className;
  a.setAttribute(MARK, "");
  return a;
}

function placeLichess() {
  const id = lichessGameId();
  if (!id) return;
  const params: Record<string, string> = { site: "lichess", id };
  if (document.querySelector(".cg-wrap.orientation-black")) params.pov = "black";
  const href = openUrl(params);
  // Right after your own game: the post-game row (Rematch, Analysis board).
  const followUp = document.querySelector(".rcontrols .follow-up");
  if (followUp && !followUp.querySelector(`[${MARK}]`)) followUp.append(lichessButton(href, "fbt"));
  // A finished game's page: the side panel's game info has a status line.
  const meta = document.querySelector("main.analyse .analyse__side .game__meta");
  if (meta?.querySelector("section.status") && !meta.nextElementSibling?.hasAttribute(MARK)) {
    const a = lichessButton(href, "button button-metal");
    a.style.cssText = "display:block;margin-top:.8em;text-align:center";
    meta.after(a);
  }
}

// ── Wiring ─────────────────────────────────────────────────────────────

function start() {
  const g = globalThis as Guarded;
  if (g.__kibitzoSiteButton) return;
  g.__kibitzoSiteButton = true;
  const place = location.hostname.endsWith("lichess.org") ? placeLichess : placeChessCom;
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      place();
    });
  };
  place();
  // Both sites are single-page apps: post-game UI appears without a page
  // load. One childList observer, batched to a frame; cheap queries only.
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true });
  g.__kibitzoSiteButtonStop = () => {
    observer.disconnect();
    document.querySelectorAll(`[${MARK}]`).forEach((el) => el.remove());
    g.__kibitzoSiteButton = false;
    g.__kibitzoSiteButtonStop = undefined;
  };
}

start();
