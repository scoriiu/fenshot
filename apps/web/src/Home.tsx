import type { ReactNode, RefObject } from "react";
import { StaticBoard } from "./StaticBoard";
import { homeOf, useT } from "./i18n";
import { BoardDoodle, DrawnFrame, Underline } from "./Ink";
import { canPastePicture } from "./native-app";

/**
 * fenshot's home (founder 2026-12-11, the concept he chose): the picture form first, large, with a hand-drawn
 * board in it; beside it a page of a real chess book, its diagram circled in red pencil and becoming a board; under
 * them a note from the maker and what readers said. Paper in the light, the club's blackboard in the dark.
 */
/** The title with its one word underlined in red ink: the word stands between *stars* in the words. */
function Title({ text }: { text: string }) {
  const [before, word, after] = text.split("*");
  return (
    <h1 className="hero-title">
      {before}
      {word !== undefined && <em>{word}<Underline /></em>}
      {after}
    </h1>
  );
}

/** Capablanca, Chess Fundamentals (1921, public domain), Example 11, as it stands in the book and as a board. */
const EXAMPLE = "5rk1/1b3p1p/ppq3p1/2p5/8/1P1P1R1Q/PBP3PP/7K";
const PAGE_TEXT = "By the time the student has digested all that has been previously explained, he, no doubt, is anxious to get to the actual game and play with all the pieces. However, before considering the openings, we shall devote a little time to some combinations that often arise during the game…";

function BookToBoard() {
  const t = useT();
  return (
    <figure className="art" aria-label={t("artLabel")}>
      <div className="leaf">
        <h5>4. SOME WINNING POSITIONS IN THE MIDDLE-GAME</h5>
        <p>{PAGE_TEXT}</p>
        <p className="ex">Example 11.</p>
        <img src="/art/capablanca-example-11.jpg" alt="" width="635" height="632" />
        <div className="folio">19</div>
      </div>
      <svg className="ring" viewBox="0 0 306 296" preserveAspectRatio="none" aria-hidden><path className="ink red" d="M40 22 C 120 2, 250 6, 286 60 C 312 120, 300 230, 250 268 C 180 300, 60 292, 24 240 C -6 180, 2 70, 44 20 C 60 8, 96 6, 120 10" /></svg>
      <span className="note1 hand">{t("artThisOne")}</span>
      <svg className="arrow" viewBox="0 0 170 120" aria-hidden><path className="ink pencil" d="M8 18 C 60 4, 124 20, 150 96" /><path className="ink pencil" d="M134 84 L 151 99 L 158 76" /></svg>
      <div className="result-art">
        <StaticBoard className="art-board" placement={EXAMPLE} />
        <p className="art-fen" dir="ltr">{EXAMPLE} w - - 0 1</p>
      </div>
      <span className="note2 hand">{t("artLater")}</span>
    </figure>
  );
}

export interface HeroProps<Store extends string> {
  lang: string;
  stores: Record<Store, string>;
  icon(name: Store): ReactNode;
  dragging: boolean;
  scanning: boolean;
  noBoard: boolean;
  noPaste: boolean;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onDragging(on: boolean): void;
  onDrop(e: React.DragEvent): void;
  onWarm(): void;
  onFile(file: File): void;
  /** The app's Paste button (in the store apps only: a phone has no Ctrl+V). */
  onPaste(): void;
  onSetUp(): void;
}

