# fenshot: notes for agents and contributors

This repo holds the open-source fenshot projects (MIT):

| Path | What |
|------|------|
| `packages/fenshot` | The recognizer: chess screenshot in, FEN out (npm `@scoriiu/fenshot`). **Recognizer only**, and a `v*` tag publishes it at once, with no approval step, to about 500 installs a day: never tag without the founder's word, never add anything else to it (0.1.7 and 0.1.8 carried the book reader by mistake, 2026-12-05, and were deprecated) |
| `packages/reader` | The chess-book reader (npm `@kibitzo/chess-book-reader`): library, pages, diagram search; the board beside the page is the site's own. Used by fenshot.com/read and kibitzo.com/read |
| `apps/web` | fenshot.com, in 16 languages: the scanner (`/`) and the chess-book reader (`/read/`: the package with fenshot's header, words and board, `src/read/`) |
| `apps/extension` | The browser extension (Chrome, Firefox, Edge) |
| `tools/benchmark` | The public accuracy benchmark behind fenshot.com/accuracy/ |
| `apps/web/src/native-app.ts` | What the site does inside the iOS and Android apps (Capacitor glue, keyed on `html.native-app`). The apps are built from this repo at a pinned commit by Danubian's private app repository; their shell, store setup, signing, payments and premium code live there, never here |

## Hard rules

- **Recognizer changes go through the benchmark** (`tools/benchmark/README.md`):
  score before and after on the same images; nothing that was right may
  become wrong; publish the new numbers with `node tools/benchmark/publish.mjs`.
  Never train on benchmark images.
- **The website's English pages are the source** (`apps/web/index.html`,
  `apps/web/*/index.html`); translations live in `apps/web/i18n/`.
  After an English edit: `node scripts/i18n-extract.mjs`, translate the new
  segments, `node scripts/i18n-check.mjs` must pass. `npm run smoke -w web`
  checks the result screen on language pages.
- **No em dashes, en dashes or double hyphens in user-facing copy.** No
  false claims about competitors or about features fenshot does not have.
- **A push to `main` deploys fenshot.com** (GitHub Pages). Work locally until
  the change is meant to go live.
- **The book reader (`packages/reader`, served at `/read/` and on kibitzo.com/read) is ONE implementation:**
  never copy it into a site; a site gives its words, board and look through `ReaderHost`. fenshot.com builds
  it from source (vite alias); Kibitzo takes the published version (`reader-v*` tags, release-reader.yml: a tag publishes at once, so
  only on the founder's word).
  It keeps a book on the reader's device and nowhere
  else** (IndexedDB, `packages/reader/src/store.ts`): never upload a book, a page or a
  position, and count only that something happened (`fenshotTrack`), never
  what. It shows a read only when the model is sure enough (`readable` and
  `SURE` in `packages/reader/src/find.ts`): on a print the model does not know it
  answers with scattered pieces, and the reader is offered an empty board to
  set up by hand instead. The engine is off until the reader turns it on (in
  a book of exercises its arrow is the answer). The whole book is searched
  in the background, and a page is asked a cheap question first (does
  anything on it look like a board, `boardOn`) before the model reads it:
  never loop the model over a page of text. A diagram is shown from the side to
  move: from Black's side when Black is to move (founder 2026-12-07), and
  also when the page's coordinates say so (no guess from the pawns). Black
  is to move when a caption says so or a filled mark stands beside the
  board. With the engine on, its bar stands beside the board (a strip
  above it on a phone), as on Kibitzo's analysis board (EvalBar.tsx). Check a change of the finder on a book of mates
  in one: every diagram must have a mate for the side given the move. `scripts/sync-pdfjs.mjs`
  copies pdf.js's decoders into `public/pdfjs/`: without them a scanned book
  draws as blank pages. `npm run smoke -w web` also opens a book.
- **An EPUB is read by the same reader, its own way** (2026-12-19; `epub.ts`, `epubDom.ts`, `EpubReader.tsx`,
  `useEpubView.ts`, `useEpubDiagrams.ts`, `figure.ts` in `packages/reader/src`). The book's text is copied
  element by element into the page from a short list of tags: never set a book's HTML into the page as it is, and
  never let its scripts, styles, forms or frames through (`npm run smoke -w web` opens an EPUB with a script in
  it and fails if it runs). A book with DRM is refused by name. Its diagrams are its pictures: a picture IS the
  diagram, so it is read by `figure.ts`, not searched like a page (`find.ts` is the PDF's and was not changed).
  Check a change of `figure.ts` on books whose positions are known, before and after, nothing that was right
  becoming wrong: the six books chessage.com set anew state each diagram's position in its picture's `alt`
  (2,675 diagrams: 2,674 exact on 2026-12-19, in 41 s with four workers), and Capablanca's Chess Fundamentals
  from Project Gutenberg has 150 known from Lichess studies (133 exact). The reader never uses that `alt` itself
  while it is the measure. Not done yet: diagrams set as text or as a table of small pictures, the search of the
  book's words (the browser's own finds them), a box drawn around a missed diagram.
- **The chessboard is not in this repo.** Lightsquare, our own board, lives at
  `github.com/kibitzo/lightsquare` (local clone `~/git/lightsquare`). Never
  copy it in here: one home per project.
