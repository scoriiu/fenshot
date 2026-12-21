/**
 * The diagrams set in a chess font in the publishers' own sample PDFs: where each stands on its page and which
 * glyph (the font's character) is on each of its 64 squares. Out: .tmp/pub/diagrams.json.
 *
 *   npx tsx tools/tile-classifier/print/harvest-fonts.ts
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const ROOT = ".tmp/research/samples";
type Glyph = { ch: string; x: number; y: number; size: number; font: string };
const out: { pdf: string; page: number; font: string; box: number[]; pageSize: number[]; rows: string[] }[] = [];

for (const pub of readdirSync(ROOT)) {
  if (!statSync(join(ROOT, pub)).isDirectory()) continue;
  for (const file of readdirSync(join(ROOT, pub)).filter((f) => f.endsWith(".pdf"))) {
    const path = join(ROOT, pub, file);
    let doc;
    try { doc = await getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0 }).promise; } catch { console.log("cannot open", path); continue; }
    let found = 0;
    const fonts = new Set<string>();
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const view = page.getViewport({ scale: 1 });
      await page.getOperatorList();
      const glyphs: Glyph[] = [];
      for (const item of (await page.getTextContent({ disableNormalization: true } as never)).items as { str: string; transform: number[]; width: number; fontName: string }[]) {
        const chars = [...(item.str ?? "")];
        if (chars.length < 1 || !item.width) continue;
        const size = Math.hypot(item.transform[2], item.transform[3]), adv = item.width / chars.length;
        // A diagram font's glyph is as wide as it is high.
        if (size < 8 || Math.abs(adv - size) > size * 0.06) continue;
        let name = item.fontName;
        try { name = (page.commonObjs.get(item.fontName) as { name?: string })?.name ?? name; } catch { /* not loaded */ }
        chars.forEach((ch, i) => glyphs.push({ ch, x: item.transform[4] + i * adv, y: item.transform[5], size, font: name }));
      }
      const items = (await page.getTextContent({ disableNormalization: true } as never)).items as { str: string; transform: number[]; width: number; fontName: string }[];
      // ChessBase's diagram fonts: a row is one run "7+-+-mK-+0", a digit and a 0 as the border, + and - the empty
      // dark and light squares, a piece's letter (KQRLNP, small for Black), and before a piece on a dark square the
      // letter of its hatched background (z pawn, s knight, v bishop, t rook, w queen, m king), which takes no room.
      const cb = items.filter((it) => /^[0-9][-+a-zA-Z]{8,16}0$/.test(it.str ?? "")).map((it) => {
        const cells: string[] = [];
        const body = it.str.slice(1, -1);
        for (let k = 0; k < body.length; k++) {
          const ch = body[k];
          if (ch === "+" || ch === "-") cells.push("=1");
          else if ("zsvtwm".includes(ch) && k + 1 < body.length && /[KQRLNPkqrlnp]/.test(body[k + 1])) { cells.push("=" + body[++k].replace("L", "B").replace("l", "b")); }
          else if (/[KQRLNPkqrlnp]/.test(ch)) cells.push("=" + ch.replace("L", "B").replace("l", "b"));
          else return null;
        }
        return cells.length === 8 ? { cells, x: it.transform[4], y: it.transform[5], sq: it.width / 10, font: it.fontName } : null;
      }).filter((r): r is NonNullable<typeof r> => !!r).sort((a, b) => b.y - a.y);
      for (let at = 0; at + 8 <= cb.length; at++) {
        const block = cb.slice(at, at + 8), sq = block[0].sq;
        if (!block.every((r, k) => Math.abs(r.x - block[0].x) < sq * 0.1 && Math.abs(block[0].y - r.y - k * (block[0].y - block[1].y)) < sq * 0.15) || Math.abs(block[0].y - block[1].y - sq) > sq * 0.15) continue;
        out.push({ pdf: join(pub, file), page: n, font: "chessbase", box: [block[0].x + sq, view.height - (block[0].y + sq), block[0].x + 9 * sq, view.height - block[7].y], pageSize: [view.width, view.height], rows: block.map((r) => r.cells.join(",")) });
        fonts.add("chessbase");
        found++;
        at += 7;
      }
      // Other diagram fonts: rows of eight glyphs as wide as they are high, eight rows at one pitch.
      const bySize = new Map<string, Glyph[]>();
      for (const g of glyphs) { const k = `${g.font}|${g.size.toFixed(1)}`; bySize.set(k, [...(bySize.get(k) ?? []), g]); }
      const taken = new Set<string>();
      for (const [key, list] of bySize) {
        const size = list[0].size, rows = new Map<number, Glyph[]>();
        for (const g of list) { const y = Math.round(g.y / (size * 0.2)); rows.set(y, [...(rows.get(y) ?? []), g]); }
        const lines = [...rows.values()].map((r) => r.sort((a, b) => a.x - b.x)).filter((r) => r.length === 8 || r.length === 10).sort((a, b) => b[0].y - a[0].y);
        for (let at = 0; at + 8 <= lines.length; at++) {
          // Eight rows of eight, or ten of ten when the font draws its own border around the board.
          const len = lines[at].length, all = lines.slice(at, at + len);
          if (all.length < len || all.some((r) => r.length !== len)) continue;
          const pitch = all[0][0].y - all[1][0].y;
          if (Math.abs(pitch - size) > size * 0.12 || !all.every((r, k) => Math.abs(r[0].x - all[0][0].x) < size * 0.1 && Math.abs(all[0][0].y - r[0].y - k * pitch) < size * 0.15)) continue;
          const edge = len === 10 ? 1 : 0, block = all.slice(edge, edge + 8).map((r) => r.slice(edge, edge + 8));
          const where = `${Math.round(block[0][0].x)},${Math.round(block[0][0].y)}`;
          at += len - 1;
          // A font laid twice over the same squares (a grey layer and a black one) is one diagram.
          if (taken.has(where)) continue;
          taken.add(where);
          out.push({ pdf: join(pub, file), page: n, font: "glyphs", box: [block[0][0].x, view.height - (block[0][0].y + pitch), block[0][0].x + 8 * size, view.height - block[7][0].y], pageSize: [view.width, view.height], rows: block.map((r) => r.map((g) => "#" + g.ch.codePointAt(0)!.toString(16)).join(",")) });
          fonts.add(key.split("|")[0]);
          found++;
        }
      }
    }
    console.log(`${path.replace(ROOT + "/", "").padEnd(52)} pages ${String(doc.numPages).padStart(3)} | font diagrams ${String(found).padStart(3)} | ${[...fonts].join(", ")}`);
  }
}
writeFileSync(".tmp/pub/diagrams.json", JSON.stringify(out));
console.log(out.length, "diagrams");
