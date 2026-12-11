// After a build: the result screen works on every kind of page.
//   npm run build && node scripts/smoke.mjs
// Serves dist/ the way the host does (a missing file is a 404, not the app),
// reads a board on the English page and on language pages at phone size, and
// fails on any request that fails, a board without pieces, an editor that
// does not edit, a page that grew wider than the screen, or a missing position. The start screen alone does
// not catch these: the board and its piece set load only with a result.
import { chromium } from "playwright";
import { serveDist } from "./smoke-lib.mjs";

const IMAGE = new URL("../../extension/tests/e2e/fixtures/lichess-endgame-black.png", import.meta.url).pathname;
const PAGES = ["/", "/de/", "/ru/", "/ar/", "/zh/"];

const { origin, close } = await serveDist();
/** Where the site sends its anonymous counts: production's. A test answers them itself, so none reaches it. */
const COUNTS = "https://kibitzo.com/api/op/**";

const browser = await chromium.launch();
/** A browser context whose pages count nothing into production (COUNTS). */
async function quietContext(options) {
  const context = await browser.newContext(options);
  await context.route(COUNTS, (route) => route.fulfill({ status: 204 }));
  return context;
}
const problems = [];
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const DESKTOP = { viewport: { width: 1280, height: 900 } };
for (const [path, screen] of [...PAGES.map((p) => [p, PHONE]), ["/de/", DESKTOP]]) {
  const width = screen.viewport.width;
  const page = await (await quietContext(screen)).newPage();
  const failed = [];
  page.on("response", (r) => {
    if (r.status() >= 400) failed.push(`${r.status()} ${r.url().replace(origin, "")}`);
  });
  page.on("pageerror", (e) => failed.push(`error ${e.message}`));
  await page.goto(origin + path);
  await page.setInputFiles("input[type=file]:not([capture])", IMAGE);
  await page.waitForSelector("code.fen", { timeout: 30000 }).catch(() => failed.push("no position shown"));
  await page.waitForTimeout(800);
  // The board is an editor: with the bin in hand, a press on a piece takes it off and the FEN follows.
  const before = await page.evaluate(() => document.querySelectorAll(".board-host .ls-piece").length);
  const fenBefore = await page.locator("code.fen").textContent().catch(() => null);
  let edited = false;
  if (before > 0) {
    await page.locator('.spares [data-tool="erase"]').first().click();
    const piece = await page.locator(".board-host .ls-piece").first().boundingBox();
    await page.mouse.click(piece.x + piece.width / 2, piece.y + piece.height / 2);
    await page.waitForTimeout(400);
    edited = (await page.locator(".board-host .ls-piece").count()) === before - 1 && (await page.locator("code.fen").textContent()) !== fenBefore;
  }
  // "Scanned position" puts back the board as it was read, and its switch is then lit.
  let reverted = false;
  if (edited) {
    const back = page.locator('[data-testid="back-to-read"]');
    await back.click();
    await page.waitForTimeout(300);
    reverted = (await page.locator("code.fen").textContent()) === fenBefore && (await back.getAttribute("aria-pressed")) === "true";
  }
  if (!reverted) failed.push("Scanned position did not put the read board back");
  // Castling: a line per colour, each with its king and two switches.
  const castling = await page.evaluate(() => [...document.querySelectorAll('[data-testid="castling"] .castling-side')].map((side) => [side.querySelectorAll(".ls-wk, .ls-bk").length, side.querySelectorAll("button").length]));
  if (JSON.stringify(castling) !== "[[1,2],[1,2]]") failed.push(`castling is not two lines of a king and two switches: ${JSON.stringify(castling)}`);
  const seen = await page.evaluate(() => {
    const piece = document.querySelector(".board-host .ls-piece");
    const board = document.querySelector(".board-host .ls-board")?.getBoundingClientRect();
    const fileA = [...document.querySelectorAll(".board-host .ls-coord")].find((c) => c.textContent === "a")?.getBoundingClientRect();
    return {
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      // A piece of the set, drawn: its picture is a data address of the Kibitzo set, not "none".
      pieceSet: !!piece && getComputedStyle(piece).backgroundImage.includes("kibitzo"),
      spares: document.querySelectorAll(".spares .spare").length,
      // Also in a right-to-left page the board runs from the a-file on the left (this picture is read with White at the bottom).
      leftToRight: !!board && !!fileA && fileA.left - board.left < board.width / 8,
      background: getComputedStyle(document.body).backgroundColor,
    };
  });
  const pieceSet = seen.pieceSet;
  seen.pieces = before;
  if (!edited) problems.push(`${path}: the bin did not take a piece off the board`);
  if (!seen.leftToRight) problems.push(`${path}: the a-file is not on the left of the board`);
  if (seen.spares !== 16) problems.push(`${path}: the palette has ${seen.spares} buttons, not 16`);
  if (seen.scrollWidth > seen.width) problems.push(`${path}: the page is wider than the screen (${seen.scrollWidth} on ${seen.width})`);
  if (failed.length) problems.push(`${path}: ${failed.join(", ")}`);
  if (seen.width !== width) problems.push(`${path}: page is ${seen.width}px wide on a ${width}px screen`);
  if (!pieceSet || !seen.pieces) problems.push(`${path}: the board has no piece set`);
  const paper = ["rgb(242, 234, 219)", "rgb(27, 35, 32)"].includes(seen.background);
  if (!paper) problems.push(`${path}: page background became ${seen.background}`);
  const ok = !failed.length && seen.width === width && pieceSet && seen.pieces > 0 && edited && seen.leftToRight && seen.spares === 16 && seen.scrollWidth <= seen.width && paper;
  console.log(`${path.padEnd(6)} ${String(width).padEnd(5)} ${ok ? "ok" : "FAIL"}`);
  await page.close();
}
await browser.close();
close();
if (problems.length) {
  console.error("\n" + problems.join("\n"));
  process.exit(1);
}
