/**
 * fenshot's header, the same on every page: the mark, the four pages, the language, the light, the source.
 *
 * It is written into each page's HTML when the site is built (vite.config.ts for English, scripts/i18n-build.mjs for
 * the other languages), so it is on the screen from the first frame of every page, and a page change never shows a
 * page without it. Its few behaviours (the light switch, closing the language list) are wired by wireHeader in
 * header-wire.ts. Plain strings, no React and no imports: the build scripts load this file as it is. Every picture
 * carries its own size, so the header stays a header in the moment before the stylesheet has come.
 */

export type SitePage = "scanner" | "reader" | "extension" | "accuracy" | "none";

export interface HeaderWords {
  footerBefore: string;
  suggestions: string;
  footerMadeBy: string;
  legalPrivacy: string;
  legalTerms: string;
  navScanner: string;
  headerRead: string;
  navExtension: string;
  navAccuracy: string;
  themeToDark: string;
  themeToLight: string;
  github: string;
  language: string;
  badgeNew: string;
  readClose: string;
  navBooks: string;
  navSettings: string;
  settingsLook: string;
  settingsAbout: string;
  settingsVersion: string;
}

export interface Locale {
  code: string;
  name: string;
  flag: string;
}

/** Until when the book reader is marked "New" (founder 2026-12-05). A "New" that never goes away means nothing. */
export const READER_NEW_UNTIL = Date.UTC(2027, 0, 31);

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const homeOf = (code: string) => (code === "en" ? "/" : `/${code}/`);

/** The filter that makes a line wobble like a pen's: every drawn line on the page points at it (paper.css, .ink). */
const ROUGH = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><filter id="fs-rough" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".03" numOctaves="2" seed="7" result="t"/><feDisplacementMap in="SourceGraphic" in2="t" scale="4.5"/></filter></defs></svg>`;
const STAR = `<svg width="11" height="11" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.6 6 6.4.6-4.9 4.3 1.5 6.3L12 16.4 6.4 19.7l1.5-6.3L3 9.1l6.4-.6z" fill="currentColor"/></svg>`;
const MOON = `<svg class="to-dark" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><path class="ink" d="M17 14A8 8 0 0 1 8 3.2 8 8 0 1 0 17 14z"/></svg>`;
const SUN = `<svg class="to-light" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><circle class="ink" cx="11" cy="11" r="4.2"/><path class="ink" d="M11 1.5v3M11 17.5v3M1.5 11h3M17.5 11h3M4.3 4.3l2.1 2.1M15.6 15.6l2.1 2.1M4.3 17.7l2.1-2.1M15.6 6.4l2.1-2.1"/></svg>`;
const UNDERLINE = `<svg width="104" height="10" viewBox="0 0 104 10" aria-hidden="true"><path class="ink red" d="M2 6 C 18 1, 30 9, 46 5 S 78 2, 102 6"/></svg>`;

/** The tab bar and its settings (src/native-app.ts): in every page, shown in the store app and in a phone's browser
 *  (html.native-app, html[data-phone]: site.css). Its icons draw in the text's colour. */