function PictureForm<Store extends string>(p: HeroProps<Store>) {
  const t = useT();
  const pick = (input: HTMLInputElement | null) => input?.click();
  let camera: HTMLInputElement | null = null;
  return (
    <div className="dropwrap">
      <span className="here hand" aria-hidden>{t("startHere")}</span>
      <svg className="herearrow" viewBox="0 0 42 54" aria-hidden><path className="ink red" d="M30 4 C 38 18, 34 34, 16 46" /><path className="ink red" d="M30 44 L 15 47 L 19 31" /></svg>
      <div
        className={`dropzone ${p.dragging ? "dropzone-active" : ""} ${p.scanning ? "dropzone-busy" : ""}`}
        onDragOver={(e) => { e.preventDefault(); p.onDragging(true); }}
        onDragLeave={() => p.onDragging(false)}
        onDrop={p.onDrop}
        onPointerEnter={p.onWarm}
        onClick={() => pick(p.fileInputRef.current)}
        data-testid="dropzone"
      >
        <DrawnFrame />
        {p.scanning ? (
          <div className="scan-status"><div className="spinner" />{t("scanning")}</div>
        ) : (
          <>
            <BoardDoodle />
            <div className="drop-words">
              <div className="drop-title">{t("dropTitle")}</div>
              <div className="drop-sub">
                {t("dropSub").split("{keys}").map((part, i) => (
                  <span key={i}>{i > 0 && (<span dir="ltr"><span className="keys-mac"><kbd>⌘V</kbd></span><span className="keys-other"><kbd>Ctrl</kbd>+<kbd>V</kbd></span></span>)}{part}</span>
                ))}
              </div>
              {p.noBoard && <div className="noboard">{t("noBoard")}</div>}
              {p.noPaste && <div className="noboard">{t("pasteNothing")}</div>}
              <div className="drop-buttons">
                <button type="button" className="btn btn-primary" onClick={(e) => { e.stopPropagation(); pick(p.fileInputRef.current); }}>{t("chooseFile")}</button>
                <button type="button" className="btn take-photo" onClick={(e) => { e.stopPropagation(); pick(camera); }}>{t("takePhoto")}</button>
                {canPastePicture() && <button type="button" className="btn paste-picture" onClick={(e) => { e.stopPropagation(); p.onPaste(); }} data-track="paste-button">{t("pastePicture")}</button>}
              </div>
            </div>
          </>
        )}
        {/* An input's own click stops here: come up to the dropzone, the camera's opened the file picker as well, and on
            Android the file picker won. */}
        <input ref={p.fileInputRef} type="file" accept="image/*,application/pdf,.pdf,application/epub+zip,.epub" hidden onClick={(e) => e.stopPropagation()} onChange={(e) => { const f = e.target.files?.[0]; if (f) p.onFile(f); e.target.value = ""; }} />
        <input ref={(el) => { camera = el; }} type="file" accept="image/*" capture="environment" hidden onClick={(e) => e.stopPropagation()} onChange={(e) => { const f = e.target.files?.[0]; if (f) p.onFile(f); e.target.value = ""; }} />
      </div>
    </div>
  );
}

export function Hero<Store extends string>(p: HeroProps<Store>) {
  const t = useT();
  const home = homeOf(p.lang);
  const names = Object.keys(p.stores) as Store[];
  return (
    <>
      <main className="hero">
        <div className="hero-copy">
          <span className="kicker hand">{t("heroKicker")}</span>
          <Title text={t("heroTitle")} />
          <p className="lede">{t("heroLede")}</p>
          <PictureForm {...p} />
          <p className="hero-small">{t("dropHint")}</p>
          <p className="hero-also">
            <button type="button" className="text-link" onClick={p.onSetUp}>{t("setUpPosition")}</button>
            <span aria-hidden> · </span>
            <a className="text-link" href={`${home}read/`} data-track="read-link" data-testid="read-link">{t("readLink")}</a>
          </p>
          <p className="hero-ext">
            {t("heroExtension")}{" "}
            {names.map((name, i) => (
              <span key={name}>
                {i > 0 && <span aria-hidden> · </span>}
                <a className="store-link" data-store={name.toLowerCase()} href={p.stores[name]} target="_blank" rel="noreferrer" data-track="store-click" data-track-store={name.toLowerCase()}>
                  {p.icon(name)}{name}
                </a>
              </span>
            ))}
          </p>
        </div>
        <BookToBoard />
      </main>
      <section className="below" aria-label={t("readersSaid")}>
        <div className="card">
          <i className="tape" aria-hidden />
          <p>{t("noteHello")}</p>
          <p>{t("noteBody")}</p>
          <p className="sig">Solomon</p>
        </div>
        <div className="said">
          <h2>{t("readersSaid")}</h2>
          <blockquote lang="en">Already started using it with my son, he loves it!<cite>{t("quoteCite")}</cite></blockquote>
          <blockquote lang="en">Now I can work through tactics books, add them to a Lichess study, and drill them this way.<cite>{t("quoteCite")}</cite></blockquote>
          <a className="btn btn-quiet reader-cta" href={`${home}read/`} data-track="read-panel" data-testid="demo-reader-open">{t("heroReaderCta")}</a>
        </div>
      </section>
    </>
  );
}
