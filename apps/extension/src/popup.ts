/**
 * Popup flow: opening the popup captures the visible tab (activeTab
 * permission, granted by the click itself), runs fenshot recognition
 * locally, and offers the read position for analysis. When the auto
 * read misses (busy page, multiple boards, blocked capture), the
 * popup never dead-ends: the user can drag a box around the board on
 * the captured page, upload an image, or paste a screenshot. All of
 * it stays on the device; no persistent content scripts, no host
 * permissions (except the opt-in Kibitzo button, see site-access.ts).
 *
 * In parallel with the screenshot, the popup reads the page's text
 * (one-shot chrome.scripting call, also covered by activeTab) and looks
 * for whole games written as move lists; see pgn.ts. Any game found is
 * offered next to the position, or on its own when no board was read.
 *
 * All rendering uses DOM construction, never innerHTML, so the AMO
 * linter and reviewers have nothing to question.
 */

import { applyDocumentLanguage, t } from "./i18n";
import { Chess } from "chess.js";
import {
  createRecognizer,
  flipPlacement,
  resolveOrientation,
  placementToFen,
  type BoardScanResult,
} from "@scoriiu/fenshot";
import { collectBoardSides, sideOfBoard, type PageBoard, type Side } from "./board-side";
import { pieceElement } from "./pieces";
import { disableSiteButton, enableSiteButton, siteButtonGranted, syncSiteButton } from "./site-access";
import {
  collectPageText,
  scanGames,
  lichessGameUrl,
  coachessGameUrl,
  coachessPositionUrl,
  type FoundGame,
} from "./pgn";
import { detectStore, ratingAskPending, recordSuccessfulRead, settleRatingAsk, STORE_URLS } from "./rating";
import ortMjsUrl from "./ort/ort-wasm-simd-threaded.mjs?url";
import ortWasmUrl from "./ort/ort-wasm-simd-threaded.wasm?url";
import modelUrl from "../../../packages/fenshot/model/chess-tiles-v2.onnx?url";
import printModelUrl from "../../../packages/fenshot/model/chess-tiles-print-v1.onnx?url";

const app = document.getElementById("app")!;
applyDocumentLanguage(document);
const isMac = navigator.platform.toUpperCase().includes("MAC");
const pasteKey = isMac ? "\u2318V" : "Ctrl+V";

type ScanOrigin = "page" | "area" | "image";

interface ResultState {
  scan: BoardScanResult;
  placement: string;
  flipped: boolean;
  turn: "w" | "b";
  origin: ScanOrigin;
}

let pageBitmap: ImageBitmap | null = null;
/** Boards the page describes itself, with the side at the bottom. */
let pageBoards: Promise<PageBoard[]> = Promise.resolve([]);
let pageGames: FoundGame[] = [];
/** Games on the page fenshot cannot import (Chess960 / other variants). */
let pageUnsupported = 0;
let lastResult: ResultState | null = null;
/** Re-renders the screen currently shown, if it is one that lists games. */
let refreshScreen: (() => void) | null = null;
let recognizer: ReturnType<typeof createRecognizer> | null = null;

