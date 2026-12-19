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

MIT.
