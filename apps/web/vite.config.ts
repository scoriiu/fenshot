import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/**
 * In dev, a page kept whole in public/ (/extension/, /accuracy/, the search pages) is served at its address. Vite
 * serves public/extension/index.html only when asked for the file by name, and answers /extension/ with the home
 * page; the built site and the host serve the page itself.
 */
const publicPages: Plugin = {
  name: "fenshot-public-pages",
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      const [path, query] = (req.url ?? "").split("?");
      if (path.endsWith("/") && path !== "/" && existsSync(page(`./public${path}index.html`))) req.url = `${path}index.html${query ? `?${query}` : ""}`;
      next();
    });
  },
};

// Two pages with their own script: the scanner (/) and the book reader (/read/).
// The reader package is built from its source here, so fenshot.com always runs the reader as it is in this repo.
export default defineConfig({
  plugins: [react(), publicPages],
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
  build: { rollupOptions: { input: { main: page("./index.html"), read: page("./read/index.html") } } },
});
