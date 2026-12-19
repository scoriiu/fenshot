// After a build: the book reader works (fenshot.com/read/).
//   npm run build && node scripts/smoke-read.mjs
// Makes a two-page PDF with one diagram, opens it in the reader in English
// and in a language page, at phone and desktop size, and fails when the
// diagram is not found by itself, the search is not in a worker, its board has no pieces, a move cannot be
// played, the book's words cannot be searched, its diagrams cannot be exported as a PGN and a FEN list, a board set in a chess font is not read exactly from the text, the place of a picture in the PDF is not handed to the search, the sample book is not on the shelf already read, or comes back once removed, a PDF locked with a password is not named as such and counted with its reason, the engine's bar is missing or misplaced, the book is not in the library after a reload, a request fails or
// the page grew wider than the screen, or an EPUB does not open, find its diagram and keep its scripts out.
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { serveDist } from "./smoke-lib.mjs";
import { strToU8, zipSync } from "fflate";

const IMAGE = new URL("../../extension/tests/e2e/fixtures/lichess-endgame-black.png", import.meta.url).pathname;
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const DESKTOP = { viewport: { width: 1280, height: 900 } };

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

/** A book of two pages: words, and on the second a diagram with words under it. */
async function makeBook() {
  const page = await browser.newPage();
  const picture = `data:image/png;base64,${readFileSync(IMAGE).toString("base64")}`;
  await page.setContent(`<body style="font:16px Georgia;margin:60px"><h1>A book for the smoke check</h1><p>Its first page has only words.</p>
    <div style="break-before:page"><p>Its second page has a diagram.</p><img src="${picture}" style="display:block;width:46%;margin:24px auto" /><p style="text-align:center">Black to move</p></div></body>`);
  const file = join(mkdtempSync(join(tmpdir(), "fenshot-smoke-")), "smoke-book.pdf");
  await page.pdf({ path: file, format: "A4" });
  await page.close();
  return file;
}

