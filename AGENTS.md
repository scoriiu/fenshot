# fenshot: notes for agents and contributors

This repo holds the open-source fenshot projects (MIT):

| Path | What |
|------|------|
| `packages/fenshot` | The recognizer: chess screenshot in, FEN out (npm `@scoriiu/fenshot`). **Recognizer only**, and a `v*` tag publishes it at once, with no approval step, to about 500 installs a day: never tag without the founder's word, never add anything else to it (0.1.7 and 0.1.8 carried the book reader by mistake, 2026-12-05, and were deprecated) |
| `apps/extension` | The browser extension (Chrome, Firefox, Edge): free and open source, built on the open recognizer only |
| `tools/benchmark` | The accuracy benchmark: cases, the scoring script, results |
| `tools/tile-classifier` | How the open models (`chess-tiles-v2`, `chess-tiles-print-v1`) were trained |

fenshot.com, its book reader and the store apps are developed in a separate, private repository (2026-12-21).
They are built on this recognizer. The line (founder 2026-12-21): the recognizer as it stood in public on
2026-12-20 is open here and stays open, with its second model and its training tools; what is built after that
for whole books (the reader, scanned books, the apps) is private, and is added here only when the founder says so.
The npm package is behind this repo on purpose for now: no version is published without the founder's word.

## Hard rules

- **Recognizer changes go through the benchmark** (`tools/benchmark/README.md`):
  score before and after on the same images; nothing that was right may
  become wrong; record the new numbers in `tools/benchmark/history.json`.
  Never train on benchmark images.
- **A queen read in the wrong colour is turned by rule, in one place** (`packages/fenshot/src/queens.ts`,
  2026-12-19): when a read has two queens of one colour and none of the other, and the model itself saw the other
  colour on one of them. Only on the read the recognizer settles on, never while it weighs places for the board,
  and the read is then marked not reliable. Never write a second copy of the rule.
- **Two models are read together** (`packages/fenshot/src/models.ts`, 2026-12-20): `chess-tiles-v2` and
  `chess-tiles-print-v1` (the same network taught printed books: `tools/tile-classifier/README.md`), each
  square's likelihoods averaged (`readTogether`). Where the first model is sure of every square and the second
  names the same pieces, the read is as sure as the first was, so a site's board both agree on is answered as
  it was before. The second is optional for a site (`printModelUrl`).
- **A board no line is found of is looked for by its pattern and its frame** (`pattern.ts`, the `thorough`
  option of `recognizeGray`): for one picture a person is waiting on. It costs up to a tenth of a second where
  there is no board, so never on every page of a book.
- **No em dashes, en dashes or double hyphens in user-facing copy.** No
  false claims about competitors or about features fenshot does not have.
- **The chessboard is not in this repo.** Lightsquare, our own board, lives at
  `github.com/kibitzo/lightsquare` (local clone `~/git/lightsquare`). Never
  copy it in here: one home per project.