function getRecognizer() {
  if (!recognizer) {
    recognizer = createRecognizer({
      modelUrl,
      printModelUrl,
      wasmPaths: { mjs: ortMjsUrl, wasm: ortWasmUrl },
    });
  }
  return recognizer;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function link(href: string, className: string, text: string): HTMLAnchorElement {
  const a = el("a", className, text);
  a.href = href;
  a.target = "_blank";
  a.rel = "noreferrer";
  return a;
}

function render(...content: HTMLElement[]) {
  const wrap = el("div", "wrap");
  const brand = el("div", "brand");
  brand.append(el("span", "name", "fenshot"), el("span", "tag", t("tagline")));
  const pill = siteButtonPill();
  const footer = el("div", "footer");
  if (lastResult && ratingAskPending(window.localStorage)) {
    // The one-time rating ask takes the footer line (same height, no
    // new row: the popup is capped at 600px and the two-card layout
    // sits a few px under it). Only on a result screen.
    footer.append(ratingAskEl(footer));
  } else {
    footer.append(`${t("footerLocal")} \u00b7 `, link("https://github.com/scoriiu/fenshot", "", t("openSource")), ` \u00b7 v${chrome.runtime.getManifest().version}`);
  }
  if (document.body.classList.contains("two")) {
    // Wide layout: the footer line fits in the brand row, which buys
    // the height for a source line under each card title.
    footer.classList.add("inline");
    brand.append(footer);
    wrap.append(brand, ...content);
  } else {
    wrap.append(brand, ...content, footer);
  }
  // Always the last item of the brand row: its right end, never between
  // the name and the inline footer.
  brand.append(pill);
  app.replaceChildren(wrap);
}

/**
 * The opt-in Kibitzo button on chess.com and Lichess (site-access.ts), as
 * a pill in the brand row: the popup is capped at 600px tall, so it takes
 * no height. It speaks up on those two sites while off. Painted once the
 * browser says whether access is granted, so it never flashes a wrong state.
 */
let siteButtonOn: boolean | null = null;
const onGameSite = chrome.tabs
  .query({ active: true, currentWindow: true })
  .then(([tab]) => /^https:\/\/(www\.chess\.com|lichess\.org)\//.test(tab?.url ?? ""))
  .catch(() => false);

function siteButtonPill(): HTMLElement {
  const pill = el("button", "site-pill");
  pill.hidden = true;
  const paint = async (on: boolean) => {
    siteButtonOn = on;
    const here = await onGameSite;
    pill.className = `site-pill ${on ? "on" : here ? "invite" : "off"}`;
    pill.textContent = on ? t("pillOn") : t("pillOff");
    const tip = on
      ? t("pillOnTip")
      : t("pillOffTip");
    pill.dataset.tip = tip;
    pill.setAttribute("aria-label", tip);
    pill.hidden = false;
    pill.disabled = false;
  };
  pill.addEventListener("click", async () => {
    pill.disabled = true;
    if (siteButtonOn) await disableSiteButton();
    else await enableSiteButton();
    await paint(await siteButtonGranted());
  });
  void (siteButtonOn === null ? syncSiteButton() : Promise.resolve(siteButtonOn)).then(paint, () => pill.remove());
  return pill;
}

/** Card header: title, one plain sentence saying where the content came from, optional controls. */
function cardHead(title: string, source: string | HTMLElement, ...controls: HTMLElement[]): HTMLElement {
  const head = el("div", "card-head");
  const row = el("div", "card-row");
  row.append(el("span", "card-title", title), ...controls);
  head.append(row, typeof source === "string" ? el("div", "card-sub", source) : source);
  return head;
}

/** A read the user should double-check. `short` fits the one-line card
 *  header in the two-card layout; `full` is the sentence shown as a
 *  block in the single-card layout and as the header's tooltip. */
interface ReadWarning {
  short: string;
  full: string;
}

/** In the two-card layout the cards are aligned row for row inside a
 *  popup Chrome caps at 600px tall, so a warning block in one card
 *  pushed the popup over the cap and made it scroll (CI on Linux,
 *  2026-09-28: 657px). The warning takes the header's fixed-height
 *  source line instead, which is where "can I trust this card" belongs. */
function warningLine(w: ReadWarning): HTMLElement {
  const line = el("div", "caption warn", w.short);
  line.title = w.full;
  line.setAttribute("role", "status");
  return line;
}

function warningSub(w: ReadWarning): HTMLElement {
  const sub = el("div", "card-sub warn", w.short);
  sub.title = w.full;
  return sub;
}

const POSITION_SOURCE: Record<ScanOrigin, string> = {
  page: t("srcPage"),
  area: t("srcArea"),
  image: t("srcImage"),
};

/**
 * Two sources, two cards. The position read from the screenshot and
 * the game read from the page's move list are different things, and
 * a user should never wonder which is which: each card says where it
 came from. Side by side when both exist (no scrolling, same board
 * size in both), single column otherwise, which is the 0.3 layout.
 */
function renderScreen(position: HTMLElement[], origin: ScanOrigin | null, warning: ReadWarning | null = null) {
  const game = gamesEl();
  if (!game) {
    document.body.classList.remove("two");
    // A warning takes the FEN's line under the board, in its short form (the full sentence on hover): a block of its
    // own made the screen 621px, over Chrome's 600px cap, and hid the last rows (founder 2026-12-11). The FEN stays a
    // click away (Copy FEN).
    render(...(warning ? position.map((e) => (e.classList.contains("fen") ? warningLine(warning) : e)) : position));
    return;
  }
  document.body.classList.add("two");
  const cols = el("div", "cols");
  // Both cards stretch to the same height; the hub (no position read)
  // has less content, so its body is centred in the free space.
  const left = el("section", origin ? "card" : "card hub");
  const body = el("div", "card-body");
  body.append(...position);
  const source = origin ? POSITION_SOURCE[origin] : t("srcNothing");
  left.append(cardHead(t("position"), warning ? warningSub(warning) : source), body);
  cols.append(left, game);
  render(cols);
}

/** Which game is shown and at which ply; survives screen re-renders. */
const gameView = { index: 0, ply: -1 };
const placementCache = new WeakMap<FoundGame, string[]>();

/** Board placement after each ply, index 0 = start position. Replayed once per game. */
function placements(game: FoundGame): string[] {
  let cached = placementCache.get(game);
  if (!cached) {
    const chess = new Chess(game.startFen);
    cached = [chess.fen().split(" ")[0]];
    for (const m of game.moves) {
      chess.move(m);
      cached.push(chess.fen().split(" ")[0]);
    }
    placementCache.set(game, cached);
  }
  return cached;
}

/**
 * Games found in the page text: a pager (when several), a small board
 * the user can step through to confirm it is the right game, and the
 * same three actions for every game. Returns null when there is
 * nothing to show so callers can append conditionally.
 */
function gamesEl(): HTMLElement | null {
  const n = pageGames.length;
  if (n === 0) {
    // Nothing importable, but say so when there is a game that fenshot
    // cannot replay: silence would look like a failure to read the page.
    if (pageUnsupported === 0) return null;
    const note = el("section", "card games");
    note.append(cardHead(t("game"), t("gameSource")));
    note.append(
      el(
        "p",
        "games-note",
        t("variantGame"),
      ),
    );
    return note;
  }
  const box = el("section", "card games");
  // The board read tells us which side the page shows at the bottom;
  // the game is shown and opened from the same point of view.
  const povBlack = !!lastResult && lastResult.origin === "page" && lastResult.flipped;

  const draw = () => {
    gameView.index = Math.min(Math.max(gameView.index, 0), n - 1);
    const game = pageGames[gameView.index];
    const plies = placements(game);
    if (gameView.ply < 0 || gameView.ply >= plies.length) gameView.ply = plies.length - 1;
    const ply = gameView.ply;

    const controls: HTMLElement[] = [];
    if (n > 1) {
      const pager = el("div", "pager");
      pager.append(el("span", "pager-count", t("pagerCount", String(gameView.index + 1), String(n))));
      const prev = el("button", "nav", "\u2039");
      prev.title = t("prevGame");
      prev.disabled = gameView.index === 0;
      prev.addEventListener("click", () => {
        gameView.index -= 1;
        gameView.ply = -1;
        draw();
      });
      const next = el("button", "nav", "\u203a");
      next.title = t("nextGame");
      next.disabled = gameView.index === n - 1;
      next.addEventListener("click", () => {
        gameView.index += 1;
        gameView.ply = -1;
        draw();
      });
      pager.append(prev, next);
      controls.push(pager);
    }
    const head = cardHead(
      t("game"),
      n === 1 ? t("gameSource") : t("gameSourceMany"),
      ...controls,
    );

    const board = boardEl(plies[ply], povBlack);
    board.classList.add("mini");

    const moveRow = el("div", "moves");
    const go = (to: number) => {
      gameView.ply = Math.min(Math.max(to, 0), plies.length - 1);
      draw();
    };
    const navBtn = (label: string, title: string, to: number, disabled: boolean) => {
      const b = el("button", "nav", label);
      b.title = title;
      b.disabled = disabled;
      b.addEventListener("click", () => go(to));
      return b;
    };
    // The current move pair, "9. g3 Bh3", with the move the board shows
    // highlighted; at the start the first pair is shown, nothing lit.
    // Numbering follows the starting position (a study may begin at
    // move 23 with Black to move).
    const f = (game.startFen ?? "").split(" ");
    const n0 = parseInt(f[5], 10) || 1;
    const shift = f[1] === "b" ? 1 : 0; // half-move index as if White had started
    const cur = Math.max(ply, 1) - 1 + shift;
    const pair = Math.floor(cur / 2);
    const whiteIdx = pair * 2 - shift; // index into game.moves, may be -1 for a Black-first game
    const counter = el("span", "move-counter");
    counter.append(el("span", "num", `${n0 + pair}.${whiteIdx < 0 ? ".." : ""}`));
    for (const i of [whiteIdx, whiteIdx + 1]) {
      if (i < 0 || i >= game.moves.length) continue;
      const m = el("span", i === ply - 1 ? "san active" : "san", game.moves[i]);
      counter.append(m);
    }
    moveRow.append(
      navBtn("\u23ee", t("navStart"), 0, ply === 0),
      navBtn("\u25c0", t("navPrev"), ply - 1, ply === 0),
      counter,
      navBtn("\u25b6", t("navNext"), ply + 1, ply === plies.length - 1),
      navBtn("\u23ed", t("navEnd"), plies.length - 1, ply === plies.length - 1),
    );

    // Same button layout as the position card: primary across, two below.
    const actions = el("div", "actions game-actions");
    actions.append(
      link(coachessGameUrl(game, povBlack), "btn primary", t("analyzeKibitzo")),
      link(lichessGameUrl(game), "btn", "Lichess"),
    );
    const copy = el("button", "btn", t("copyPgn"));
    copy.addEventListener("click", async () => {
      await navigator.clipboard.writeText(game.pgn);
      copy.textContent = t("copied");
      setTimeout(() => (copy.textContent = t("copyPgn")), 1500);
    });
    actions.append(copy);

    // Label under the stepper, not above the board: both cards' boards
    // sit at the same height side by side.
    box.replaceChildren(head, board, moveRow, el("div", "caption game-label", game.label), actions);
  };
  draw();
  return box;
}

// Arrow keys step through the game shown, when one is on screen.
window.addEventListener("keydown", (e) => {
  if (!document.querySelector(".games") || pageGames.length === 0) return;
  const plies = placements(pageGames[gameView.index]).length;
  const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, Home: -plies, End: plies };
  if (!(e.key in step)) return;
  e.preventDefault();
  gameView.ply = Math.min(Math.max(gameView.ply + step[e.key], 0), plies - 1);
  refreshScreen?.();
});

function renderMessage(title: string, hint: string, spinner = false) {
  const state = el("div", "state");
  if (spinner) state.append(el("div", "spinner"));
  state.append(el("p", undefined, title), el("p", "hint", hint));
  render(state);
}

/**
 * The recovery hub. Whatever went wrong, the user always sees the
 * concrete ways forward, each one a single gesture. This screen IS
 * the onboarding: nobody needs a manual when the failure state lists
 * every capability.
 */
function renderHub(title: string, hint?: string) {
  refreshScreen = () => renderHub(title, hint);
  document.body.classList.remove("wide");
  const state = el("div", "state compact");
  state.append(el("p", undefined, title));
  if (hint) state.append(el("p", "hint", hint));

  const paths = el("div", "paths");
  if (pageBitmap) {
    const areaBtn = el("button", "btn primary", t("selectBoard"));
    areaBtn.addEventListener("click", () => renderCrop());
    paths.append(areaBtn);
  }
  const uploadBtn = el("button", "btn", t("uploadImage"));
  uploadBtn.addEventListener("click", () => fileInput.click());
  paths.append(uploadBtn);

  const pasteHint = el("p", "paste-hint", t("pasteHint", pasteKey));
  renderScreen([state, paths, pasteHint], null);
}

/**
 * Which way the board faces. On a whole-page read, a page that says so
 * itself (chess.com, Lichess) is believed over the pawn rule, which fails
 * in endgames; everywhere else the pawn rule decides as before.
 */
async function orient(result: BoardScanResult, origin: ScanOrigin): Promise<{ placement: string; orientation: Side }> {
  const fromPawns = resolveOrientation(result.placement);
  if (origin !== "page" || !result.frame) return fromPawns;
  const { width, height } = result.frame;
  const c = result.corners;
  const side = sideOfBoard({ x0: c.x0 / width, y0: c.y0 / height, x1: c.x1 / width, y1: c.y1 / height }, await pageBoards);
  if (!side) return fromPawns;
  return { placement: side === "black" ? flipPlacement(result.placement) : result.placement, orientation: side };
}

async function scanBlob(blob: Blob, origin: ScanOrigin) {
  renderMessage(t("readingPosition"), t("runsOnDevice"), true);
  try {
    const result = await getRecognizer().recognize(blob);
    // An automatic whole-page scan with an implausible read (no kings)
    // is a detector false positive on page UI, not a board. Explicit
    // origins (area, upload, paste) still render: the user asserted a
    // board is there, and the legality warning covers the rest.
    if (!result || (origin === "page" && !result.plausible)) {
      if (origin === "page") {
        renderHub(t("noBoardPage"), t("hintSelectBelow"));
      } else if (origin === "area") {
        renderHub(t("noBoardSelection"), t("hintTighter"));
      } else {
        renderHub(t("noBoardImage"), t("hintClearer"));
      }
      return;
    }
    const oriented = await orient(result, origin);
    renderResult({
      scan: result,
      placement: oriented.placement,
      flipped: oriented.orientation === "black",
      turn: "w",
      origin,
    });
  } catch (err) {
    console.error(err);
    renderHub(t("somethingWrong"), t("hintAnotherWay"));
  }
}

/** A board cut in two: the lower half has the colour of the side at the bottom. */
function bottomSideIcon(blackAtBottom: boolean): SVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("aria-hidden", "true");
  const half = (y: number, black: boolean) => {
    const r = document.createElementNS(NS, "rect");
    r.setAttribute("x", "1.5");
    r.setAttribute("y", String(y));
    r.setAttribute("width", "13");
    r.setAttribute("height", "6.5");
    r.setAttribute("fill", black ? "#0b1220" : "#e2e8f0");
    r.setAttribute("stroke", "#94a3b8");
    r.setAttribute("stroke-width", "1");
    return r;
  };
  svg.append(half(1.5, !blackAtBottom), half(8, blackAtBottom));
  return svg;
}

