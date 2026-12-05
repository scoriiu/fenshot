// Copies what pdf.js fetches while it reads a book into public/pdfjs/
// (gitignored): the decoders of scanned pages (JPEG 2000, JBIG2), the
// character maps and the standard fonts of PDFs that carry none, and the
// colour profiles. Without the decoders a scanned book draws as blank pages.
import { createRequire } from "node:module";
import { cpSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const pdfjs = join(dirname(require.resolve("pdfjs-dist")), "..");
const dest = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "pdfjs");

mkdirSync(dest, { recursive: true });
for (const dir of ["wasm", "cmaps", "standard_fonts", "iccs"]) cpSync(join(pdfjs, dir), join(dest, dir), { recursive: true });
console.log(`[sync-pdfjs] copied decoders, character maps and fonts from ${pdfjs}`);
