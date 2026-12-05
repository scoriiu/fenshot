# @kibitzo/chess-book-reader

A chess-book reader for the browser, in React: open a PDF, every diagram in it is found and read
([@scoriiu/fenshot](https://www.npmjs.com/package/@scoriiu/fenshot)), and a click puts the position on a board
beside the page. The book is read in the browser and kept on the device (IndexedDB); nothing is uploaded.

It runs [fenshot.com/read](https://fenshot.com/read/) and [kibitzo.com/read](https://kibitzo.com/read): the
reader is this package, the board beside the page is each site's own.

```tsx
import { BookReader, englishWords, type ReaderHost } from "@kibitzo/chess-book-reader";
import "@kibitzo/chess-book-reader/reader.css";

const host: ReaderHost = {
  recognizer: createRecognizer({ modelUrl, wasmPaths }), // from @scoriiu/fenshot
  pdf: { workerSrc: "/pdfjs/pdf.worker.min.mjs", assets: "/pdfjs/" }, // pdfjs-dist's worker, wasm/, cmaps/, standard_fonts/, iccs/
  t: englishWords,
  BoardPanel: MyBoard, // ({ picked: { page, diagram }, onClose }) => your board
};

<BookReader host={host} />;
```

The look follows the `--fsr-*` CSS variables (colours), `--fsr-inset` and `--fsr-z` (where an open book sits),
and `--fsr-sheet-left` (the board's sheet on narrow screens).

MIT.
