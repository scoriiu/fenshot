/**
 * The search for diagrams, in a worker of its own (founder 2026-12-05: searching a book made the page stutter,
 * 172 freezes of over 0.2 s on a book of 196 pages, because the board finder and the model ran on the thread that
 * also scrolls the page). A site starts it with a file of one line, `import "@kibitzo/chess-book-reader/worker"`,
 * so that its own bundler builds the worker. One job at a time, in the order they arrive: the page decides the
 * order (useDiagrams).
 */
import { extractTiles, probsToPlacement, recognizeGray, rgbaToGray } from "@scoriiu/fenshot";
import { findDiagrams, readAt, readBox, type Scanner } from "./find";
import { readFigure, type Classify } from "./figure";
import type { Ask, Recognition, Tell } from "./protocol";

type Ort = typeof import("onnxruntime-web");
type Model = { ort: Ort; session: import("onnxruntime-web").InferenceSession };
const scope = self as unknown as { onmessage: ((e: MessageEvent<Ask>) => void) | null; postMessage(message: Tell): void };
/** The recognizer looks at a picture no larger than this (as @scoriiu/fenshot's own recognize does). */
const MAX_DIM = 1600;

let model: Promise<Model> | null = null;
let recognition: Recognition | null = null;
function load({ modelUrl, wasmPaths }: Recognition): Promise<Model> {
  return (model ??= (async () => {
    // The plain wasm build, as the recognizer itself loads it.
    const ort = (await import("onnxruntime-web/wasm")) as unknown as Ort;
    ort.env.wasm.wasmPaths = wasmPaths;
    return { ort, session: await ort.InferenceSession.create(modelUrl, { executionProviders: ["wasm"] }) };
  })());
}

const frame = new OffscreenCanvas(1, 1);
const scanner: Scanner = {
  async recognize(source) {
    // A model that did not load (the network) is asked for again by the next page.
    if (!model && recognition) void load(recognition).catch(() => { model = null; });
    if (!model) throw new Error("the search worker was not started");
    const k = Math.min(1, MAX_DIM / Math.max(source.width, source.height));
    const width = Math.round(source.width * k), height = Math.round(source.height * k);
    frame.width = width;
    frame.height = height;
    const pen = frame.getContext("2d", { willReadFrequently: true });
    if (!pen) return null;
    pen.drawImage(source, 0, 0, width, height);
    const gray = rgbaToGray(pen.getImageData(0, 0, width, height).data, width, height);
    const { ort, session } = await model;
    const scan = await recognizeGray(gray, async (corners) => {
      const out = await session.run({ tiles: new ort.Tensor("float32", extractTiles(gray, corners), [64, 1024]) });
      return probsToPlacement(out["probs"].data as Float32Array);
    });
    return scan && { ...scan, frame: { width, height } };
  },
};

const classify: Classify = async (greys, corners) => {
  if (!model && recognition) void load(recognition).catch(() => { model = null; });
  if (!model) throw new Error("the search worker was not started");
  const { ort, session } = await model;
  const out = await session.run({ tiles: new ort.Tensor("float32", extractTiles(greys, corners), [64, 1024]) });
  return out["probs"].data as Float32Array;
};

/** The picture as a canvas the search may draw over and read pixels from. */
function canvasOf(bitmap: ImageBitmap): OffscreenCanvas {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext("2d", { willReadFrequently: true })?.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

async function answer(ask: Ask): Promise<void> {
  if (ask.type === "init") { recognition = ask.recognition; void load(recognition).catch(() => { model = null; }); return; }
  const page = canvasOf(ask.bitmap);
  if (ask.type === "page") {
    const diagrams = await findDiagrams(scanner, page, (diagram) => scope.postMessage({ type: "found", id: ask.id, diagram }), ask.hints);
    scope.postMessage({ type: "page", id: ask.id, diagrams });
  } else {
    const diagram = ask.type === "at" ? await readAt(scanner, page, ask.fx, ask.fy) : ask.type === "box" ? await readBox(scanner, page, ask.box) : await readFigure(classify, page, ask.at);
    scope.postMessage({ type: "read", id: ask.id, diagram });
  }
}

let line: Promise<void> = Promise.resolve();
scope.onmessage = (e) => {
  const ask = e.data;
  line = line.then(() => answer(ask)).catch((err: unknown) => {
    if (ask.type !== "init") scope.postMessage({ type: "error", id: ask.id, message: String(err) });
  });
};
