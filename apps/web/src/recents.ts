/**
 * The store app's recent scans (founder 2026-12-21): each position read is kept on the phone, in this web view's
 * own storage and nowhere else, so the Scan tab opens on them. Never the picture, only the position and where it came
 * from. Settings can stop keeping them and clear them.
 */
export type ScanSource = "camera" | "photo" | "paste" | "hand";

export interface RecentScan {
  placement: string;
  flipped: boolean;
  turn: "w" | "b";
  source: ScanSource;
  /** When it was read, in ms since 1970. */
  at: number;
}

const KEY = "fenshot-recents", OFF_KEY = "fenshot-recents-off", MAX = 40;

export function recentsOn(): boolean {
  try { return localStorage.getItem(OFF_KEY) !== "1"; } catch { return false; }
}

export function setRecentsOn(on: boolean): void {
  try { on ? localStorage.removeItem(OFF_KEY) : localStorage.setItem(OFF_KEY, "1"); } catch { /* a private window keeps nothing */ }
  if (!on) clearRecents();
}

export function readRecents(): RecentScan[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((r) => typeof r?.placement === "string") : [];
  } catch {
    return [];
  }
}

/** The newest first. A scan kept again (the same `at`: its position changed) or the same position read again moves
 *  to the top instead of being kept twice. */
export function keepRecent(scan: RecentScan): void {
  if (!recentsOn()) return;
  const list = [scan, ...readRecents().filter((r) => r.at !== scan.at && r.placement !== scan.placement)].slice(0, MAX);
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* full: the list stays as it was */ }
  window.dispatchEvent(new Event("fenshot-recents"));
}

export function clearRecents(): void {
  try { localStorage.removeItem(KEY); } catch { /* nothing kept */ }
  window.dispatchEvent(new Event("fenshot-recents"));
}
