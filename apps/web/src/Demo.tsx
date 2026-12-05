import { useMemo, useRef, useState } from "react";
import { useT } from "./i18n";

/**
 * A demo video that plays by itself only until it has been watched once, then waits behind its poster with a
 * play button (founder 2026-08-24: people who come back use the page as a tool; a video moving on every visit is
 * noise). `seenKey` remembers it per video.
 */
export function DemoVideo({ src, poster, seenKey, ratio }: { src: string; poster: string; seenKey: string; ratio: string }) {
  const t = useT();
  const video = useRef<HTMLVideoElement>(null);
  const seen = useMemo(() => { try { return localStorage.getItem(seenKey) === "1"; } catch { return false; } }, [seenKey]);
  const [ended, setEnded] = useState(seen);
  const [cycle, setCycle] = useState(0);
  return (
    <div className="demo-media">
      <video ref={video} src={src} poster={poster} autoPlay={!seen} muted playsInline style={{ aspectRatio: ratio }}
        onEnded={() => { setEnded(true); try { localStorage.setItem(seenKey, "1"); } catch { /* a private window */ } }} />
      {!ended && <div key={cycle} className="demo-scanline" aria-hidden />}
      {ended && (
        <button className="demo-replay" onClick={() => { setCycle((c) => c + 1); setEnded(false); void video.current?.play(); }}>
          ▶ {seen ? t("playDemo") : t("replayDemo")}
        </button>
      )}
    </div>
  );
}

/** Until when the book reader is marked "New" (founder 2026-12-05). A "New" that never goes away means nothing. */
const READER_NEW_UNTIL = Date.UTC(2027, 0, 31);
export const readerIsNew = () => Date.now() < READER_NEW_UNTIL;

/** The small amber "New" tag with a star. */
export function NewBadge() {
  const t = useT();
  return (
    <span className="new-badge">
      <svg viewBox="0 0 24 24" aria-hidden><path d="M12 2.5l2.6 6 6.4.6-4.9 4.3 1.5 6.3L12 16.4 6.4 19.7l1.5-6.3L3 9.1l6.4-.6z" fill="currentColor" /></svg>
      {t("badgeNew")}
    </span>
  );
}
