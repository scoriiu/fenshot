/**
 * Two classifiers read as one.
 *
 * chess-tiles-v2 was trained on the sites' boards (72 piece sets, 55 board themes) and one kind of hatched
 * print. chess-tiles-print-v1 is the same network taught printed books as well: 38 diagram fonts with their
 * own hatched, dotted and grey dark squares, the fonts of publishers' sample chapters, frames of ink around
 * the board, and what print and a scan do to a page (tools/tile-classifier/README.md). Taught alone, it read
 * books better and screenshots a little worse (of 1,028 benchmark and Reddit images, 9 that were right came
 * out wrong). Read together, the two keep what each knows: measured 2026-12-20 against chess-tiles-v2 alone,
 * nothing that was right came out wrong (tools/benchmark/history.json).
 *
 * The cost is a second read of the 64 tiles (about 15 ms more a picture, at the median) and a second file of
 * 1.3 MB.
 */
import { probsToPlacement, type RecognitionResult } from "./fen";
import { CONFIDENCE_FLOOR } from "./recognize";

/** Every square's likelihoods, the models' averaged. */
export function together(seen: Float32Array[]): Float32Array {
  if (seen.length === 1) return seen[0];
  const out = new Float32Array(seen[0].length);
  for (const probs of seen) for (let i = 0; i < out.length; i++) out[i] += probs[i] / seen.length;
  return out;
}

/**
 * What the models read on a board, together: the averaged likelihoods' pieces. Where the first model is sure
 * of every square and the others name the same pieces, the read is as sure as the first model was: the
 * second's doubt about a site's look it was taught less of is no reason to ask the user to check a read both
 * agree on. Such a board is then answered exactly as it was before there was a second model.
 */
export function readTogether(seen: Float32Array[]): RecognitionResult {
  const read = probsToPlacement(together(seen));
  if (seen.length === 1) return read;
  const first = probsToPlacement(seen[0]);
  if (first.minConfidence < CONFIDENCE_FLOOR || first.placement !== read.placement) return read;
  if (seen.slice(1).some((probs) => probsToPlacement(probs).placement !== first.placement)) return read;
  return { ...read, minConfidence: Math.max(read.minConfidence, first.minConfidence) };
}