async function check(path, screen, book) {
  const page = await (await quietContext(screen)).newPage();
  // What the page hands the search worker with a page's picture: where the PDF places its pictures (pdf.ts).
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    window.__hints = [];
    Worker.prototype.postMessage = function (message, transfer) {
      if (message?.type === "page" && message.hints) window.__hints.push(...message.hints);
      return post.call(this, message, transfer);
    };
  });
  const failed = [];
  page.on("response", (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url().replace(origin, "")}`); });
  page.on("pageerror", (e) => failed.push(`error ${e.message}`));
  const step = async (what, run) => { if (!failed.length) await run().catch((e) => failed.push(`${what}: ${String(e.message ?? e).split("\n")[0].slice(0, 140)}`)); };
  await page.goto(origin + path);
  await step("the book did not open", async () => {
    await page.setInputFiles("input[type=file]", book);
    await page.getByTestId("reader").waitFor({ timeout: 30000 });
    await page.getByTestId("read-page").fill("2");
  });
  const diagram = page.getByTestId("read-diagram").first();
  await step("the diagram was not found", () => diagram.waitFor({ timeout: 30000 }));
  // A scan put through text recognition keeps each diagram as a picture, and the board finder misses most of them
  // (2026-12-09: 78 of 803 in one such book). The PDF says where its pictures stand: the search is told.
  await step("the picture's place in the PDF was not handed to the search", async () => {
    const sheet = await page.locator('[data-page="2"]').boundingBox(), mark = await diagram.boundingBox();
    const fx = (mark.x + mark.width / 2 - sheet.x) / sheet.width, fy = (mark.y + mark.height / 2 - sheet.y) / sheet.height;
    const hints = await page.evaluate(() => window.__hints);
    if (!hints.some((h) => fx > h.x0 && fx < h.x1 && fy > h.y0 && fy < h.y1)) throw new Error(`${hints.length} places, none holds the diagram`);
  });
  // The search must stay off the page's thread: on it, a big book made the page freeze 170 times (2026-12-05).
  await step("the search for diagrams does not run in a worker", async () => {
    if (!page.workers().some((w) => w.url().includes("search.worker"))) throw new Error("no worker");
  });
  // Searching the book's words (BookSearch.tsx): the browser's own search sees nothing on a page drawn as a picture.
  await step("the search of the book did not find its words", async () => {
    await page.getByTestId("read-pages").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("Control+f");
    const input = page.getByTestId("read-search-input");
    await input.waitFor({ timeout: 5000 });
    if (!(await input.evaluate((el) => el === document.activeElement))) throw new Error("not focused");
    await input.fill("page has");
    await page.getByTestId("read-search-note").filter({ hasText: /2/ }).waitFor({ timeout: 15000 });
    // The mark is drawn a moment after the count is written (seen to fail on a busy machine).
    await page.getByTestId("read-hit-on").first().waitFor({ state: "attached", timeout: 5000 }).catch(() => { throw new Error("no mark"); });
    const first = await page.getByTestId("read-hit-on").first().evaluate((el) => el.closest("[data-page]").dataset.page);
    await input.press("Enter");
    await page.waitForTimeout(300);
    const second = await page.getByTestId("read-hit-on").first().evaluate((el) => el.closest("[data-page]").dataset.page);
    if (first === second) throw new Error("Enter did not move on");
    await input.fill("zzqxw");
    await page.locator('[data-testid="read-search-note"].none').waitFor({ timeout: 5000 });
    if (await page.getByTestId("read-hit").count()) throw new Error("marks for nothing");
    await input.press("Escape");
    await page.getByTestId("read-search").waitFor({ state: "detached", timeout: 3000 });
  });
  // The book's diagrams as a file (export.ts): the one diagram, set up from its FEN, Black to move as the page says.
  // On a phone the export is in the bar's "more" sheet (ReaderBar.tsx, MoreSheet).
  const narrow = screen.viewport.width <= 520;
  const exportOpen = narrow ? "read-more" : "read-export-open", exportList = narrow ? "read-more-sheet" : "read-export";
  await step("the diagrams were not exported", async () => {
    const fileFrom = async (testId) => {
      await page.getByTestId(exportOpen).click();
      const [got] = await Promise.all([page.waitForEvent("download", { timeout: 5000 }), page.getByTestId(testId).click()]);
      return { name: got.suggestedFilename(), text: readFileSync(await got.path(), "utf8") };
    };
    const pgn = await fileFrom("read-export-pgn");
    if (pgn.name !== "smoke-book.pgn") throw new Error(`PGN named ${pgn.name}`);
    const fens = [...pgn.text.matchAll(/\[FEN "([^"]+)"\]/g)].map((m) => m[1]);
    if (fens.length !== 1 || !/ b - - 0 1$/.test(fens[0]) || !pgn.text.includes('[Site "Page 2"]') || !pgn.text.trimEnd().endsWith("*")) throw new Error(`PGN: ${pgn.text.slice(0, 200)}`);
    const list = await fileFrom("read-export-fen");
    if (list.name !== "smoke-book FEN.txt" || list.text !== fens[0] + "\n") throw new Error(`FEN list: ${list.name} ${list.text.slice(0, 120)}`);
    await page.getByTestId(exportList).waitFor({ state: "detached", timeout: 3000 });
    // Open, then a press outside the list closes it.
    await page.getByTestId(exportOpen).click();
    await page.getByTestId(exportList).waitFor({ timeout: 3000 });
    await page.getByTestId("read-nav-count").click();
    await page.getByTestId(exportList).waitFor({ state: "detached", timeout: 3000 });
  });
  await step("the diagram did not open a board", async () => {
    await diagram.click();
    await page.locator('[data-testid="read-board"] .ls-piece').first().waitFor({ timeout: 10000 });
  });
  await step("the words under the diagram did not set the side to move", async () => {
    if (!(await page.getByTestId("read-fen").textContent()).includes(" b ")) throw new Error("white");
  });
  await step("black to move did not open the board from Black's side", async () => {
    if ((await page.getByTestId("read-board").getAttribute("data-orientation")) !== "black") throw new Error("white below");
  });
  await step("a move could not be played", async () => {
    const before = await page.getByTestId("read-fen").textContent();
    const king = await page.locator('[data-testid="read-board"] .ls-bk').boundingBox();
    await page.mouse.click(king.x + king.width / 2, king.y + king.height / 2);
    const to = await page.locator('[data-testid="read-board"] .ls-mark-dot').first().boundingBox();
    await page.mouse.click(to.x + to.width / 2, to.y + to.height / 2);
    await page.waitForTimeout(400);
    if ((await page.getByTestId("read-fen").textContent()) === before) throw new Error("same");
  });
  // The engine's bar (EvalBar.tsx): beside the board on a computer, as tall as it; a strip above it on a phone.
  const phone = screen.viewport.width <= 900;
  await step("the engine's bar did not show with the engine on", async () => {
    await page.getByTestId("read-engine-switch").click();
    const shown = page.getByTestId(phone ? "read-eval-strip" : "read-eval-bar");
    await shown.waitFor({ timeout: 15000 });
    await page.waitForFunction(() => document.querySelector('[data-testid^="read-eval-"] .rd-eval-label')?.textContent, null, { timeout: 30000 });
    if (await page.getByTestId(phone ? "read-eval-bar" : "read-eval-strip").isVisible()) throw new Error("both bars");
    // Measured on the squares, not the box around them: the squares are a multiple of 8 px (founder 2026-12-08: the
    // bar ended below the board).
    const bar = await shown.boundingBox(), board = await page.locator('[data-testid="read-board"] .ls-squares').boundingBox();
    const off = phone ? [bar.x - board.x, bar.x + bar.width - (board.x + board.width)] : [bar.y - board.y, bar.y + bar.height - (board.y + board.height)];
    if (off.some((d) => Math.abs(d) > 0.5) || (phone ? bar.y + bar.height > board.y : bar.x + bar.width > board.x)) throw new Error(`misplaced by ${off.join(", ")} px`);
    if (Math.abs(board.width - board.height) > 2) throw new Error("board not square");
  });
  await step("the engine's bar stayed with the engine off", async () => {
    await page.getByTestId("read-engine-switch").click();
    await page.getByTestId("read-eval-bar").waitFor({ state: "detached", timeout: 5000 });
    await page.getByTestId("read-eval-strip").waitFor({ state: "detached", timeout: 5000 });
  });
  const seen = await page.evaluate(() => {
    const piece = document.querySelector('[data-testid="read-board"] .ls-piece');
    return { width: innerWidth, scrollWidth: document.documentElement.scrollWidth, pieceSet: !!piece && getComputedStyle(piece).backgroundImage.includes("kibitzo") };
  });
  if (!failed.length && !seen.pieceSet) failed.push("the board has no piece set");
  if (seen.scrollWidth > seen.width) failed.push(`the page is wider than the screen (${seen.scrollWidth} on ${seen.width})`);
  await step("the book was not kept in the library", async () => {
    await page.goto(origin + path);
    await page.getByTestId("read-book").filter({ hasText: "smoke-book" }).waitFor({ timeout: 10000 });
  });
  console.log(`${path.padEnd(10)} ${String(screen.viewport.width).padEnd(5)} ${failed.length ? "FAIL" : "ok"}`);
  await page.close();
  return failed.map((f) => `${path} (${screen.viewport.width}): ${f}`);
}

/**
 * A board set in a chess font (fontBoards.ts), as Quality Chess books set theirs: one character a square, lowercase
 * on a light square and uppercase on a dark one, "+" an empty dark square. Typed here in Courier, whose characters
 * are all one width, with lines as high as a character is wide. The reader must read it from the text, exactly.
 */
const TYPESET = "r1bqk1nr/pppp1ppp/2n5/2b1p3/1PB1P3/5N2/P1PP1PPP/RNBQK2R";
async function checkTypeset() {
  const rows = TYPESET.split("/").map((rank, r) => [...rank.replace(/\d/g, (n) => " ".repeat(+n))].map((p, c) => {
    const dark = (r + c) % 2 === 1;
    if (p === " ") return dark ? "+" : " ";
    const ch = p === p.toUpperCase() ? "pnbrqk"["PNBRQK".indexOf(p)] : "omvtwl"["pnbrqk".indexOf(p)];
    return dark ? ch.toUpperCase() : ch;
  }).join(""));
  const maker = await browser.newPage();
  await maker.setContent(`<body style="margin:60px"><p style="font:16px Georgia">A board set in type.</p><pre style="font:30px/18px Courier,monospace;margin:30px 0">${rows.join("\n")}</pre><p style="font:16px Georgia">Words after it.</p></body>`);
  const file = join(mkdtempSync(join(tmpdir(), "fenshot-smoke-")), "typeset.pdf");
  await maker.pdf({ path: file, format: "A4" });
  await maker.close();
  const page = await (await quietContext(DESKTOP)).newPage();
  await page.goto(origin + "/read/");
  await page.setInputFiles("input[type=file]", file);
  await page.getByTestId("reader").waitFor({ timeout: 30000 });
  try {
    await page.getByTestId("read-diagram").first().click({ timeout: 30000 });
    const fen = (await page.getByTestId("read-fen").textContent({ timeout: 10000 })) ?? "";
    console.log(`typeset    1280  ${fen.startsWith(TYPESET + " ") ? "ok" : "FAIL"}`);
    return fen.startsWith(TYPESET + " ") ? [] : [`typeset: read ${fen}`];
  } catch (e) {
    console.log("typeset    1280  FAIL");
    return [`typeset: ${String(e.message ?? e).split("\n")[0].slice(0, 140)}`];
  } finally { await page.close(); }
}

/**
 * A PDF locked with a password: the reader says so in words and counts why (ReadApp.tsx). Written by hand, as no tool
 * here encrypts a PDF: pdf.js stops at the Standard security handler's check of the empty password, before anything
 * else of the file is read, so values that match no password are enough.
 */
function lockedPdf() {
  const hex = (n) => Array.from({ length: n }, (_, i) => ((i * 37 + 11) % 256).toString(16).padStart(2, "0")).join("");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>",
    `<< /Filter /Standard /V 1 /R 2 /O <${hex(32)}> /U <${hex(32)}> /P -4 >>`,
  ];
  let out = "%PDF-1.4\n";
  const at = objects.map((body, i) => { const pos = out.length; out += `${i + 1} 0 obj\n${body}\nendobj\n`; return pos; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Encrypt 4 0 R /ID [<${hex(16)}> <${hex(16)}>] >>\nstartxref\n${xref}\n%%EOF\n`;
  const file = join(mkdtempSync(join(tmpdir(), "fenshot-smoke-")), "locked.pdf");
  writeFileSync(file, out, "latin1");
  return file;
}