const TAB_SCAN = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 8V5.5a2 2 0 0 1 2-2H8M16 3.5h2.5a2 2 0 0 1 2 2V8M20.5 16v2.5a2 2 0 0 1-2 2H16M8 20.5H5.5a2 2 0 0 1-2-2V16"/><rect x="7.5" y="7.5" width="9" height="9" rx="1"/><path d="M12 7.5v9M7.5 12h9"/></svg>`;
const TAB_BOOK = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6.5C10.2 5 7.6 4.3 4 4.5v13c3.6-.2 6.2.5 8 2 1.8-1.5 4.4-2.2 8-2v-13c-3.6-.2-6.2.5-8 2z"/><path d="M12 6.5v13"/></svg>`;
// Kibitzo's mark: its six squares (kibitzo.com's favicon).
const TAB_KIBITZO = `<svg viewBox="0 0 24 24" aria-hidden="true" class="filled"><rect x="2.5" y="2.5" width="5.4" height="5.4" rx=".8"/><rect x="2.5" y="9.3" width="5.4" height="5.4" rx=".8"/><rect x="2.5" y="16.1" width="5.4" height="5.4" rx=".8"/><rect x="9.3" y="9.3" width="5.4" height="5.4" rx=".8"/><rect x="16.1" y="2.5" width="5.4" height="5.4" rx=".8" opacity=".55"/><rect x="16.1" y="16.1" width="5.4" height="5.4" rx=".8" opacity=".55"/></svg>`;
const TAB_SETTINGS = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/></svg>`;
const CLOSE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>`;
const CHECK = `<svg viewBox="0 0 24 24" aria-hidden="true" class="app-check"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;

function appTabsHtml(w: HeaderWords, home: string, on: SitePage, path: string, lang: string, locales: Locale[]): string {
  const tab = (page: SitePage, href: string, icon: string, label: string, extra = "") =>
    `<a class="app-tab" href="${href}"${page === on ? ' aria-current="page"' : ""}${extra}>${icon}<span>${esc(label)}</span></a>`;
  const langs = locales
    .map((l) => `<li><a href="${homeOf(l.code)}${path}" hreflang="${l.code}" lang="${l.code}"${l.code === lang ? ' aria-current="true"' : ""}><span aria-hidden="true">${l.flag}</span><span>${esc(l.name)}</span>${CHECK}</a></li>`)
    .join("");
  return `<nav class="app-tabbar" aria-label="fenshot">`
    + tab("scanner", home, TAB_SCAN, w.navScanner)
    + tab("reader", `${home}read/`, TAB_BOOK, w.navBooks)
    // In the app it opens in the browser sheet (native-app.ts); on a phone's browser, in a tab of its own.
    + tab("none", "https://kibitzo.com/?utm_source=fenshot&amp;utm_medium=tabbar&amp;utm_campaign=tabbar", TAB_KIBITZO, "Kibitzo", ' target="_blank" rel="noopener" data-track="app-tab-kibitzo"')
    + `<button type="button" class="app-tab" data-app-settings aria-haspopup="dialog">${TAB_SETTINGS}<span>${esc(w.navSettings)}</span></button>`
    + `</nav>`
    + `<div class="app-settings" role="dialog" aria-modal="true" aria-labelledby="app-settings-title" hidden>`
    + `<div class="app-settings-backdrop" data-app-settings-close></div>`
    + `<section class="app-settings-sheet">`
    + `<div class="app-settings-head"><h2 id="app-settings-title">${esc(w.navSettings)}</h2><button type="button" class="app-settings-close" data-app-settings-close aria-label="${esc(w.readClose)}">${CLOSE}</button></div>`
    + `<h3>${esc(w.settingsLook)}</h3>`
    + `<div class="app-seg" role="group" aria-label="${esc(w.settingsLook)}"><button type="button" data-set-theme="dark">${MOON}<span>${esc(w.themeToDark)}</span></button><button type="button" data-set-theme="light">${SUN}<span>${esc(w.themeToLight)}</span></button></div>`
    + `<h3>${esc(w.language)}</h3>`
    + `<ul class="app-langs">${langs}</ul>`
    + `<h3>${esc(w.settingsAbout)}</h3>`
    + `<ul class="app-links"><li><a href="/privacy/">${esc(w.legalPrivacy)}</a></li><li><a href="/terms/">${esc(w.legalTerms)}</a></li>`
    + `<li><a href="mailto:contact@kibitzo.com?subject=fenshot" dir="ltr">contact@kibitzo.com</a></li><li><a href="https://github.com/scoriiu/fenshot">${esc(w.github)}</a></li></ul>`
    + `<p class="app-version" data-app-version="${esc(w.settingsVersion)}"></p>`
    + `</section></div>`;
}

/**
 * The header's HTML for one page in one language. `path` is the page below a language's home ("read/"), so the
 * language list leads to this same page in another language. `now` decides whether the reader is still "New".
 */
export function siteHeaderHtml(o: { words: HeaderWords; lang: string; on: SitePage; path: string; locales: Locale[]; now?: number }): string {
  const { words: w, lang, on, path, locales } = o;
  const home = homeOf(lang);
  const here = locales.find((l) => l.code === lang) ?? locales[0];
  const isNew = (o.now ?? Date.now()) < READER_NEW_UNTIL;
  const link = (page: SitePage, href: string, label: string, track = "") =>
    `<a class="${page === on ? "on" : ""}" href="${href}"${page === on ? ' aria-current="page"' : ""}${track ? ` data-track="${track}"` : ""}>${label}</a>`;
  // On every page, the reader's own too: the menu keeps one width, so no link moves when the page changes.
  const badge = isNew ? `<span class="new-badge">${STAR}${esc(w.badgeNew)}</span>` : "";
  const items = locales
    .map((l) => `<li><a href="${homeOf(l.code)}${path}" hreflang="${l.code}" lang="${l.code}"${l.code === lang ? ' aria-current="true"' : ""}><span aria-hidden="true">${l.flag}</span> ${esc(l.name)}</a></li>`)
    .join("");
  return `<header class="header" data-on="${on}" data-path="${path}" translate="no">${ROUGH}`
    + `<a class="mark" href="${home}" aria-label="fenshot">fenshot${UNDERLINE}</a>`
    + `<nav class="site-nav">${link("scanner", home, esc(w.navScanner))}${link("reader", `${home}read/`, esc(w.headerRead) + badge, "header-read")}${link("extension", `${home}extension/`, esc(w.navExtension))}${link("accuracy", `${home}accuracy/`, esc(w.navAccuracy))}</nav>`
    + `<div class="header-end">`
    + `<details class="lang-picker"><summary aria-label="${esc(w.language)}"><span aria-hidden="true">${here.flag}</span> ${here.code.toUpperCase()}</summary><ul>${items}</ul></details>`
    + `<button type="button" class="theme-switch" data-to-dark="${esc(w.themeToDark)}" data-to-light="${esc(w.themeToLight)}" aria-label="${esc(w.themeToDark)}" title="${esc(w.themeToDark)}" data-testid="theme-switch">${MOON}${SUN}</button>`
    + `<a class="gh-link" href="https://github.com/scoriiu/fenshot" target="_blank" rel="noreferrer">${esc(w.github)}</a>`
    + `</div>${appTabsHtml(w, home, on, path, lang, locales)}</header>`;
}

/**
 * The footer of every page, written in the same way: what fenshot is and who to write to, then "Made by Solomon" and
 * the legal pages (founder 2026-12-11: the company is named there, where the law asks for it, not at the foot of every
 * page). The legal pages are in English only, the same address from every language.
 */
export function siteFooterHtml(o: { words: HeaderWords }): string {
  const w = o.words;
  return `<footer class="site-footer" id="site-end" translate="no">`
    + `<p>${esc(w.footerBefore)} <a href="https://kibitzo.com/?utm_source=fenshot&amp;utm_medium=web&amp;utm_campaign=footer" target="_blank" rel="noopener">kibitzo.com</a>`
    + ` · <span class="contact">${esc(w.suggestions)} <a href="mailto:contact@kibitzo.com?subject=fenshot" data-track="contact" dir="ltr">contact@kibitzo.com</a></span></p>`
    + `<p class="site-footer-made"><span class="hand">${esc(w.footerMadeBy)}</span> · <a href="/privacy/">${esc(w.legalPrivacy)}</a> · <a href="/terms/">${esc(w.legalTerms)}</a></p>`
    + `</footer>`;
}

/** Writes the footer into a page's HTML, in place of its placeholder or of the footer written in English. */
export function withFooter(html: string, make: () => string): string {
  return html.replace(/<div id="site-footer"><\/div>|<footer class="site-footer"[\s\S]*?<\/footer>/, make);
}

/** Where a page asks for the header: `<div id="site-header" data-on="..." data-path="..."></div>`, or a header already written. */
export const HEADER_PLACE = /<div id="site-header"[^>]*data-on="([a-z]+)"[^>]*data-path="([^"]*)"[^>]*><\/div>|<header class="header" data-on="([a-z]+)" data-path="([^"]*)"[\s\S]*?<\/header>/;

/** Writes the header into a page's HTML, in place of its placeholder or of the header written in English. */
export function withHeader(html: string, make: (on: SitePage, path: string) => string): string {
  return html.replace(HEADER_PLACE, (_m, on1, path1, on2, path2) => make((on1 ?? on2) as SitePage, path1 ?? path2 ?? ""));
}
