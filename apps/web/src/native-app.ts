/**
 * The store apps carry this site, built, inside a native shell (Capacitor). The shell appends
 * FenShotApp/1 to the web view's user agent; every app-only behaviour is keyed on the mark it sets,
 * `html.native-app`, never on a second copy of the code. The plugins are imported only in the app, so the
 * website never loads them. The apps are built from this repo at a pinned commit, in Danubian's private app
 * repository: its shell, store setup and signing live there, never here.
 */

import { setTheme } from "./header-wire";
import { clearRecents, recentsOn, setRecentsOn } from "./recents";

/** Appended by the shell to the web view's user agent (its capacitor.config.ts: appendUserAgent). */
export const APP_USER_AGENT = "FenShotApp/";

/**
 * In the head, before the first paint (vite.config.ts). It marks the page, names the platform for the counts, and
 * leads a folder to its page: the shell serves the scanner's index.html for any address without an extension, so
 * /read/ must be asked for as /read/index.html.
 */
export const NATIVE_APP_MARK_SCRIPT = `try{var d=document.documentElement,u=navigator.userAgent;if(u.indexOf(${JSON.stringify(APP_USER_AGENT)})>=0){d.classList.add("native-app");window.__FENSHOT_APP__=/Android/.test(u)?"android":"ios";var p=location.pathname;if(p!=="/"&&!/\\.html$/.test(p)){d.style.display="none";location.replace(p.replace(/\\/?$/,"/")+"index.html"+location.search+location.hash)}}}catch(e){}`;

/** At the end of the head, once the viewport is read: in the app the page reaches under the bars and keeps clear of them itself (site.css). */
export const NATIVE_APP_VIEWPORT_SCRIPT = `try{if(document.documentElement.classList.contains("native-app")){var m=document.querySelector('meta[name="viewport"]');if(m&&m.content.indexOf("viewport-fit")<0)m.content+=", viewport-fit=cover"}}catch(e){}`;

/**
 * A page's address as the app must ask for it: a folder's page by its file (/read/ as /read/index.html), since the
 * shell serves the scanner for a folder and the mark script would then have to send it on, a blank moment between
 * the two pages (founder 2026-12-20: a white flash going to Books). The website's addresses stay as they are.
 */
export function pagePath(href: string): string {
  if (!isNativeApp()) return href;
  const cut = href.search(/[?#]/);
  const path = cut < 0 ? href : href.slice(0, cut), rest = cut < 0 ? "" : href.slice(cut);
  if (path === "/" || path === "" || /\.html$/.test(path) || /^[a-z]+:/i.test(path)) return href;
  return `${path.replace(/\/?$/, "/")}index.html${rest}`;
}

export function isNativeApp(): boolean {
  return typeof document !== "undefined" && document.documentElement.classList.contains("native-app");
}

/** Which store app this is, named by the mark script; null on the website. */
export function appPlatform(): "ios" | "android" | null {
  return isNativeApp() ? ((window as unknown as { __FENSHOT_APP__?: "ios" | "android" }).__FENSHOT_APP__ ?? null) : null;
}

/**
 * Whether the app can paste a picture: on iOS, yes. Android's web view refuses to read the clipboard
 * (NotAllowedError, checked on WebView 145) and the shell's clipboard gives text only there.
 */
export const canPastePicture = (): boolean => appPlatform() === "ios";

/**
 * A link that leaves the site opens in the system's browser sheet, never in place of the app's page. A file the
 * page hands over (the reader's export, `<a download href="blob:...">`) goes to the phone's share sheet: neither
 * web view saves a download. It is written to the app's cache first, on the phone, and shared from there.
 */
export function wireNativeApp(): void {
  // The tab bar is a phone's, in the app and in a phone's browser alike.
  if (document.documentElement.matches(".native-app, [data-phone]")) wireTabs();
  if (!isNativeApp()) return;
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented) return;
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a) return;
    // A page of this site goes straight to its file: no blank moment through the scanner's page (pagePath).
    if (a.host === location.host && /^https?:|^capacitor:/.test(a.protocol) && !a.hasAttribute("download") && !a.target
        && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      const to = pagePath(a.pathname + a.search + a.hash);
      if (to !== a.pathname + a.search + a.hash && pagePath(location.pathname) !== pagePath(a.pathname)) {
        e.preventDefault();
        location.assign(to);
      }
      return;
    }
    if (a.protocol === "blob:" && a.hasAttribute("download")) {
      e.preventDefault();
      void shareFile(a.href, a.download || "fenshot.txt");
      return;
    }
    if (!/^https?:$/.test(a.protocol) || a.host === location.host) return;
    e.preventDefault();
    void import("@capacitor/browser").then(({ Browser }) => Browser.open({ url: a.href }));
  });
}

