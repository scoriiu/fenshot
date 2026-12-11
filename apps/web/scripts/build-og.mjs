// fenshot's share pictures (the card a link shows on Reddit, X, WhatsApp...), in the site's look: the blackboard,
// the mark, the home's title, and Capablanca's page circled in red chalk with the board it becomes. Written from
// one drawing below; run again after a change of the look:
//   node scripts/build-og.mjs
// public/og.png       the site (every page but the reader)
// public/og-read.png  the book reader
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => new URL(p, import.meta.url);
const file = (p) => fileURLToPath(at(p));
const mod = (p) => at(`../../../node_modules/${p}`).href;

/** Capablanca, Chess Fundamentals (1921, public domain), Example 11: the home page's picture. */
const EXAMPLE = "5rk1/1b3p1p/ppq3p1/2p5/8/1P1P1R1Q/PBP3PP/7K";
const PAGE_TEXT = "By the time the student has digested all that has been previously explained, he, no doubt, is anxious to get to the actual game and play with all the pieces. However, before considering the openings, we shall devote a little time to some combinations…";
const FIGURE = `data:image/jpeg;base64,${readFileSync(file("../public/art/capablanca-example-11.jpg")).toString("base64")}`;

function board(placement) {
  const dark = [];
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if ((r + c) % 2) dark.push(`M${c} ${r}h1v1h-1z`);
  const pieces = [];
  placement.split("/").forEach((rank, row) => {
    let col = 0;
    for (const ch of rank) {
      if (/\d/.test(ch)) { col += +ch; continue; }
      const piece = (ch === ch.toUpperCase() ? "w" : "b") + ch.toLowerCase();
      pieces.push(`<div class="ls-piece ls-${piece}" style="transform:translate(${col * 12.5}cqw,${row * 12.5}cqw)"></div>`);
      col++;
    }
  });
  return `<div class="ls-board"><svg class="ls-layer ls-squares" viewBox="0 0 8 8" preserveAspectRatio="none"><path d="${dark.join("")}"/></svg><div class="ls-layer ls-pieces">${pieces.join("")}</div></div>`;
}

const CARDS = {
  og: { kicker: "free, open source, nothing uploaded", title: "Show it a chess position.<br>Get <em>the board<svg viewBox='0 0 200 16' preserveAspectRatio='none'><path class='red' d='M3 9 C 40 3, 70 13, 110 7 S 170 4, 197 10'/></svg></em>.", line: "Screenshots, photos, book diagrams. In your browser." },
  "og-read": { kicker: "your books stay on your computer", title: "Your chess books,<br>with <em>boards<svg viewBox='0 0 200 16' preserveAspectRatio='none'><path class='red' d='M3 9 C 40 3, 70 13, 110 7 S 170 4, 197 10'/></svg></em> in them.", line: "Open a PDF. Click a diagram, play it on a board." },
};

