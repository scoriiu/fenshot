/**
 * What the header written into the page (header.ts) does: the light switch keeps the reader's choice on this device,
 * and a press outside the language list or Escape closes it. Listens on the document, so a header drawn later (the
 * reader's) works the same.
 */
import { READER_NEW_UNTIL } from "./header";

const THEME_KEY = "fenshot-theme";

function label(button: HTMLElement) {
  const dark = document.documentElement.dataset.theme === "dark";
  const text = (dark ? button.dataset.toLight : button.dataset.toDark) ?? "";
  button.setAttribute("aria-label", text);
  button.title = text;
}

/** The light or the dark, kept on this device: the header's switch and the app's settings both set it. */
export function setTheme(next: "light" | "dark") {
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem(THEME_KEY, next); } catch { /* a private window keeps nothing */ }
  document.querySelectorAll<HTMLElement>(".theme-switch").forEach(label);
}

export function wireHeader() {
  // The page was built before the reader stopped being new.
  if (Date.now() >= READER_NEW_UNTIL) document.querySelectorAll(".header .new-badge").forEach((b) => b.remove());
  document.querySelectorAll<HTMLElement>(".theme-switch").forEach(label);
  document.addEventListener("click", (e) => {
    const button = (e.target as Element).closest<HTMLElement>(".theme-switch");
    if (!button) return;
    setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  });
  const open = () => document.querySelectorAll<HTMLDetailsElement>("details.lang-picker[open]");
  document.addEventListener("pointerdown", (e) => {
    open().forEach((d) => { if (!d.contains(e.target as Node)) d.open = false; });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    open().forEach((d) => { d.open = false; d.querySelector("summary")?.focus(); });
  });
}