async function checkLocked() {
  const page = await (await quietContext(DESKTOP)).newPage();
  const counted = [];
  await page.route(COUNTS, (route) => { try { counted.push(JSON.parse(route.request().postData() ?? "{}")); } catch { /* not a count */ } return route.fulfill({ status: 204 }); });
  await page.goto(origin + "/read/");
  await page.setInputFiles("input[type=file]", lockedPdf());
  try {
    await page.getByText("locked with a password").waitFor({ timeout: 15000 });
    await page.waitForTimeout(500);
    const fail = counted.find((c) => c.name === "read-fail")?.properties;
    const ok = fail?.why === "cant-open" && fail?.stage === "pdf" && fail?.error === "PasswordException";
    console.log(`locked     1280  ${ok ? "ok" : "FAIL"}`);
    return ok ? [] : [`locked: counted ${JSON.stringify(fail)}`];
  } catch (e) {
    console.log("locked     1280  FAIL");
    return [`locked: ${String(e.message ?? e).split("\n")[0].slice(0, 140)}`];
  } finally { await page.close(); }
}

/** The sample book (main.tsx, sampleBook): on the shelf at the first visit, read already (its 13 diagrams open at
 *  once), and not put back once the visitor has removed it. */
async function checkSample() {
  const page = await (await quietContext(PHONE)).newPage();
  try {
    await page.goto(origin + "/read/");
    const card = page.getByTestId("read-book").first();
    await card.waitFor({ timeout: 20000 });
    if (!/13/.test(await card.textContent())) throw new Error(`the card does not say 13 diagrams: ${(await card.textContent()).slice(0, 80)}`);
    await page.getByTestId("read-continue").first().click();
    await page.getByTestId("reader").waitFor({ timeout: 30000 });
    await page.getByTestId("read-diagram").first().waitFor({ timeout: 5000 });
    await page.goto(origin + "/read/");
    page.once("dialog", (d) => d.accept());
    await page.getByTestId("read-book-menu").first().click();
    await page.getByTestId("read-remove").first().click();
    await page.getByTestId("read-book").waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
    await page.reload();
    await page.waitForTimeout(1500);
    if (await page.getByTestId("read-book").count()) throw new Error("put back on the shelf after it was removed");
    console.log("sample     390   ok");
    return [];
  } catch (e) {
    console.log("sample     390   FAIL");
    return [`sample: ${String(e.message ?? e).split("\n")[0].slice(0, 160)}`];
  } finally { await page.close(); }
}

