import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// Two pages with their own script: the scanner (/) and the book reader (/read/).
export default defineConfig({
  plugins: [react()],
  base: "./",
  build: { rollupOptions: { input: { main: page("./index.html"), read: page("./read/index.html") } } },
});