function boardEl(placement: string, flipped: boolean): HTMLElement {
  const ranks = placement.split("/").map((row) =>
    row.replace(/\d/g, (d) => "1".repeat(parseInt(d, 10))),
  );
  const board = el("div", "board");
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const rank = flipped ? 7 - r : r;
      const file = flipped ? 7 - f : f;
      const piece = ranks[rank][file];
      const light = (rank + file) % 2 === 0;
      const sq = el("div", `sq ${light ? "light" : "dark"}`);
      if (piece !== "1") {
        const svg = pieceElement(piece);
        if (svg) sq.append(svg);
      }
      // Coordinates inside the squares of the left column and the bottom
      // row: which way the board faces is then plain to see.
      if (f === 0) sq.append(el("span", "coord rank", String(8 - rank)));
      if (r === 7) sq.append(el("span", "coord file", "abcdefgh"[file]));
      board.append(sq);
    }
  }
  return board;
}

function renderResult(state: ResultState) {
  if (lastResult !== state && state.scan.reliable) recordSuccessfulRead(window.localStorage);
  lastResult = state;
  refreshScreen = () => renderResult(state);
  document.body.classList.remove("wide");
  const fen = placementToFen(state.placement, state.turn);
  let legalityWarning: string | null = null;
  try {
    new Chess(fen);
  } catch {
    legalityWarning = t("legalityWarning");
  }
  const reliabilityWarning: ReadWarning | null = state.scan.reliable
    ? null
    : {
        short: t("hardShort"),
        full: t("hardFull"),
      };
  const warning: ReadWarning | null =
    reliabilityWarning ?? (legalityWarning ? { short: t("notLegalShort"), full: legalityWarning } : null);

  const lichessFen = fen.replaceAll(" ", "_");
  const analysisUrl = legalityWarning
    ? `https://lichess.org/editor/${lichessFen}`
    : `https://lichess.org/analysis/standard/${lichessFen}`;
  const coachessUrl = coachessPositionUrl(fen, state.flipped);

  const content: HTMLElement[] = [boardEl(state.placement, state.flipped)];

  const turnRow = el("div", "turn");
  turnRow.append(el("span", "label", t("toMove")));
  const whiteBtn = el("button", state.turn === "w" ? "active" : "", t("white"));
  whiteBtn.addEventListener("click", () => renderResult({ ...state, turn: "w" }));
  const blackBtn = el("button", state.turn === "b" ? "active" : "", t("black"));
  blackBtn.addEventListener("click", () => renderResult({ ...state, turn: "b" }));
  turnRow.append(whiteBtn, blackBtn);

  // Which side the image shows at the bottom. Read from the page where
  // the page says (chess.com, Lichess), guessed from the pawns elsewhere,
  // and that guess fails in endgames: the user can say. The board keeps
  // looking like the image, the position turns around. One small button
  // in the same row: a popup is capped at 600px tall and has no row to spare.
  const sideBtn = el("button", "side");
  const sideName = `${t("atBottom")}: ${t(state.flipped ? "black" : "white")}`;
  sideBtn.title = sideName;
  sideBtn.setAttribute("aria-label", sideName);
  sideBtn.append(bottomSideIcon(state.flipped));
  sideBtn.addEventListener("click", () =>
    renderResult({ ...state, placement: flipPlacement(state.placement), flipped: !state.flipped }),
  );
  turnRow.append(sideBtn);
  content.push(turnRow);
  const fenLine = el("div", "caption fen", fen);
  fenLine.title = fen;
  content.push(fenLine);

  // Kibitzo (formerly Coachess) is the primary destination. An illegal read still goes to
  // the Lichess editor first, since that is where squares get fixed.
  const actions = el("div", "actions");
  if (legalityWarning) {
    actions.append(link(analysisUrl, "btn primary", t("fixInEditor")), link(coachessUrl, "btn", "Kibitzo"));
  } else {
    actions.append(link(coachessUrl, "btn primary", t("analyzeKibitzo")), link(analysisUrl, "btn", "Lichess"));
  }
  const copyBtn = el("button", "btn", t("copyFen"));
  copyBtn.addEventListener("click", async () => {
    await navigator.clipboard.writeText(fen);
    copyBtn.textContent = t("copied");
    setTimeout(() => (copyBtn.textContent = t("copyFen")), 1500);
  });
  actions.append(copyBtn);
  content.push(actions);

  if (pageBitmap && state.origin !== "image") {
    const rescan = el("div", "rescan");
    const fix = el("button", "linkish", t("wrongBoard"));
    fix.addEventListener("click", () => renderCrop());
    rescan.append(fix);
    content.push(rescan);
  }

  renderScreen(content, state.origin, warning);
}

