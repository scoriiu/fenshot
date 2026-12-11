import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import en from "./i18n/ui/en.json";
import locales from "./i18n/locales.json";
import { siteHeaderHtml, withHeader } from "./src/header";

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** The content pages: every folder here with an index.html of its own (the extension, the accuracy report, the guides). */
const NOT_PAGES = new Set(["dist", "i18n", "node_modules", "public", "scripts", "src", "read"]);
const contentPages = readdirSync(page("."), { withFileTypes: true })
  .filter((d) => d.isDirectory() && !NOT_PAGES.has(d.name) && existsSync(page(`./${d.name}/index.html`)))
  .map((d) => d.name);

/**
 * Light or dark is decided before the first paint, on every page: the reader's own choice (Ink.tsx's ThemeSwitch
 * keeps it), else what the device asks for. Written into each page's head here, so no page can forget it.
 */
const THEME = 'try{var t=localStorage.getItem("fenshot-theme");document.documentElement.dataset.theme=t==="dark"||t==="light"?t:matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}catch(e){}';
/** The page's colour before any stylesheet has come: no white frame between two pages, light or dark. */
const PAGE_COLOUR = 'html{background:#f2eadb}html[data-theme="dark"]{background:#1b2320}';
const themeBeforePaint: Plugin = {
  name: "fenshot-theme-before-paint",
  transformIndexHtml: () => [
    { tag: "script", children: THEME, injectTo: "head-prepend" },
    { tag: "style", children: PAGE_COLOUR, injectTo: "head-prepend" },
  ],
};

/** The header, written into the page (header.ts): English here, the other languages in scripts/i18n-build.mjs. */
const headerInPage: Plugin = {
  name: "fenshot-header-in-page",
  transformIndexHtml: (html) => withHeader(html, (on, path) => siteHeaderHtml({ words: en, lang: "en", on, path, locales })),
};

// Two apps with their own script, the scanner (/) and the book reader (/read/), and the content pages, which share one
// (src/pages.tsx: the header, and the film on the extension page).
// The reader package is built from its source here, so fenshot.com always runs the reader as it is in this repo.
export default defineConfig({
  plugins: [react(), themeBeforePaint, headerInPage],
  resolve: {
    alias: [
      { find: "@kibitzo/chess-book-reader/reader.css", replacement: page("../../packages/reader/src/reader.css") },
      { find: "@kibitzo/chess-book-reader/worker", replacement: page("../../packages/reader/src/worker.ts") },
      { find: "@kibitzo/chess-book-reader", replacement: page("../../packages/reader/src/index.ts") },
    ],
  },
  base: "./",
  // The search worker loads onnxruntime-web with a dynamic import: it must be built as a module.
  worker: { format: "es" },
  build: {
    rollupOptions: {
      input: { main: page("./index.html"), read: page("./read/index.html"), ...Object.fromEntries(contentPages.map((name) => [name, page(`./${name}/index.html`)])) },
    },
  },
});