/** An EPUB of one chapter: words, the diagram as a picture with "Black to move" under it; with `drm`, encrypted. */
function makeEpub(drm = false) {
  const xhtml = (body) => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title><script>window.__ran = 1</script></head><body>${body}</body></html>`;
  const files = {
    mimetype: [strToU8("application/epub+zip"), { level: 0 }],
    "META-INF/container.xml": strToU8(`<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`),
    "OEBPS/content.opf": strToU8(`<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Smoke EPUB</dc:title></metadata>
      <manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="text/one.xhtml" media-type="application/xhtml+xml"/><item id="d" href="images/d.png" media-type="image/png"/></manifest><spine><itemref idref="c1"/></spine></package>`),
    "OEBPS/nav.xhtml": strToU8(xhtml(`<nav epub:type="toc" xmlns:epub="http://www.idpf.org/2007/ops"><ol><li><a href="text/one.xhtml">Chapter One</a></li></ol></nav>`)),
    "OEBPS/text/one.xhtml": strToU8(xhtml(`<h2>Chapter One</h2><p>Its words come first.</p><p onclick="window.__ran = 2"><img src="../images/d.png" alt="diagram"/></p><p>Black to move</p>`)),
    "OEBPS/images/d.png": readFileSync(IMAGE),
  };
  if (drm) files["META-INF/encryption.xml"] = strToU8(`<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/></enc:EncryptedData></encryption>`);
  const file = join(mkdtempSync(join(tmpdir(), "fenshot-smoke-")), drm ? "locked.epub" : "smoke-epub.epub");
  writeFileSync(file, zipSync(files));
  return file;
}

/** An EPUB opens (epub.ts), also when it is given to the scanner's page: its picture is found as a diagram by itself, Black to move as its caption says, under
 *  its chapter's name, exported, opened on a board, none of the book's scripts run; one with DRM is refused by name. */
async function checkEpub(screen) {
  const page = await (await quietContext(screen)).newPage();
  const w = screen.viewport.width;
  try {
    await page.goto(origin + "/read/");
    await page.setInputFiles("input[type=file]", makeEpub(true));
    await page.getByText("copy protected").waitFor({ timeout: 15000 });
    // Given to the scanner's page, a book goes to the reader (App.tsx, take), an EPUB as a PDF does.
    await page.goto(origin + "/");
    await page.setInputFiles("input[type=file]", makeEpub());
    await page.waitForURL(/\/read\/#/, { timeout: 15000 });
    await page.getByTestId("reader").waitFor({ timeout: 30000 });
    const diagram = page.getByTestId("read-diagram").first();
    await diagram.waitFor({ timeout: 30000 });
    const narrow = w <= 520;
    await page.getByTestId(narrow ? "read-more" : "read-export-open").click();
    const [got] = await Promise.all([page.waitForEvent("download", { timeout: 5000 }), page.getByTestId("read-export-pgn").click()]);
    const pgn = readFileSync(await got.path(), "utf8");
    if (!/\[FEN "[^"]+ b - - 0 1"\]/.test(pgn) || !pgn.includes('[Site "Chapter One"]')) throw new Error(`PGN: ${pgn.slice(0, 200)}`);
    await page.getByTestId(narrow ? "read-more-sheet" : "read-export").waitFor({ state: "detached", timeout: 3000 }).catch(() => page.keyboard.press("Escape"));
    await diagram.click();
    await page.locator('[data-testid="read-board"] .ls-piece').first().waitFor({ timeout: 10000 });
    if (await page.evaluate(() => window.__ran)) throw new Error("a script of the book ran");
    console.log(`epub       ${String(w).padEnd(5)} ok`);
    return [];
  } catch (e) {
    console.log(`epub       ${String(w).padEnd(5)} FAIL`);
    return [`epub ${w}: ${String(e.message ?? e).split("\n")[0].slice(0, 160)}`];
  } finally { await page.close(); }
}

const book = await makeBook();
const problems = [];
problems.push(...(await checkTypeset()), ...(await checkLocked()), ...(await checkSample()), ...(await checkEpub(DESKTOP)), ...(await checkEpub(PHONE)));
for (const [path, screen] of [["/read/", DESKTOP], ["/read/", PHONE], ["/de/read/", PHONE], ["/ar/read/", DESKTOP]]) problems.push(...(await check(path, screen, book)));
await browser.close();
close();
if (problems.length) {
  console.error("\n" + problems.join("\n"));
  process.exit(1);
}
