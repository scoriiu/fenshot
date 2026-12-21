/**
 * From the publishers' sample PDFs (harvest-fonts.ts): each diagram font's pieces as tiles, on a light and on a dark
 * square exactly as the publisher prints them, for the training boards; and every diagram's position, for tests.
 *
 *   npx tsx tools/tile-classifier/print/font-atlas.ts
 *
 * ChessBase's fonts name their pieces in the text (harvest-fonts.ts). The others (Linares, Zurich, New in Chess,
 * Gambit) use characters of their own: which piece a character is, is taken from what the models read on every
 * square it stands on, each piece given to one character of the light squares and one of the dark.
 * Out: .tmp/print/assets/pub-<family>/{L,D}_<class>.png, .tmp/pub/truth.json, .tmp/pub/mapping.json.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { execFileSync } from "child_process";
import { join } from "path";
import sharp from "sharp";
import * as ort from "onnxruntime-web";
import { rgbaToGray, extractTiles } from "@scoriiu/fenshot";

const LABELS = "1KQRBNPkqrbnp", DPI = 450, T = 128;
const diagrams = JSON.parse(readFileSync(".tmp/pub/diagrams.json", "utf8")) as { pdf: string; page: number; font: string; box: number[]; rows: string[] }[];
const familyOf = (pdf: string) => pdf.startsWith("everyman") || pdf.startsWith("russell") ? "linares" : pdf.startsWith("siles") ? "zurich" : pdf.startsWith("new-in-chess") ? "nic" : pdf.startsWith("gambit") ? "gambit"
  : pdf.startsWith("thinkers") || pdf.includes("openings_amateurs") ? "fritz" : "habsburg";
const models = await Promise.all(["packages/fenshot/model/chess-tiles-v2.onnx", ".tmp/tile-model-v3a/tilenet.onnx"].map((m) => ort.InferenceSession.create(readFileSync(m).buffer as ArrayBuffer, { executionProviders: ["wasm"] })));

mkdirSync(".tmp/pub/pages", { recursive: true });
function pageImage(pdf: string, n: number): string {
  const out = `.tmp/pub/pages/${pdf.replace(/[\/ ]/g, "_")}-${n}`;
  if (!existsSync(out + ".png")) execFileSync("pdftoppm", ["-r", String(DPI), "-f", String(n), "-l", String(n), "-gray", "-png", "-singlefile", join(".tmp/research/samples", pdf), out]);
  return out + ".png";
}

/** The board's box in a crop where it is expected `pad` from the top left, `side` wide: slid to where its squares fit. */
/** How far below the place the text gives a font sets its squares, in squares (measured on the files where every
 *  glyph was then read surely); sideways none does. The search is only around it. */
const DOWN: Record<string, number> = { habsburg: 0.46, fritz: 0.46, gambit: 0.31, nic: 0.13, linares: 0.24, zurich: 0.23 };

function aligned(gray: { data: Float32Array; width: number; height: number }, pad: number, side: number, down: number, right = 0.1): { x0: number; y0: number; x1: number; y1: number } | null {
  const f = 48 / (side / 8), w = Math.round(gray.width * f), h = Math.round(gray.height * f);
  // A small copy where a hatch has melted to grey: each pixel the mean of its block.
  const small = new Float32Array(w * h), count = new Float32Array(w * h);
  for (let y = 0; y < gray.height; y++) for (let x = 0; x < gray.width; x++) { const i = Math.min(h - 1, Math.floor(y * f)) * w + Math.min(w - 1, Math.floor(x * f)); small[i] += gray.data[y * gray.width + x]; count[i]++; }
  for (let i = 0; i < small.length; i++) small[i] = count[i] ? small[i] / count[i] : 255;
  const sq = 48, reach = Math.round(sq * 0.1), p0 = pad * f, patch = 7, inset = 2, dy0 = Math.round(down * sq);
  let best = -Infinity, bx = 0, by = 0;
  for (let dy = dy0 - reach; dy <= dy0 + reach; dy++) {
    for (let dx = -reach; dx <= Math.round(sq * right); dx++) {
      // Every dark square's corners as dark as each other, every light square's as white: a frame or a row of
      // pieces under the corners of some squares only is not the board's place.
      const sum = [0, 0], sq2 = [0, 0];
      for (let r = 0; r < 8; r++) for (let cI = 0; cI < 8; cI++) {
        const x = Math.round(p0 + dx + cI * sq), y = Math.round(p0 + dy + r * sq), g = (r + cI) % 2;
        let dark = 0, n = 0;
        for (const [ox, oy] of [[inset, inset], [sq - inset - patch, inset], [inset, sq - inset - patch], [sq - inset - patch, sq - inset - patch]]) {
          for (let yy = 0; yy < patch; yy += 2) for (let xx = 0; xx < patch; xx += 2) { const X = x + ox + xx, Y = y + oy + yy; dark += X >= 0 && Y >= 0 && X < w && Y < h ? 255 - small[Y * w + X] : 0; n++; }
        }
        dark /= n;
        sum[g] += dark; sq2[g] += dark * dark;
      }
      const mean = [sum[0] / 32, sum[1] / 32], dev = [Math.sqrt(Math.max(0, sq2[0] / 32 - mean[0] ** 2)), Math.sqrt(Math.max(0, sq2[1] / 32 - mean[1] ** 2))];
      const score = mean[1] - mean[0] - (dev[0] + dev[1]);
      if (score > best) { best = score; bx = dx; by = dy; }
    }
  }

  const x0 = pad + bx / f, y0 = pad + by / f;
  return { x0, y0, x1: x0 + side, y1: y0 + side };
}

