// English HTML -> i18n/source.json (key -> text + the pages using it).
// The English pages stay the single source; translators work from this
// catalog. Run after editing any English page:  node scripts/i18n-extract.mjs
import { readdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseHtml, walk } from "./i18n-lib.mjs";

const WEB = new URL("..", import.meta.url).pathname;

/** Folders of apps/web that are not a page. */
const NOT_PAGES = new Set(["dist", "i18n", "node_modules", "public", "scripts", "src"]);
/** Pages in English only, the same address from every language: the legal pages. */
export const ENGLISH_ONLY = new Set(["privacy", "terms"]);

export function englishPages() {
  // Every page keeps its English index.html in its own folder: the scanner at the root, then the reader, the
  // extension, the accuracy report and the guides.
  const pages = [{ path: "/", file: join(WEB, "index.html") }];
  for (const d of readdirSync(WEB, { withFileTypes: true })) {
    const f = join(WEB, d.name, "index.html");
    if (d.isDirectory() && !NOT_PAGES.has(d.name) && !ENGLISH_ONLY.has(d.name) && existsSync(f)) pages.push({ path: `/${d.name}/`, file: f });
  }
  return pages;
}

const catalog = {};
for (const { path, file } of englishPages()) {
  walk(parseHtml(readFileSync(file, "utf8")), ({ key, text, kind }) => {
    catalog[key] ??= { text, kind, pages: [] };
    if (!catalog[key].pages.includes(path)) catalog[key].pages.push(path);
  });
}
const sorted = Object.fromEntries(Object.entries(catalog).sort(([, a], [, b]) => a.pages[0].localeCompare(b.pages[0])));
writeFileSync(join(WEB, "i18n/source.json"), JSON.stringify(sorted, null, 2) + "\n");
const words = Object.values(sorted).reduce((n, s) => n + s.text.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length, 0);
console.log(`${Object.keys(sorted).length} segments, ~${words} words, from ${englishPages().length} pages`);
