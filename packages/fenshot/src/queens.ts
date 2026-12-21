/**
 * A queen read in the wrong colour, set right.
 *
 * Two queens of one colour and none of the other is nearly always one
 * queen read in the wrong colour: an old print draws the two much alike,
 * and a white queen on a hatched or dotted dark square looks dark. The
 * model usually still saw the other colour there as its second choice,
 * and that is what decides which of the two is turned.
 *
 * A reader's report, 2026-12-19: a white queen on a dotted dark square
 * shown as a second black one. The model saw the white queen there at 7%
 * and at 0.1% on the real black queen.
 *
 * It is a rule about chess, not about pixels, so it is kept narrow:
 *  - only when a side has exactly two queens and the other has none;
 *  - only when the model itself saw the other colour on one of them:
 *    at QUEEN_SEEN or more, or at QUEEN_GLIMPSED or more when that is
 *    QUEEN_CLEARER times likelier than on the other queen. A screenshot
 *    of a real game with two queens of one colour (a promotion) is read
 *    with both queens sure, and is left alone;
 *  - only on the read the recognizer settles on, never while it weighs
 *    several places for the board (recognize.ts): a read is weighed as
 *    the model gave it;
 *  - the read is then marked not reliable, so the apps ask the user to
 *    check: the colour is the rule's, not the model's.
 */
import { LABELS, placementOfTiles, type RecognitionResult } from "./fen";

const WHITE_QUEEN = LABELS.indexOf("Q");
const BLACK_QUEEN = LABELS.indexOf("q");
export const QUEEN_SEEN = 0.1;
export const QUEEN_GLIMPSED = 0.03;
export const QUEEN_CLEARER = 3;

/** The queen to turn, from the tiles' classes (indices into LABELS, A1
 *  first) and the model's likelihoods: its tile and the queen it is. Null
 *  when no queen is to be turned. */
export function queenToTurn(tiles: number[], probs: Float32Array): { at: number; to: number } | null {
  for (const [mine, other] of [[WHITE_QUEEN, BLACK_QUEEN], [BLACK_QUEEN, WHITE_QUEEN]]) {
    const on: number[] = [];
    for (let i = 0; i < 64; i++) if (tiles[i] === mine) on.push(i);
    if (on.length !== 2 || tiles.includes(other)) continue;
    const seen = (i: number) => probs[i * 13 + other];
    const [turn, stay] = seen(on[0]) > seen(on[1]) ? on : [on[1], on[0]];
    if (seen(turn) >= QUEEN_SEEN || (seen(turn) >= QUEEN_GLIMPSED && seen(turn) >= seen(stay) * QUEEN_CLEARER)) {
      return { at: turn, to: other };
    }
  }
  return null;
}

/** The read with its queen turned, when it carries the model's
 *  likelihoods (probsToPlacement keeps them) and the rule applies. The
 *  turned tile is as sure as the model was that a queen stands there, of
 *  either colour. */
export function withQueenTurned<T extends RecognitionResult>(read: T): T {
  const { probs } = read;
  if (!probs || read.queenTurned !== undefined) return read;
  const tiles: number[] = [];
  for (let i = 0; i < 64; i++) {
    let top = 0;
    for (let c = 1; c < 13; c++) if (probs[i * 13 + c] > probs[i * 13 + top]) top = c;
    tiles.push(top);
  }
  if (placementOfTiles(tiles) !== read.placement) return read;
  const turned = queenToTurn(tiles, probs);
  if (!turned) return read;
  tiles[turned.at] = turned.to;
  const confidences = [...read.confidences];
  confidences[turned.at] = probs[turned.at * 13 + WHITE_QUEEN] + probs[turned.at * 13 + BLACK_QUEEN];
  return {
    ...read,
    placement: placementOfTiles(tiles),
    confidences,
    minConfidence: Math.min(...confidences),
    meanConfidence: confidences.reduce((a, b) => a + b, 0) / confidences.length,
    queenTurned: turned.at,
  };
}