type Seen = { family: string; pdf: string; token: string; dark: boolean; tile: Buffer; probs: Float32Array };
const seen: Seen[] = [], boards: { pdf: string; page: number; family: string; tokens: string[]; box: number[] }[] = [];
let skipped = 0;
for (const d of diagrams) {
  const k = DPI / 72, side = (d.box[2] - d.box[0]) * k, pad = side * 0.12;
  const img = sharp(pageImage(d.pdf, d.page)), meta = await img.metadata();
  const left = Math.max(0, Math.round(d.box[0] * k - pad)), top = Math.max(0, Math.round(d.box[1] * k - pad));
  const width = Math.min(meta.width! - left, Math.round(side + 2 * pad)), height = Math.min(meta.height! - top, Math.round(side + 2 * pad));
  const crop = await sharp(pageImage(d.pdf, d.page)).extract({ left, top, width, height }).ensureAlpha().raw().toBuffer();
  const gray = rgbaToGray(new Uint8ClampedArray(crop), width, height);
  // The text says how large the board is and about where; where exactly (a font sets its squares a little off
  // the line of text) is found by trying every place near: the dark squares' corners are dark, the light ones' white.
  // Everyman's cut of Linares sets its squares up to a third of a square to the right of where its text says.
  const c = aligned(gray, pad, side, DOWN[familyOf(d.pdf)], d.pdf.startsWith("everyman") ? 0.45 : 0.1);
  if (!c) { skipped++; continue; }
  const tiles = extractTiles(gray, c), input = new ort.Tensor("float32", tiles, [64, 1024]);
  const outs = await Promise.all(models.map(async (m) => (await m.run({ tiles: input })).probs.data as Float32Array));
  const tokens = d.rows.flatMap((r) => r.split(","));
  const sq = (c.x1 - c.x0) / 8, family = familyOf(d.pdf);
  for (let j = 0; j < 64; j++) {
    const row = j >> 3, col = j & 7, a1 = (7 - row) * 8 + col;
    const probs = new Float32Array(13);
    for (let cl = 0; cl < 13; cl++) probs[cl] = (outs[0][a1 * 13 + cl] + outs[1][a1 * 13 + cl]) / 2;
    const tile = await sharp(crop, { raw: { width, height, channels: 4 } }).extract({ left: Math.min(width - Math.floor(sq), Math.max(0, Math.round(c.x0 + col * sq))), top: Math.min(height - Math.floor(sq), Math.max(0, Math.round(c.y0 + row * sq))), width: Math.floor(sq), height: Math.floor(sq) }).resize(T, T).greyscale().png().toBuffer();
    seen.push({ family, pdf: d.pdf, token: tokens[j], dark: (row + col) % 2 === 1, tile, probs });
  }
  boards.push({ pdf: d.pdf, page: d.page, family, tokens, box: [left + c.x0, top + c.y0, left + c.x1, top + c.y1].map((v) => v / k) });
}
console.log(`${boards.length} diagrams cut, ${skipped} skipped (board not found where the text says)`);

