/**
 * The store apps carry this site, built, inside a native shell (Capacitor). The shell appends
 * FenShotApp/1 to the web view's user agent; every app-only behaviour is keyed on the mark it sets,
 * `html.native-app`, never on a second copy of the code. The plugins are imported only in the app, so the
 * website never loads them. The apps are built from this repo at a pinned commit, in Danubian's private app
 * repository: its shell, store setup and signing live there, never here.
 */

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
  if (!isNativeApp()) return;
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented) return;
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a) return;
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
