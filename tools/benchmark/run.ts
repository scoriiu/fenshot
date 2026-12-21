/**
 * Scores the shipping recognizer on the benchmark built by build.ts.
 *
 *   npx tsx tools/benchmark/run.ts [--cases tools/benchmark/cases.json] [--images .tmp/benchmark/images]
 *                                  [--models a.onnx[,b.onnx]] [--quick] [--out results.json]
 *
 * Runs the same pipeline the website and the extension run (recognizeGray:
 * detect, arbitrate, classify, rescan; the confidence floor that decides
 * whether the user is warned) with the shipping model, and writes
 * results.json next to the cases: one line per image, plus the summary the
 * accuracy page shows.
 *
 * "Warned" means what the user sees: the low-confidence warning, or the
 * "not a legal position, fix it in the editor" warning that the website and
 * the extension show when chess.js rejects the position (a missing king, a
 * pawn on the back rank).
 *
 * Outcomes for an image with a board:
 *   exact           every square right, no warning
 *   exact-warned    every square right, but the user is told to check
 *   wrong-warned    some square wrong, and the user is told to check
 *   wrong-silent    some square wrong, no warning (the failure that matters)
 *   missed          no board found
 * For an image without a board:
 *   rejected        no board found (web app), or an impossible read the extension discards
 *   warned          a board is claimed, with a warning
 *   false-board     a board is claimed with no warning
 */

import { readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import sharp from "sharp";
import * as ort from "onnxruntime-web";
import { Chess } from "chess.js";
import { recognizeGray, rgbaToGray, extractTiles, readTogether, flipPlacement, resolveOrientation, placementToFen, type BoardCorners } from "@scoriiu/fenshot";
import type { Case } from "./build";

const MAX_DETECT_DIM = 1600;
const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : fallback;
};
/** The models the site reads together, or others to be scored against them: --models <onnx>[,<onnx>]. */
const MODELS = arg("--models", "packages/fenshot/model/chess-tiles-v2.onnx,packages/fenshot/model/chess-tiles-print-v1.onnx").split(",");
/** --quick: as a book's pages are searched, without the last look for a board no line was found of (pattern.ts). */
const THOROUGH = !process.argv.includes("--quick");
const CASES = arg("--cases", "tools/benchmark/cases.json");
const IMAGES = arg("--images", ".tmp/benchmark/images");
const OUT = arg("--out", join(dirname(CASES), "results.json"));

type Outcome = "exact" | "exact-warned" | "wrong-warned" | "wrong-silent" | "missed" | "rejected" | "warned" | "false-board";

async function loadGray(path: string) {
  const img = sharp(path, { animated: false });
  const meta = await img.metadata();
  const scale = Math.min(1, MAX_DETECT_DIM / Math.max(meta.width || 1, meta.height || 1));
  const w = Math.round((meta.width || 1) * scale);
  const h = Math.round((meta.height || 1) * scale);
  const rgba = await sharp(path, { animated: false }).resize(w, h).ensureAlpha().raw().toBuffer();
  return rgbaToGray(new Uint8ClampedArray(rgba), w, h);
}

function wrongSquares(got: string, want: string): string[] {
  const expand = (p: string) => p.split("/").map((row) => row.replace(/\d/g, (d) => "1".repeat(parseInt(d, 10))));
  const g = expand(got);
  const w = expand(want);
  const wrong: string[] = [];
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      if (g[r]?.[f] !== w[r][f]) wrong.push(`${String.fromCharCode(97 + f)}${8 - r}:${g[r]?.[f] ?? "?"}>${w[r][f]}`);
    }
  }
  return wrong;
}

interface Scored { file: string; source: string; outcome: Outcome; wrong: string[]; minConfidence: number | null; reliable?: boolean; legal?: boolean; ms: number }

/** The same check the website and the extension run before they show a result. */
function isLegal(placement: string): boolean {
  try {
    new Chess(placementToFen(placement, "w"));
    return true;
  } catch {
    return false;
  }
}

