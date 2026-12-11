/**
 * The scanner and the reader are drawn by a script, so a page that arrives shows, for a few frames, the header over an
 * empty page (founder 2026-12-11: "everything flickers ... not acceptable"). The cure: when the reader leaves a page,
 * a copy of what its app drew is kept on this device; when he comes back, the head of the page puts the copy in place
 * before the first paint (written into the page by vite.config.ts), and the app's first drawing replaces it in one
 * step with the same page, live. (Not hydrateRoot: a page saved as HTML joins neighbouring texts, which React reads
 * as a mismatch.) The first visit has no copy and is drawn as before.
 *
 * A copy belongs to one page, one language and one build: a new version of the site never shows an old page. It is
 * kept only of the page at rest (the scanner waiting for a picture, the reader's library), never of a result, a book
 * or a half-done state.
 */

declare const __FENSHOT_BUILD__: string;

const PREFIX = "fenshot-snap";
const LIMIT = 1_500_000;

const keyOf = (page: string, lang: string) => `${PREFIX}:${page}:${lang}:${__FENSHOT_BUILD__}`;

/** The script for the head of a page: it puts the copy in #root and marks it, before anything is painted. */
export function restoreScript(build: string) {
  return `try{var r=document.getElementById("root"),p=r&&r.dataset.snap;if(p&&!location.hash){var h=localStorage.getItem("${PREFIX}:"+p+":"+(window.__FENSHOT_LANG__||"en")+":${build}");if(h){r.innerHTML=h;r.dataset.restored="1"}}}catch(e){}`;
}

/**
 * Keeps a copy of `root` whenever the reader leaves or hides the page, if `atRest()` says it shows its first screen.
 * Copies of older builds of the same page are dropped.
 */
export function keepCopy(root: HTMLElement, page: string, lang: string, atRest: () => boolean) {
  const save = () => {
    if (!atRest()) return;
    const html = root.innerHTML;
    if (!html || html.length > LIMIT) return;
    try {
      const key = keyOf(page, lang);
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith(`${PREFIX}:${page}:${lang}:`) && k !== key) localStorage.removeItem(k);
      }
      localStorage.setItem(key, html);
    } catch { /* full, or a private window: the next visit is drawn as the first */ }
  };
  addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") save(); });
}
