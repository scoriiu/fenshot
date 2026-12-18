# @kibitzo/chess-book-reader

A chess-book reader for the browser, in React: open a PDF or an EPUB, every diagram in it is found and read
([@scoriiu/fenshot](https://www.npmjs.com/package/@scoriiu/fenshot)), and a click puts the position on a board
beside the page. The book is read in the browser and kept on the device (IndexedDB); nothing is uploaded.

It runs [fenshot.com/read](https://fenshot.com/read/) and [kibitzo.com/read](https://kibitzo.com/read): the
reader is this package, the board beside the page is each site's own.

```tsx
// search.worker.ts, a file of one line in your app, so that your bundler builds the worker:
import "@kibitzo/chess-book-reader/worker";
```

```tsx
import { BookReader, englishWords, type ReaderHost } from "@kibitzo/chess-book-reader";
import "@kibitzo/chess-book-reader/reader.css";

const host: ReaderHost = {
  // the tile model from @scoriiu/fenshot and onnxruntime-web's wasm files, as you serve them
  recognition: { modelUrl: "/models/chess-tiles-v2.onnx", wasmPaths: "/ort/" },
  searchWorker: () => new Worker(new URL("./search.worker.ts", import.meta.url), { type: "module" }),
  pdf: { workerSrc: "/pdfjs/pdf.worker.min.mjs", assets: "/pdfjs/" }, // pdfjs-dist's worker, wasm/, cmaps/, standard_fonts/, iccs/
  t: englishWords,
  BoardPanel: MyBoard, // ({ picked: { page, diagram }, onClose }) => your board
};

<BookReader host={host} />;
```

The diagrams are searched in the worker, off the page's thread: the page being read first, then the rest of
the book.

The look follows the `--fsr-*` CSS variables (colours), `--fsr-inset` and `--fsr-z` (where an open book sits),
and `--fsr-sheet-left` (the board's sheet on narrow screens).

On a narrow screen the board comes up as a sheet over the pages. With `boardDrawer: true` in the host, it is a
drawer instead (`.rd-drawer`, `BoardDrawer.tsx`), dragged by its grip or by your panel's `.rd-side-head` to three
places: open, half the screen, and down (the grip alone; the board and its moves are kept). It is off by default:
a site keeps its sheet until it turns the drawer on. Your panel needs no change for it: it is still the child of
`aside.rd-side`, with the side's padding as before, under the grip. Optional: at half, `--rd-drawer-board` is the
room left for your board; with `width: min(100%, var(--rd-drawer-board, <your default>))` it shrinks to fit,
without it the side scrolls inside the drawer.

MIT.
