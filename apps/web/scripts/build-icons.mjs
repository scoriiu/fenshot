// fenshot's logo, every file of it, from the one drawing below (founder 2026-12-11: a chalk board circled in red
// chalk on the club's blackboard, the dark look of paper.css).
//   node scripts/build-icons.mjs
// Writes the site's tab icon (favicon.svg, favicon.ico), its phone icons, and the extension's icons. Change the
// drawing here and run it again: never edit one of the written files by hand.
import { chromium } from "playwright";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../../..", import.meta.url).pathname;
const BOARD = "#1b2320", CHALK = "#ece6d6", RED = "#ef9d86", EDGE = "#33413b";
const RING = "M21 11.5 C 36 7.5, 54 12, 55 30 C 56 47, 44 55.5, 30 55 C 14 54.5, 8 44, 9 31 C 10 19, 17 13, 30 10.5 C 34 10, 38 10.5, 41 11.5";

/**
 * The drawing. `small` is the cut for 32 px and under: a heavier ring and a larger board, which stay a ring and a
 * board at 16 px where the fine one turns to a smudge. `bleed` fills the square (iOS cuts its own corners).
 */
function logo({ small = false, bleed = false } = {}) {
  const half = small ? 13 : 12, ring = small ? 5 : 3.6, frame = small ? 2.8 : 2.4, x = 31 - half, y = 32 - half;
  const tile = bleed
    ? `<rect width="64" height="64" fill="${BOARD}"/>`
    : `<rect x="1" y="1" width="62" height="62" rx="14" fill="${BOARD}" stroke="${EDGE}" stroke-width="1.5"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  ${tile}
  <rect x="31" y="${y}" width="${half}" height="${half}" rx="1" fill="${CHALK}"/>
  <rect x="${x}" y="32" width="${half}" height="${half}" rx="1" fill="${CHALK}"/>
  <rect x="${x}" y="${y}" width="${2 * half}" height="${2 * half}" rx="1.5" fill="none" stroke="${CHALK}" stroke-width="${frame}"/>
  <path d="${RING}" fill="none" stroke="${RED}" stroke-width="${ring}" stroke-linecap="round"/>
</svg>
`;
}

const browser = await chromium.launch();
const page = await (await browser.newContext({ deviceScaleFactor: 1 })).newPage();
async function png(size, options = {}) {
  const svg = logo({ small: size <= 32, ...options });
  await page.setContent(`<body style="margin:0;background:transparent"><img id="i" width="${size}" height="${size}" src="data:image/svg+xml;utf8,${encodeURIComponent(svg)}">`);
  return page.locator("#i").screenshot({ omitBackground: true });
}

/** An .ico holding PNGs, one per size. */
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size, at);
    head.writeUInt8(size, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((i) => i.data)]);
}

const web = join(ROOT, "apps/web/public");
const ext = join(ROOT, "apps/extension/public/icons");
const written = [];
const write = (file, data) => { writeFileSync(file, data); written.push(file.replace(ROOT, "")); };

write(join(web, "favicon.svg"), logo({ small: true }));
// One at a time: the pictures are drawn on one page.
const tab = [];
for (const size of [16, 32, 48]) tab.push({ size, data: await png(size) });
write(join(web, "favicon.ico"), ico(tab));
write(join(web, "apple-touch-icon.png"), await png(180, { bleed: true }));
write(join(web, "icon-192.png"), await png(192));
write(join(web, "icon-512.png"), await png(512));
for (const size of [16, 32, 48, 128]) write(join(ext, `icon-${size}.png`), await png(size));
// The stores' own logo, kept outside git beside the other store pictures.
if (existsSync(join(ROOT, "store-assets"))) write(join(ROOT, "store-assets/logo-300.png"), await png(300));

await browser.close();
console.log(written.join("\n"));
