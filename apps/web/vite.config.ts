import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// Two pages with their own script: the scanner (/) and the book reader (/read/).
// The reader package is built from its source here, so fenshot.com always runs the reader as it is in this repo.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: "@scoriiu/fenshot/reader.css", replacement: page("../../packages/fenshot/src/reader/reader.css") },
      { find: "@scoriiu/fenshot/reader", replacement: page("../../packages/fenshot/src/reader/index.ts") },
    ],
  },
  base: "./",
  build: { rollupOptions: { input: { main: page("./index.html"), read: page("./read/index.html") } } },
});