function html({ kicker, title, line }) {
  return `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="${mod("@kibitzo/lightsquare/dist/lightsquare.css")}">
<link rel="stylesheet" href="${mod("@kibitzo/lightsquare/dist/pieces/kibitzo.css")}">
<style>
@font-face{font-family:L;src:url(${mod("@fontsource-variable/literata/files/literata-latin-opsz-normal.woff2")}) format("woff2-variations");font-weight:200 900}
@font-face{font-family:L;font-style:italic;src:url(${mod("@fontsource-variable/literata/files/literata-latin-opsz-italic.woff2")}) format("woff2-variations");font-weight:200 900}
@font-face{font-family:H;src:url(${mod("@fontsource/caveat/files/caveat-latin-500-normal.woff2")})}
@font-face{font-family:T;src:url(${mod("@fontsource/courier-prime/files/courier-prime-latin-400-normal.woff2")})}
*{box-sizing:border-box}html,body{margin:0}
body{width:1200px;height:630px;overflow:hidden;position:relative;background:#1b2320;color:#ece6d6;font-family:L,Georgia,serif}
body::before{content:"";position:absolute;inset:0;opacity:.16;mix-blend-mode:screen;background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='260' height='260'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .55 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>")}
svg path{fill:none;stroke:#ece6d6;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round;filter:url(#r)}
svg path.red{stroke:#ef9d86}svg path.pencil{stroke:#d9d4c4;stroke-width:2}
.mark{position:absolute;left:64px;top:52px;font-size:40px;font-style:italic;font-weight:600}
.mark svg{position:absolute;left:-2px;bottom:-10px;width:140px;height:12px;overflow:visible}
.kicker{position:absolute;left:68px;top:168px;font-family:H;font-size:30px;color:#d9d4c4;transform:rotate(-2deg)}
h1{position:absolute;left:64px;top:206px;width:600px;margin:0;font-size:64px;line-height:1.06;font-weight:600;letter-spacing:-.02em}
h1 em{position:relative;white-space:nowrap}h1 em svg{position:absolute;left:-4px;bottom:-14px;width:calc(100% + 10px);height:18px;overflow:visible}
.line{position:absolute;left:66px;top:470px;width:560px;font-size:24px;color:#a3a895}
.url{position:absolute;left:66px;bottom:44px;font-family:T;font-size:22px;color:#a3a895}
.leaf{position:absolute;left:676px;top:48px;width:250px;background:#f4eedf;color:#27211a;padding:18px 20px 14px;transform:rotate(-4.5deg);box-shadow:0 18px 34px -14px rgba(0,0,0,.6)}
.leaf h5{margin:0 0 7px;font-size:9.5px;letter-spacing:.08em;text-align:center;font-weight:600}
.leaf p{margin:0 0 7px;font-size:9.5px;line-height:1.42;text-align:justify}
.leaf .ex{font-weight:700;text-align:left}.leaf img{display:block;width:100%;mix-blend-mode:multiply}
.ring{position:absolute;left:676px;top:178px;width:254px;height:244px;transform:rotate(-4.5deg);overflow:visible}
.ring path{stroke-width:3}
.arrow{position:absolute;left:940px;top:120px;width:130px;height:100px;overflow:visible}
.note{position:absolute;left:960px;top:78px;font-family:H;font-size:28px;color:#d9d4c4;transform:rotate(-7deg)}
.result{position:absolute;left:940px;top:230px;width:220px;transform:rotate(2.5deg)}
.result .ls-board{--ls-light:#eedfc0;--ls-dark:#b6976a;box-shadow:0 0 0 2px #ece6d6,0 16px 30px -14px rgba(0,0,0,.6)}
.later{position:absolute;left:968px;top:478px;font-family:H;font-size:28px;color:#d9d4c4;transform:rotate(-3deg)}
</style></head><body>
<svg width="0" height="0" style="position:absolute"><filter id="r" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".03" numOctaves="2" seed="7"/><feDisplacementMap in="SourceGraphic" scale="4.5"/></filter></svg>
<div class="mark">fenshot<svg viewBox="0 0 104 10" preserveAspectRatio="none"><path class="red" d="M2 6 C 18 1, 30 9, 46 5 S 78 2, 102 6"/></svg></div>
<div class="kicker">${kicker}</div>
<h1>${title}</h1>
<div class="line">${line}</div>
<div class="url">fenshot.com</div>
<div class="leaf"><h5>4. SOME WINNING POSITIONS IN THE MIDDLE-GAME</h5><p>${PAGE_TEXT}</p><p class="ex">Example 11.</p><img src="${FIGURE}"></div>
<svg class="ring" viewBox="0 0 306 296" preserveAspectRatio="none"><path class="red" d="M40 22 C 120 2, 250 6, 286 60 C 312 120, 300 230, 250 268 C 180 300, 60 292, 24 240 C -6 180, 2 70, 44 20 C 60 8, 96 6, 120 10"/></svg>
<div class="note">this one</div>
<svg class="arrow" viewBox="0 0 170 120"><path class="pencil" d="M8 18 C 60 4, 124 20, 150 96"/><path class="pencil" d="M134 84 L 151 99 L 158 76"/></svg>
<div class="result">${board(EXAMPLE)}</div>
<div class="later">about a second later</div>
</body></html>`;
}

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })).newPage();
for (const [name, card] of Object.entries(CARDS)) {
  await page.setContent(html(card), { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: file(`../public/${name}.png`) });
  console.log(`public/${name}.png`);
}
await browser.close();
