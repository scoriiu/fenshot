// After `vite build`: every page in every language, from the English
// pages in dist and the translations in i18n/content/<code>.json.
//
//   dist/<page>              English, plus hreflang
//   dist/<code>/<page>       translated: lang/dir, canonical, internal
//                            links into the same language
//   dist/sitemap.xml         every URL with its hreflang alternates
//
// A missing translation fails the build (I18N_ALLOW_MISSING=1 falls back
// to English for a work-in-progress preview).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { LOCALES, flushJsonLd, parseHtml, walk } from "./i18n-lib.mjs";
import { siteFooterHtml, siteHeaderHtml, withFooter, withHeader } from "../src/header.ts";

const WEB = new URL("..", import.meta.url).pathname;
const DIST = join(WEB, "dist");
const SITE = "https://fenshot.com";
const ALLOW_MISSING = process.env.I18N_ALLOW_MISSING === "1";
const today = new Date().toISOString().slice(0, 10);

const codes = LOCALES.map((l) => l.code);
const pages = ["/"];
for (const d of readdirSync(DIST, { withFileTypes: true })) {
  if (d.isDirectory() && !codes.includes(d.name) && !["privacy", "terms"].includes(d.name) && existsSync(join(DIST, d.name, "index.html"))) pages.push(`/${d.name}/`);
}
const urlOf = (code, page) => (code === "en" ? page : `/${code}${page}`);
const fileOf = (code, page) => join(DIST, urlOf(code, page), "index.html");

const uiEn = JSON.parse(readFileSync(join(WEB, "i18n/ui/en.json"), "utf8"));
/** The header's words in a language: its own, English where one is missing (as the apps do). */
function headerWords(code) {
  const f = join(WEB, "i18n/ui", `${code}.json`);
  return code === "en" || !existsSync(f) ? uiEn : { ...uiEn, ...JSON.parse(readFileSync(f, "utf8")) };
}

function translations(code) {
  if (code === "en") return null;
  const f = join(WEB, "i18n/content", `${code}.json`);
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {};
}

function hreflang(page) {
  const alts = LOCALES.map((l) => `<link rel="alternate" hreflang="${l.code}" href="${SITE}${urlOf(l.code, page)}" />`);
  alts.push(`<link rel="alternate" hreflang="x-default" href="${SITE}${page}" />`);
  return alts.join("\n");
}

function isPagePath(href) {
  const path = href.split(/[?#]/)[0];
  return pages.includes(path) || pages.includes(path + "/");
}

const missing = new Map();
/** Pages whose translations are still being written: their language versions fall back to English instead of
 *  stopping the build. Keep it empty; a page goes here only for the hours until its translations land. */
const PROVISIONAL = [];

/** Structured data names the page it describes: its own URL and language
 *  (AI search and rich results attribute facts per URL). The English
 *  app entry also lists every language it is available in. */
function localizeJsonLd(root, code, page) {
  root.querySelectorAll('script[type="application/ld+json"]').forEach((el) => {
    const data = el.__jsonld;
    if (!data || Array.isArray(data)) return;
    if (typeof data.url === "string" && data.url.startsWith(SITE)) {
      const path = new URL(data.url).pathname;
      if (pages.includes(path)) data.url = `${SITE}${urlOf(code, path)}`;
    }
    data.inLanguage = code;
    if (data["@type"] === "SoftwareApplication") data.availableLanguage = LOCALES.map((l) => l.code);
  });
}

function render(code, page, englishHtml) {
  const root = parseHtml(englishHtml);
  const dict = translations(code);
  if (dict) {
    walk(root, ({ key, text, apply }) => {
      if (dict[key]) apply(dict[key]);
      else if (!PROVISIONAL.includes(page)) missing.set(`${code} ${key}`, text);
    });
  } else {
    walk(root, () => {});
  }
  localizeJsonLd(root, code, page);
  flushJsonLd(root);
  const loc = LOCALES.find((l) => l.code === code);
  const html = root.querySelector("html");
  html.setAttribute("lang", code);
  html.setAttribute("dir", loc.dir);
  const head = root.querySelector("head");
  head.querySelectorAll('link[rel="alternate"][hreflang]').forEach((n) => n.remove());
  head.querySelector('link[rel="canonical"]')?.setAttribute("href", `${SITE}${urlOf(code, page)}`);
  head.querySelector('meta[property="og:url"]')?.setAttribute("content", `${SITE}${urlOf(code, page)}`);
  head.querySelectorAll('meta[property="og:locale"], meta[property="og:locale:alternate"]').forEach((n) => n.remove());
  const ogAlternates = LOCALES.filter((l) => l.code !== code).map((l) => `<meta property="og:locale:alternate" content="${l.og}" />`).join("\n");
  head.insertAdjacentHTML("beforeend", `\n<meta property="og:locale" content="${loc.og}" />\n${ogAlternates}\n${hreflang(page)}\n`);

  if (code !== "en") {
    root.querySelectorAll("a[href]").forEach((a) => {
      const href = a.getAttribute("href");
      if (href.startsWith("/") && !href.startsWith("//") && isPagePath(href)) a.setAttribute("href", `/${code}${href}`);
    });
  }
  // Every page draws its own header with the language picker (SiteHeader.tsx) and learns its language here. Its
  // assets are relative (vite base "./": "./" on the home page, "../" one folder down), which breaks one folder
  // further down, so they become root-relative.
  head.insertAdjacentHTML("afterbegin", `<script>window.__FENSHOT_LANG__=${JSON.stringify(code)}</script>`);
  let out = root.toString();
  if (code !== "en") out = out.replace(/(src|href|poster)="\.\.?\//g, '$1="/');
  out = withHeader(out, (on, path) => siteHeaderHtml({ words: headerWords(code), lang: code, on, path, locales: LOCALES }));
  out = withFooter(out, () => siteFooterHtml({ words: headerWords(code) }));
  return out;
}

for (const page of pages) {
  const english = readFileSync(fileOf("en", page), "utf8");
  for (const code of codes) {
    const out = render(code, page, english);
    mkdirSync(dirname(fileOf(code, page)), { recursive: true });
    writeFileSync(fileOf(code, page), out);
  }
}

const urls = pages.map((page) => {
  const alts = LOCALES.map((l) => `    <xhtml:link rel="alternate" hreflang="${l.code}" href="${SITE}${urlOf(l.code, page)}"/>`).join("\n")
    + `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE}${page}"/>`;
  return LOCALES.map((l) => `  <url>\n    <loc>${SITE}${urlOf(l.code, page)}</loc><lastmod>${today}</lastmod>\n${alts}\n  </url>`).join("\n");
});
writeFileSync(join(DIST, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join("\n")}\n</urlset>\n`);

const missingByLang = {};
for (const k of missing.keys()) missingByLang[k.split(" ")[0]] = (missingByLang[k.split(" ")[0]] ?? 0) + 1;
console.log(`i18n: ${pages.length} pages x ${codes.length} languages = ${pages.length * codes.length} files, sitemap with ${pages.length * codes.length} URLs`);
if (missing.size) {
  console.log(`i18n: missing translations ${JSON.stringify(missingByLang)}`);
  if (!ALLOW_MISSING) {
    console.error("i18n: build stopped, run node scripts/i18n-check.mjs (or I18N_ALLOW_MISSING=1 for a preview)");
    process.exit(1);
  }
}