async function score(sessions: ort.InferenceSession[], c: Case): Promise<Scored> {
  const t0 = performance.now();
  const gray = await loadGray(join(IMAGES, c.file));
  const classify = async (corners: BoardCorners) => {
    const tiles = new ort.Tensor("float32", extractTiles(gray, corners), [64, 1024]);
    const seen: Float32Array[] = [];
    for (const session of sessions) seen.push((await session.run({ tiles })).probs.data as Float32Array);
    return readTogether(seen);
  };
  // As the website and the extension ask: a person is waiting on this one picture.
  const result = await recognizeGray(gray, classify, { thorough: THOROUGH });
  const ms = Math.round(performance.now() - t0);
  const base = { file: c.file, source: c.source, ms };
  const oriented = result && resolveOrientation(result.placement).orientation === "black" ? flipPlacement(result.placement) : result?.placement;
  const legal = oriented ? isLegal(oriented) : false;
  const clean = !!result && result.reliable && legal;
  const detail = { minConfidence: result ? Number(result.minConfidence.toFixed(4)) : null, reliable: result?.reliable, legal: result ? legal : undefined };
  if (c.placement === null) {
    const outcome: Outcome = !result || !result.plausible ? "rejected" : clean ? "false-board" : "warned";
    return { ...base, outcome, wrong: [], ...detail };
  }
  if (!result || !oriented) return { ...base, outcome: "missed", wrong: [], minConfidence: null };
  const wrong = wrongSquares(oriented, c.placement);
  const outcome: Outcome = wrong.length === 0 ? (clean ? "exact" : "exact-warned") : clean ? "wrong-silent" : "wrong-warned";
  return { ...base, outcome, wrong, ...detail };
}

function tally(rows: Scored[]) {
  const count = (o: Outcome) => rows.filter((r) => r.outcome === o).length;
  const outcomes = ["exact", "exact-warned", "wrong-warned", "wrong-silent", "missed", "rejected", "warned", "false-board"] as Outcome[];
  return { images: rows.length, ...Object.fromEntries(outcomes.map((o) => [o, count(o)]).filter(([, n]) => (n as number) > 0)) };
}

function summarize(cases: Case[], rows: Scored[]) {
  const byFile = new Map(cases.map((c) => [c.file, c]));
  const group = (key: (c: Case) => string | null) => {
    const groups: Record<string, Scored[]> = {};
    for (const r of rows) {
      const k = key(byFile.get(r.file)!);
      if (k !== null) (groups[k] ??= []).push(r);
    }
    return Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, tally(v)]));
  };
  const positives = rows.filter((r) => byFile.get(r.file)!.placement !== null);
  return {
    model: MODELS.map((m) => m.split("/").pop()!.replace(".onnx", "")).join(" + "),
    withBoard: tally(positives),
    withoutBoard: tally(rows.filter((r) => byFile.get(r.file)!.placement === null)),
    bySource: group((c) => c.source),
    byPhase: group((c) => c.phase),
    byTraining: group((c) => (c.seenInTraining === null ? null : c.seenInTraining ? "artwork seen in training" : "artwork never seen in training")),
    medianMs: positives.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(positives.length / 2)] ?? null,
  };
}

async function main() {
  const { built, cases } = JSON.parse(readFileSync(CASES, "utf8")) as { built: string; cases: Case[] };
  const sessions = await Promise.all(MODELS.map((m) => ort.InferenceSession.create(readFileSync(m).buffer as ArrayBuffer, { executionProviders: ["wasm"] })));
  const rows: Scored[] = [];
  for (const c of cases) {
    const r = await score(sessions, c);
    rows.push(r);
    if (r.outcome !== "exact" && r.outcome !== "rejected") console.log(r.outcome.padEnd(13), c.file, r.minConfidence ?? "", r.wrong.slice(0, 6).join(" "));
  }
  const summary = summarize(cases, rows);
  writeFileSync(OUT, JSON.stringify({ built, scored: new Date().toISOString().slice(0, 10), summary, results: rows }, null, 1) + "\n");
  console.log(JSON.stringify(summary, null, 2));
}

main();
