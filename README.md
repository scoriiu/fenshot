# fenshot

**Screenshot in. FEN out.**

A free, offline, open-source alternative to chessvision.ai: chess screenshot to FEN in your browser, plus a browser extension that reads any board on screen, and whole games from move lists, in one click.

[![CI](https://github.com/scoriiu/fenshot/actions/workflows/ci.yml/badge.svg)](https://github.com/scoriiu/fenshot/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40scoriiu%2Ffenshot)](https://www.npmjs.com/package/@scoriiu/fenshot)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Paste any chessboard screenshot, a chess.com game, a Lichess puzzle, a diagram from a chess book, a position from a reddit thread, and get the position as a FEN, entirely in your browser. No account, no upload, nothing leaves the page.

The recognition itself runs 100% client-side. The fenshot.com website uses self-hosted, cookieless [OpenPanel](https://openpanel.dev) for anonymous page-view counts (no personal data, no third parties, and never your images or positions). The browser extension contains no analytics at all.

**[Try it live →](https://fenshot.com/)**

**Browser extension** (reads the board on any page in one click, and whole games from move lists on pages like chessgames.com): [Chrome](https://chromewebstore.google.com/detail/fenshot-chess-board-to-fe/fpkdijjlnafehkdkjmkppcekocjdomkc) · [Firefox](https://addons.mozilla.org/en-US/firefox/addon/fenshot/) · [Edge](https://microsoftedge.microsoft.com/addons/detail/fenshot-chess-board-to-f/cjcpedpebpfcedbcfejppadobfohbaif), source in [`apps/extension`](apps/extension)

## How it works

| Your screenshot | | What fenshot reads |
|:---:|:---:|:---:|
| <img src="packages/fenshot/tests/fixtures/lichess-italian-black.png" width="360" alt="Lichess screenshot from Black's point of view" /> | **→** | `r1bqk1nr/pppp1ppp/2n5/`<br/>`2b1p3/2B1P3/5N2/`<br/>`PPPP1PPP/RNBQK2R` |

The screenshot above is from **Black's point of view**; fenshot detects that from pawn-advance direction and flips the read automatically. One click later the position is open on [Lichess analysis](https://lichess.org/analysis) or the board editor.

Under the hood:

1. **Board detection** finds the board in the image via gradient peak analysis. It started from `chessboard_finder.py` in [tensorflow_chessbot](https://github.com/Elucidation/tensorflow_chessbot) (MIT) and extends it with square-board reconstruction from a single clean axis, sub-grid extent arbitration, an empty-board rescan, signed checkerboard correlation, and one-tile parity repair, which is what lets it read page-wide screenshots, book diagrams, and low-contrast themes the original could not.
2. **Tile classification** reads the 64 squares with a compact CNN (~330k params, 1.3 MB ONNX) running on onnxruntime-web, WASM in the browser.
3. **Alignment arbitration** classifies both the detected corners and a checkerboard grid-snap candidate; the read with higher mean confidence wins. This is what makes book diagrams work.
4. **Orientation resolution** detects Black-point-of-view screenshots from pawn-advance direction and flips the read.
5. **Honesty contract**: every result carries per-tile confidence. Unreliable reads say so instead of returning a silently wrong FEN.

### Why the classifier is different

The classic open-source model (tensorflow_chessbot) was trained on a narrow theme set: it confuses queens and kings on chess.com themes and cannot read book diagrams. fenshot's classifier was trained **from scratch on a fully synthetic corpus**: known positions rendered across ~72 piece sets and ~55 board themes, plus procedural flat boards and hatched book-diagram styles, with real-world degradations baked in (JPEG artifacts, blur, dimming overlays, resize round-trips, corner jitter). Every tile's label is true by construction, and training tiles flow through the exact same extraction code that runs in production, zero train/serve skew.

On the real-screenshot eval set, the legacy model misread up to 34 tiles per board. fenshot ships at **zero wrong tiles on every positive case**, with negatives (no board in the image) still correctly rejected.

The model is reproducible, not just downloadable: the full training pipeline (asset fetcher, corpus generator, training script, and the real-pipeline eval gate) lives in [`tools/tile-classifier`](tools/tile-classifier).

## Use it as a library

The recognition engine is published as [`@scoriiu/fenshot` on npm](https://www.npmjs.com/package/@scoriiu/fenshot):

```bash
npm install @scoriiu/fenshot onnxruntime-web
```

```ts
import { createRecognizer, resolveOrientation, placementToFen } from "@scoriiu/fenshot";

const recognizer = createRecognizer({
  modelUrl: "/models/chess-tiles-v2.onnx",   // shipped in the package under model/
  wasmPaths: "/ort/",                        // onnxruntime-web wasm assets
});

const result = await recognizer.recognize(file); // File | Blob | HTMLImageElement | ImageBitmap
if (result?.reliable) {
  const { placement } = resolveOrientation(result.placement);
  console.log(placementToFen(placement, "w"));
}
```

Full API docs, asset-serving notes, and bundler specifics: [packages/fenshot/README.md](packages/fenshot/README.md).

## Repo layout

| Path | What |
|------|------|
| `packages/fenshot` | The npm package: detection, classification, FEN composition, golden regression tests |
| `apps/extension` | The browser extension (Chrome + Firefox + Edge): one-click scan of the visible page, plus whole-game import from move lists |

## Development

```bash
npm install
npm test              # golden regression suite (29 tests, real screenshots)
npm run build         # build the package
```

The test suite includes golden fixtures produced by the python reference pipeline and real screenshots with known FENs; the detector, the tile tensors, and the end-to-end reads are all locked.

## What is open

- **Open, MIT, here:** the recognizer (`packages/fenshot`: board finding, both models, the queen read in the wrong colour set right, the board found by its frame or its pattern), the training pipeline for both models (`tools/tile-classifier`), the benchmark (`tools/benchmark`) and the browser extension (`apps/extension`).
- **Free to use, not open:** the [fenshot.com](https://fenshot.com/) site and its book reader. Reading stays on your device there too, and the site stays free.
- **Developed privately since 21 December 2026:** the book reader and what is built on top of the recognizer for whole books. Its last open version is [`@kibitzo/chess-book-reader` 0.3.2](https://www.npmjs.com/package/@kibitzo/chess-book-reader) on npm, MIT.
- **Models:** the two models in this repo (`chess-tiles-v2`, `chess-tiles-print-v1`) are MIT. Newer models that fenshot.com serves, such as the one for books scanned in black and white, are not in this repo and are under the [PolyForm Noncommercial License 1.0.0](https://fenshot.com/models-license.txt): free for noncommercial use, commercial use by permission.
- **On npm:** `@scoriiu/fenshot` is behind this repo. The model for printed books, the queen rule and the frame and pattern finding are here and not yet in a published version: install from this repo to use them.

## Credits

- Board detection algorithm: [Elucidation/tensorflow_chessbot](https://github.com/Elucidation/tensorflow_chessbot) (MIT).
- Piece sets and board themes used as training input: lichess ([lila](https://github.com/lichess-org/lila), free licenses). The corpus also includes other sites' themes so the recognizer reads their screenshots too; those assets are training input only and are never redistributed, only trained weights ship.
- Piece images on fenshot.com and in the browser extension: the Kibitzo chess pieces, our own ([kibitzo.com](https://kibitzo.com/?utm_source=fenshot&utm_medium=github&utm_campaign=readme), © 2026 Danubian Research AG, CC BY 4.0: [notice](apps/extension/src/pieces-svg/NOTICE.md)).
- Built and maintained by [kibitzo.com](https://kibitzo.com/?utm_source=fenshot&utm_medium=github&utm_campaign=readme). See "What is open" below.

## License

[MIT](LICENSE), © 2026 Danubian Research AG, Zug, Switzerland.

The name fenshot and its logo are trademarks of Danubian Research AG and are not covered by the MIT license: a fork is welcome, under its own name.
