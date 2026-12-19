import { placementToFen } from "@scoriiu/fenshot";
import type { Spot } from "./useDiagrams";

/**
 * A book's diagrams as one file, to take to another program: a PGN of positions (one game per diagram, set up
 * from its FEN, no moves), or a plain list of FENs, one per line. In the order of the book.
 *
 * A diagram with no king of one colour, or two, is left out: a program that reads the file refuses the position,
 * and many refuse the whole file with it. A diagram the reader should check (read with low confidence) is kept
 * and says so in the PGN.
 */
/** Under this, the least sure square of a diagram makes the board say "check it" (BoardPanel's own limit). */
const UNSURE = 0.7;

export interface Exported { page: number; number: number; fen: string; unsure: boolean; where: string }

const count = (placement: string, piece: string) => placement.split(piece).length - 1;

/** The diagrams a file can hold, each with its number in the book (1-based, as the bar counts them). */
export function exportable(spots: readonly Spot[]): Exported[] {
  return spots
    .map(({ page, diagram, where }, i) => ({ page, number: i + 1, placement: diagram.placement, fen: placementToFen(diagram.placement, diagram.turn ?? "w"), unsure: diagram.min < UNSURE, where: where ?? `page ${page}` }))
    .filter((d) => count(d.placement, "K") === 1 && count(d.placement, "k") === 1)
    .map(({ page, number, fen, unsure, where }) => ({ page, number, fen, unsure, where }));
}

const tag = (name: string, value: string) => `[${name} "${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`;

export function pgnOf(book: string, spots: readonly Spot[]): string {
  return exportable(spots).map((d) => [
    tag("Event", book),
    tag("Site", d.where.charAt(0).toUpperCase() + d.where.slice(1)),
    tag("Round", String(d.number)),
    tag("White", "?"),
    tag("Black", "?"),
    tag("Result", "*"),
    tag("SetUp", "1"),
    tag("FEN", d.fen),
    "",
    `{ Diagram ${d.number}, ${d.where.replace(/[{}]/g, "")}.${d.unsure ? " fenshot was not sure of this diagram: check it against the book." : ""} } *`,
    "",
  ].join("\n")).join("\n");
}

export function fenListOf(spots: readonly Spot[]): string {
  return exportable(spots).map((d) => d.fen).join("\n") + "\n";
}

/** A name a file can have on any system, from the book's. */
export const fileNameFor = (book: string, ending: string) => `${book.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "book"}${ending}`;

/** Hand the reader a file made here: nothing leaves the browser. */
export function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
