// The sample book's diagrams, read by the reader itself, written beside the book (main.tsx, sampleBook.diagramsUrl)
// so the book is on the visitor's shelf already read. Run after a build, and again when the finder changes
// (protocol.ts, FINDER): a file from an older finder is ignored and the book is read in the visitor's browser.
//   npm run build && node scripts/sample-diagrams.mjs
import { writeFileSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { serveDist } from "./smoke-lib.mjs";

const PUBLIC = new URL("../public/read/", import.meta.url).pathname;
const BOOK = PUBLIC + "capablanca-chess-fundamentals-sample.pdf";
const FINDER = Number(/FINDER = (\d+)/.exec(readFileSync(new URL("../../../packages/reader/src/protocol.ts", import.meta.url), "utf8"))[1]);
const { origin, close } = await serveDist();
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.route("https://kibitzo.com/api/op/**", (route) => route.fulfill({ status: 204 }));
await context.addInitScript(() => localStorage.setItem("chess-book-reader:sample-shelved", "1"));
const page = await context.newPage();
await page.goto(origin + "/read/");
await page.setInputFiles("input[type=file]", BOOK);
await page.getByTestId("reader").waitFor();
await page.waitForFunction(() => { const t = document.querySelector('[data-testid="read-nav"]')?.title ?? ""; return t && !/:/.test(t); }, null, { timeout: 300000, polling: 1000 });
const stored = await page.evaluate(async () => {
  const db = await new Promise((resolve) => { const q = indexedDB.open("fenshot-read"); q.onsuccess = () => resolve(q.result); });
  return new Promise((resolve) => {
    const tx = db.transaction("diagrams"), store = tx.objectStore("diagrams"), keys = store.getAllKeys(), values = store.getAll();
    tx.oncomplete = () => resolve(keys.result.map((key, i) => [String(key).split("#").pop(), values.result[i]]));
  });
});
await browser.close();
close();
const pages = {};
for (const [n, known] of stored) if (known.finder !== FINDER || !known.full) throw new Error(`page ${n} was not read by finder ${FINDER}`); else if (known.list.length) pages[n] = known.list;
const total = Object.values(pages).reduce((sum, list) => sum + list.length, 0);
writeFileSync(PUBLIC + "capablanca-chess-fundamentals-sample.json", JSON.stringify({ finder: FINDER, pages }) + "\n");
console.log(`finder ${FINDER}: ${total} diagrams on ${Object.keys(pages).length} pages`);