// A font's characters differ from one PDF to the next (each file carries its own cut of the font), so which piece
// a character is, is settled file by file. LABELED: what a person saw on the sheet of a file's glyphs, when the
// models were not sure (.tmp/pub/labels.json: { "<pdf>": { "L#4b": "K", ... } }).
const LABELED: Record<string, Record<string, string>> = existsSync(".tmp/pub/labels.json") ? JSON.parse(readFileSync(".tmp/pub/labels.json", "utf8")) : {};
const mapping: Record<string, Record<string, string>> = {};
for (const pdf of [...new Set(seen.map((s) => s.pdf))]) {
  const mine = seen.filter((s) => s.pdf === pdf), map: Record<string, string> = {};
  for (const dark of [false, true]) {
    const tokens = [...new Set(mine.filter((s) => s.dark === dark).map((s) => s.token))];
    for (const t of tokens.filter((t) => t.startsWith("="))) map[`${dark ? "D" : "L"}${t}`] = t.slice(1);
    const free = tokens.filter((t) => !t.startsWith("="));
    const score = free.map((t) => { const of = mine.filter((s) => s.dark === dark && s.token === t), sum = new Float32Array(13); for (const s of of) s.probs.forEach((p, i) => (sum[i] += p / of.length)); return sum; });
    const pairs = free.flatMap((t, i) => [...score[i]].map((p, cl) => ({ t, cl, p }))).sort((a, b) => b.p - a.p);
    const usedT = new Set<string>(), usedC = new Set<number>();
    for (const { t, cl, p } of pairs) {
      if (usedT.has(t) || usedC.has(cl)) continue;
      usedT.add(t); usedC.add(cl);
      map[`${dark ? "D" : "L"}${t}`] = LABELS[cl] + (p < 0.5 ? "?" : "");
    }
  }
  Object.assign(map, LABELED[pdf] ?? {});
  mapping[pdf] = map;
  const unsure = Object.entries(map).filter(([, v]) => v.endsWith("?"));
  console.log(pdf.padEnd(46), "diagrams", boards.filter((b) => b.pdf === pdf).length, "| glyphs", Object.keys(map).length, "| unsure", unsure.length);
  if (unsure.length) {
    // A sheet of the file's glyphs for a person to name: light squares' first, in the order of glyphs.json.
    const keys = Object.keys(map).sort(), tiles = keys.map((k) => mine.find((s) => `${s.dark ? "D" : "L"}${s.token}` === k)!.tile);
    await sharp({ create: { width: 13 * T, height: 2 * T, channels: 3, background: "#fff" } }).composite(tiles.map((input, i) => ({ input, left: (i % 13) * T, top: Math.floor(i / 13) * T }))).png().toFile(`.tmp/pub/glyphs-${pdf.replace(/\W/g, "_")}.png`);
    writeFileSync(`.tmp/pub/glyphs-${pdf.replace(/\W/g, "_")}.json`, JSON.stringify(keys.map((k) => [k, map[k]])));
  }
}
for (const family of [...new Set(seen.map((s) => s.family))]) {
  const dir = `.tmp/print/assets/pub-${family}`;
  mkdirSync(dir, { recursive: true });
  const have = new Set<string>();
  for (const s of seen.filter((x) => x.family === family)) {
    const label = mapping[s.pdf][`${s.dark ? "D" : "L"}${s.token}`];
    if (!label || label.endsWith("?")) continue;
    const name = `${s.dark ? "D" : "L"}_${LABELS.indexOf(label[0])}.png`;
    if (have.has(name)) continue;
    have.add(name);
    writeFileSync(join(dir, name), s.tile);
  }
  const missing = [..."LD"].flatMap((sq) => [...LABELS].map((l, i) => (have.has(`${sq}_${i}.png`) ? "" : `${sq}:${l}`))).filter(Boolean);
  console.log("family", family.padEnd(9), "| missing", missing.join(" ") || "none");
}
writeFileSync(".tmp/pub/mapping.json", JSON.stringify(mapping, null, 1));
const placementOf = (cells: string[]) => Array.from({ length: 8 }, (_, r) => cells.slice(r * 8, r * 8 + 8).join("").replace(/1+/g, (m) => String(m.length))).join("/");
writeFileSync(".tmp/pub/truth.json", JSON.stringify(boards.map((b) => ({ pdf: b.pdf, page: b.page, family: b.family, box: b.box, placement: placementOf(b.tokens.map((t, j) => (mapping[b.pdf][`${((j >> 3) + (j & 7)) % 2 === 1 ? "D" : "L"}${t}`] ?? "?")[0])) }))));