async function shareFile(href: string, name: string): Promise<void> {
  try {
    const text = await (await fetch(href)).text();
    const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([import("@capacitor/filesystem"), import("@capacitor/share")]);
    const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
    await Share.share({ title: name, files: [uri] });
  } catch (err) {
    // Closing the share sheet without choosing is a rejection too: nothing to tell.
    console.warn("share", err);
  }
}

/** A light tap of the phone: a board read, a FEN copied. */
export function haptic(): void {
  if (!isNativeApp()) return;
  void import("@capacitor/haptics").then(({ Haptics, ImpactStyle }) => Haptics.impact({ style: ImpactStyle.Light })).catch(() => {});
}

/** A FEN (or any text) to the phone's share sheet: the web's own where the web view has it (iOS), else the shell's. */
export async function shareText(text: string): Promise<void> {
  try {
    if (navigator.share) return await navigator.share({ text });
  } catch (err) {
    if ((err as Error).name === "AbortError") return;
  }
  if (!isNativeApp()) return;
  const { Share } = await import("@capacitor/share");
  await Share.share({ text }).catch(() => {});
}

/** Text to the clipboard: the web's way first, the shell's if the web view refuses. */
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch (err) {
    if (!isNativeApp()) throw err;
    const { Clipboard } = await import("@capacitor/clipboard");
    await Clipboard.write({ string: text });
  }
}

/**
 * The picture on the clipboard, for the app's Paste button (a phone has no Ctrl+V): the web's clipboard first
 * (WKWebView and recent Android web views, on a tap), then the shell's, which gives an image on iOS only.
 * Null when there is no picture.
 */
export async function pastedPicture(): Promise<File | null> {
  try {
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find((t) => t.startsWith("image/"));
      if (type) return new File([await item.getType(type)], "pasted", { type });
    }
  } catch {
    /* refused or not offered: the shell's clipboard below */
  }
  if (!isNativeApp()) return null;
  try {
    const { Clipboard } = await import("@capacitor/clipboard");
    const { value } = await Clipboard.read();
    if (!value.startsWith("data:image/")) return null;
    const blob = await (await fetch(value)).blob();
    return new File([blob], "pasted", { type: blob.type });
  } catch {
    return null;
  }
}

/**
 * The tab bar and its settings (header.ts writes them into every page; site.css shows them in the app only): a tap
 * on Settings opens the sheet, the backdrop, the close and Escape (Android's back too) close it; the light and the
 * language are set there; the app's version is read from the shell.
 */