/** One line, once, in the footer: "Useful? A rating helps other players find it." See rating.ts. */
function ratingAskEl(footer: HTMLElement): HTMLElement {
  const row = el("span", "rating-ask");
  const restore = () => {
    settleRatingAsk(window.localStorage);
    footer.replaceChildren(`${t("footerLocal")} \u00b7 `, link("https://github.com/scoriiu/fenshot", "", t("openSource")));
  };
  row.append(el("span", "", `${t("useful")} `));
  const yes = link(STORE_URLS[detectStore(navigator.userAgent)], "linkish strong", t("rateIt"));
  yes.addEventListener("click", restore);
  const no = el("button", "linkish", t("notNow"));
  no.addEventListener("click", restore);
  row.append(yes, " \u00b7 ", no);
  return row;
}

function renderCrop() {
  const bitmap = pageBitmap;
  if (!bitmap) return;
  refreshScreen = null; // never yank the user out of a drag
  document.body.classList.remove("two");
  document.body.classList.add("wide");

  const maxW = 600;
  const maxH = 420;
  const scale = Math.min(maxW / bitmap.width, maxH / bitmap.height);
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);

  const stage = el("div", "crop-stage");
  stage.style.width = `${w}px`;
  stage.style.height = `${h}px`;
  const canvas = el("canvas", "crop-canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, w, h);
  const sel = el("div", "crop-sel");
  sel.style.display = "none";
  stage.append(canvas, sel);

  const bar = el("div", "crop-bar");
  bar.append(el("span", "hint", t("dragBox")));
  const cancel = el("button", "btn small", t("cancel"));
  cancel.addEventListener("click", () => {
    document.body.classList.remove("wide");
    if (lastResult) renderResult(lastResult);
    else renderHub(t("noBoardPage"), t("hintSelectBelow"));
  });
  bar.append(cancel);

  let sx = 0;
  let sy = 0;
  let dragging = false;
  const rect = { x: 0, y: 0, w: 0, h: 0 };

  const pos = (e: PointerEvent) => {
    const r = stage.getBoundingClientRect();
    return {
      x: Math.min(Math.max(e.clientX - r.left, 0), w),
      y: Math.min(Math.max(e.clientY - r.top, 0), h),
    };
  };
  const update = (p: { x: number; y: number }) => {
    rect.x = Math.min(sx, p.x);
    rect.y = Math.min(sy, p.y);
    rect.w = Math.abs(p.x - sx);
    rect.h = Math.abs(p.y - sy);
    sel.style.display = "block";
    sel.style.left = `${rect.x}px`;
    sel.style.top = `${rect.y}px`;
    sel.style.width = `${rect.w}px`;
    sel.style.height = `${rect.h}px`;
  };

  stage.addEventListener("pointerdown", (e) => {
    dragging = true;
    const p = pos(e);
    sx = p.x;
    sy = p.y;
    stage.setPointerCapture(e.pointerId);
    update(p);
  });
  stage.addEventListener("pointermove", (e) => {
    if (dragging) update(pos(e));
  });
  stage.addEventListener("pointerup", () => {
    dragging = false;
    if (rect.w < 16 || rect.h < 16) return;
    document.body.classList.remove("wide");
    const crop = document.createElement("canvas");
    crop.width = Math.max(1, Math.round(rect.w / scale));
    crop.height = Math.max(1, Math.round(rect.h / scale));
    crop.getContext("2d")!.drawImage(
      bitmap,
      rect.x / scale,
      rect.y / scale,
      rect.w / scale,
      rect.h / scale,
      0,
      0,
      crop.width,
      crop.height,
    );
    crop.toBlob((b) => {
      if (b) void scanBlob(b, "area");
    }, "image/png");
  });

  render(stage, bar);
}

