# fenshot: notes for agents and contributors

This repo holds the open-source fenshot projects (MIT):

| Path | What |
|------|------|
| `packages/fenshot` | The recognizer: chess screenshot in, FEN out (npm `@scoriiu/fenshot`). **Recognizer only**, and a `v*` tag publishes it at once, with no approval step, to about 500 installs a day: never tag without the founder's word, never add anything else to it (0.1.7 and 0.1.8 carried the book reader by mistake, 2026-12-05, and were deprecated) |
| `apps/extension` | The browser extension (Chrome, Firefox, Edge): free and open source, built on the open recognizer only |
| `tools/benchmark` | The accuracy benchmark: cases, the scoring script, results |
| `tools/tile-classifier` | How the open model (`chess-tiles-v2`) was trained |

fenshot.com, its book reader and the store apps are developed in a separate, private repository (2026-12-21).
They use this recognizer from npm. Nothing from that repository is ever added here.

## Hard rules

- **Recognizer changes go through the benchmark** (`tools/benchmark/README.md`):
  score before and after on the same images; nothing that was right may
  become wrong; record the new numbers in `tools/benchmark/history.json`.
  Never train on benchmark images.
- **No em dashes, en dashes or double hyphens in user-facing copy.** No
  false claims about competitors or about features fenshot does not have.
- **The chessboard is not in this repo.** Lightsquare, our own board, lives at
  `github.com/kibitzo/lightsquare` (local clone `~/git/lightsquare`). Never
  copy it in here: one home per project.