function wireTabs(): void {
  const sheet = document.querySelector<HTMLElement>(".app-settings");
  const opener = document.querySelector<HTMLElement>("[data-app-settings]");
  if (!sheet || !opener) return;
  const isOpen = () => sheet.classList.contains("open");
  const pressed = () => {
    const theme = document.documentElement.dataset.theme;
    sheet.querySelectorAll<HTMLElement>("[data-set-theme]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.setTheme === theme)));
  };
  const open = () => {
    pressed();
    sheet.hidden = false;
    opener.setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => requestAnimationFrame(() => sheet.classList.add("open")));
    haptic();
  };
  const close = () => {
    if (!isOpen()) return;
    sheet.classList.remove("open");
    opener.setAttribute("aria-expanded", "false");
    setTimeout(() => { if (!isOpen()) sheet.hidden = true; }, 300);
  };
  opener.addEventListener("click", () => (isOpen() ? close() : open()));
  sheet.addEventListener("click", (e) => {
    const t = e.target as Element;
    if (t.closest("[data-app-settings-close]")) return close();
    const theme = t.closest<HTMLElement>("[data-set-theme]")?.dataset.setTheme;
    if (theme === "light" || theme === "dark") { setTheme(theme); pressed(); haptic(); }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  dragToClose(sheet, close);
  // The recent scans (src/recents.ts): keep them or not, and clear them.
  const keep = sheet.querySelector<HTMLInputElement>("[data-recents-keep]");
  if (keep) {
    keep.checked = recentsOn();
    keep.addEventListener("change", () => { setRecentsOn(keep.checked); haptic(); });
  }
  sheet.querySelector("[data-recents-clear]")?.addEventListener("click", () => { clearRecents(); haptic(); });
  document.querySelectorAll(".app-tab").forEach((tab) => tab.addEventListener("click", () => haptic()));

  if (!isNativeApp()) return;
  void import("@capacitor/app").then(({ App }) => {
    const shown = sheet.querySelector<HTMLElement>("[data-app-version]");
    if (shown) void App.getInfo().then((info) => { shown.textContent = (shown.dataset.appVersion ?? "{v}").replace("{v}", `${info.version} (${info.build})`); }).catch(() => {});
    // Android's back: the sheet first, then the page before, then out of the app (what the shell does without a listener).
    void App.addListener("backButton", ({ canGoBack }) => {
      if (isOpen()) close();
      else if (canGoBack) history.back();
      else void App.exitApp();
    });
  }).catch(() => {});
}

/**
 * The settings sheet follows a finger pulling it down, from its head or from anywhere once its list is at the top,
 * and closes when let go far enough down (a third of its height, at most 140px) or flung; otherwise it goes back.
 */
function dragToClose(sheet: HTMLElement, close: () => void): void {
  const panel = sheet.querySelector<HTMLElement>(".app-settings-sheet");
  const backdrop = sheet.querySelector<HTMLElement>(".app-settings-backdrop");
  if (!panel || !backdrop) return;
  let startY = 0, dy = 0, lastY = 0, lastT = 0, speed = 0, dragging = false, fromHead = false, tracking = false;
  panel.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) return;
    const y = e.touches[0].clientY;
    tracking = true;
    fromHead = !!(e.target as Element).closest(".app-settings-head") || y - panel.getBoundingClientRect().top < 24;
    startY = lastY = y;
    lastT = e.timeStamp;
    dy = speed = 0;
    dragging = false;
  }, { passive: true });
  panel.addEventListener("touchmove", (e) => {
    if (!tracking) return;
    const y = e.touches[0].clientY, d = y - startY;
    if (!dragging) {
      // Down from the head, or down while the list cannot scroll further up: the sheet moves. Anything else scrolls.
      if (d > 6 && (fromHead || panel.scrollTop <= 0)) {
        dragging = true;
        sheet.classList.add("dragging");
      } else if (Math.abs(d) > 6) {
        tracking = false;
        return;
      } else return;
    }
    e.preventDefault();
    dy = Math.max(0, d);
    panel.style.transform = `translateY(${dy}px)`;
    backdrop.style.opacity = String(Math.max(0, 1 - dy / panel.offsetHeight));
    speed = (y - lastY) / Math.max(1, e.timeStamp - lastT);
    lastY = y;
    lastT = e.timeStamp;
  }, { passive: false });
  const end = () => {
    tracking = false;
    if (!dragging) return;
    dragging = false;
    sheet.classList.remove("dragging");
    const shut = dy > Math.min(140, panel.offsetHeight / 3) || speed > 0.5;
    if (shut) {
      // On from where the finger left it, down and out.
      panel.style.transform = "translateY(100%)";
      backdrop.style.opacity = "0";
      close();
      setTimeout(() => { panel.style.transform = ""; backdrop.style.opacity = ""; }, 320);
    } else {
      panel.style.transform = "";
      backdrop.style.opacity = "";
    }
  };
  panel.addEventListener("touchend", end);
  panel.addEventListener("touchcancel", end);
}
