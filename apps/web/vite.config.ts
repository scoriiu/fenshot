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
 * Light or dark is decided before the first paint, on every page: dark (the blackboard, founder 2026-12-11), unless
 * the visitor chose the light with the switch in the header (header-wire.ts keeps the choice). Written into each page's head here, so no page can forget it.
 */
const THEME = 'try{document.documentElement.dataset.theme=localStorage.getItem("fenshot-theme")==="light"?"light":"dark"}catch(e){document.documentElement.dataset.theme="dark"}';
/** The page's colour before any stylesheet has come: no white frame between two pages. */
const PAGE_COLOUR = 'html{background:#1b2320}html[data-theme="light"]{background:#f2eadb}';

const themeBeforePaint: Plugin = {
  name: "fenshot-theme-before-paint",
  transformIndexHtml: () => [
    { tag: "script", children: THEME, injectTo: "head-prepend" },
    { tag: "style", children: PAGE_COLOUR, injectTo: "head-prepend" },
  ],
};

/**
 * The dev server sends the styles after the page (by script), so for a moment the page shows bare. There, and only
 * there, the page waits hidden until paper.css shows it. The built site links its styles in the head, so it never
 * needs this, and never risks a page that stays hidden.
 */
const devWaitForStyles: Plugin = {
  name: "fenshot-dev-wait-for-styles",
  apply: "serve",
  transformIndexHtml: () => [{ tag: "style", children: "body{opacity:0}", injectTo: "head-prepend" }],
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
  plugins: [react(), themeBeforePaint, headerInPage, devWaitForStyles],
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