const fileInput = (() => {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.style.display = "none";
  input.addEventListener("change", () => {
    const f = input.files?.[0];
    if (f) void scanBlob(f, "image");
    input.value = "";
  });
  document.body.append(input);
  return input;
})();

window.addEventListener("paste", (e) => {
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith("image/")) {
      const f = item.getAsFile();
      if (f) {
        e.preventDefault();
        void scanBlob(f, "image");
      }
      return;
    }
  }
});

window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  const f = e.dataTransfer?.files?.[0];
  if (f && f.type.startsWith("image/")) void scanBlob(f, "image");
});

async function captureTab(): Promise<Blob> {
  const dataUrl = await chrome.tabs.captureVisibleTab({ format: "png" });
  const res = await fetch(dataUrl);
  return res.blob();
}

/**
 * Read the page text and look for games. Best effort: browser-internal
 * pages, store pages and PDFs refuse injection, and that is fine; the
 * screenshot path does not depend on this in any way.
 */
async function findPageGames(): Promise<{ games: FoundGame[]; unsupported: number }> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return { games: [], unsupported: 0 };
    const frames = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectPageText });
    const texts = frames.flatMap((f) => (f.result as string[] | undefined) ?? []);
    return scanGames(texts);
  } catch (err) {
    console.warn("game scan skipped", err);
    return { games: [], unsupported: 0 };
  }
}

/** Boards the page describes itself. Best effort, like the game scan. */
async function findPageBoards(): Promise<PageBoard[]> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return [];
    const frames = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectBoardSides });
    return frames.flatMap((f) => (f.result as PageBoard[] | undefined) ?? []);
  } catch (err) {
    console.warn("board side scan skipped", err);
    return [];
  }
}

async function main() {
  renderMessage(t("readingBoardPage"), t("runsOnDevice"), true);
  // Asked before the capture so both describe the same moment of the page.
  pageBoards = findPageBoards();
  // Game scan runs alongside the screenshot. If it lands after the
  // board result is already on screen, that screen is refreshed so the
  // games appear; if it lands first, the next render picks them up.
  void findPageGames().then(({ games, unsupported }) => {
    pageGames = games;
    pageUnsupported = unsupported;
    if (games.length || unsupported) refreshScreen?.();
  });
  let blob: Blob;
  try {
    blob = await captureTab();
    pageBitmap = await createImageBitmap(blob);
  } catch (err) {
    console.error(err);
    renderHub(t("pageBlocks"), t("hintUploadPaste", pasteKey));
    return;
  }
  void scanBlob(blob, "page");
}

void main();
