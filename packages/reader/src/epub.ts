import { strFromU8, unzipSync } from "fflate";

/**
 * An EPUB book, opened in the browser (founder 2026-12-19: "let's implement properly", EPUB beside PDF): the zip
 * is read here and nothing leaves the device. The book is its spine, in order: each part (a chapter, as the book
 * splits itself) is parsed once into a document; its pictures are taken out of the zip only when they are shown
 * or read, so a book of 40 MB does not sit twice in memory.
 *
 * A book with DRM cannot be read (its parts are encrypted): it is refused with a word the reader can act on, not
 * shown as an empty book. Kindle files are not EPUB at all.
 */
export interface EpubChapter {
  title: string;
  /** The part of the book it is in, 1-based (as a PDF's chapters name a page). */
  page: number;
  depth: number;
  /** The place inside the part, when the contents point at one. */
  anchor?: string;
}

export interface EpubPart {
  /** 1-based, in the order of the book. */
  n: number;
  /** The part's file in the zip. */
  path: string;
  title: string;
  body: Element;
}

export interface Epub {
  kind: "epub";
  /** The title the book gives itself. */
  title: string;
  parts: EpubPart[];
  chapters: EpubChapter[];
  /** The book's cover picture, as its path in the zip. */
  cover?: string;
  /** The part a file of the book belongs to (a link's target), 1-based; 0 when it is not a part of the reading. */
  partOf(path: string): number;
  /** A file of the book as an address the page can show (made once, kept until the book is closed). */
  url(path: string): string | undefined;
  /** The book holds this file. */
  has(path: string): boolean;
  /** A file of the book as a Blob, for a picture to be read. */
  blob(path: string): Blob | undefined;
  close(): void;
}

/** Why a file is not a book that can be read here: its name is what the reader is told (ReadApp, messageFor). */
export class EpubError extends Error {
  constructor(name: "DrmError" | "NotEpub", message: string) {
    super(message);
    this.name = name;
  }
}

const MIME: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", svg: "image/svg+xml", webp: "image/webp", bmp: "image/bmp" };
const mimeOf = (path: string) => MIME[path.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

/** A link inside the book, from the file it is in: the path of its target in the zip, and the place in it. */
export function resolvePath(from: string, href: string): { path: string; anchor?: string } {
  const [file, anchor] = href.split("#");
  if (!file) return { path: from, anchor: anchor || undefined };
  const base = new URL(from, "https://book.invalid/");
  const target = new URL(file, base);
  let path = target.pathname.slice(1);
  try { path = decodeURIComponent(path); } catch { /* a name that is not percent-encoded stays as it is */ }
  return { path, anchor: anchor || undefined };
}

/** Fonts are often hidden this way (the book stays readable); anything else encrypted is DRM. */
const FONT_HIDING = new Set(["http://www.idpf.org/2008/embedding", "http://ns.adobe.com/pdf/enc#RC"]);

function parseXml(text: string, type: DOMParserSupportedType = "application/xhtml+xml"): Document {
  const doc = new DOMParser().parseFromString(text, type);
  // A part that is not well-formed XML (common in old books) is read as HTML, as a browser would.
  if (type !== "text/html" && doc.getElementsByTagName("parsererror").length) return new DOMParser().parseFromString(text, "text/html");
  return doc;
}

const byLocal = (root: ParentNode, name: string) => Array.from((root as Element).getElementsByTagName("*")).filter((e) => e.localName === name);

/** The book's contents: EPUB 3's navigation page, else the older table (NCX). */
function contentsOf(opf: Document, opfPath: string, text: (path: string) => string | undefined, partOf: (path: string) => number): EpubChapter[] {
  const items = byLocal(opf, "item");
  const out: EpubChapter[] = [];
  const add = (title: string, href: string, from: string, depth: number) => {
    const { path, anchor } = resolvePath(from, href);
    const page = partOf(path);
    const words = title.replace(/\s+/g, " ").trim();
    if (page && words && depth < 3) out.push({ title: words, page, depth, anchor });
  };
  const nav = items.find((i) => (i.getAttribute("properties") ?? "").split(/\s+/).includes("nav"));
  if (nav) {
    const path = resolvePath(opfPath, nav.getAttribute("href") ?? "").path;
    const page = text(path);
    if (page) {
      const doc = parseXml(page);
      const toc = byLocal(doc, "nav").find((n) => (n.getAttribute("epub:type") ?? n.getAttributeNS("http://www.idpf.org/2007/ops", "type") ?? "").includes("toc")) ?? byLocal(doc, "nav")[0];
      const walk = (list: Element, depth: number) => {
        for (const li of Array.from(list.children).filter((c) => c.localName === "li")) {
          const link = Array.from(li.children).find((c) => c.localName === "a" || c.localName === "span");
          if (link?.localName === "a") add(link.textContent ?? "", link.getAttribute("href") ?? "", path, depth);
          const inner = Array.from(li.children).find((c) => c.localName === "ol" || c.localName === "ul");
          if (inner) walk(inner, depth + 1);
        }
      };
      const top = toc && Array.from(toc.children).find((c) => c.localName === "ol" || c.localName === "ul");
      if (top) walk(top, 0);
      if (out.length) return out;
    }
  }
  const ncx = items.find((i) => i.getAttribute("media-type") === "application/x-dtbncx+xml");
  if (ncx) {
    const path = resolvePath(opfPath, ncx.getAttribute("href") ?? "").path;
    const page = text(path);
    if (page) {
      const doc = parseXml(page, "application/xml");
      const walk = (parent: Element, depth: number) => {
        for (const point of Array.from(parent.children).filter((c) => c.localName === "navPoint")) {
          const label = byLocal(point, "text")[0]?.textContent ?? "";
          const src = byLocal(point, "content")[0]?.getAttribute("src") ?? "";
          add(label, src, path, depth);
          walk(point, depth + 1);
        }
      };
      const map = byLocal(doc, "navMap")[0];
      if (map) walk(map, 0);
    }
  }
  return out;
}

/**
 * A part that only shows one picture, reached by a link around that same picture elsewhere ("linked image" pages,
 * as Project Gutenberg's books have one for each of their diagrams): read in order, the book would show every
 * diagram twice. Measured 2026-12-19 on Capablanca's Chess Fundamentals: 152 of its 158 parts are such pages.
 */
function pictureOnly(body: Element): boolean {
  return body.getElementsByTagName("img").length + byLocal(body, "image").length <= 1 && (body.textContent ?? "").replace(/\s+/g, "").length < 60;
}

export async function openEpub(file: Blob): Promise<Epub> {
  const zip = new Uint8Array(await file.arrayBuffer());
  let names: string[];
  const texts = new Map<string, string>();
  try {
    // The words of the book now (they are small); the pictures later, one by one, when they are needed.
    const words = unzipSync(zip, { filter: (f) => !/\.(jpe?g|png|gif|webp|bmp|svg|ttf|otf|woff2?|mp3|mp4|m4a)$/i.test(f.name) });
    for (const [name, data] of Object.entries(words)) texts.set(name, strFromU8(data));
    names = [];
    unzipSync(zip, { filter: (f) => { names.push(f.name); return false; } });
  } catch {
    throw new EpubError("NotEpub", "not a zip");
  }
  const text = (path: string) => texts.get(path);

  if (texts.has("META-INF/rights.xml") || texts.has("META-INF/sinf.xml")) throw new EpubError("DrmError", "drm");
  const encryption = text("META-INF/encryption.xml");
  if (encryption) {
    const methods = byLocal(parseXml(encryption, "application/xml"), "EncryptionMethod").map((m) => m.getAttribute("Algorithm") ?? "");
    if (methods.some((m) => !FONT_HIDING.has(m))) throw new EpubError("DrmError", "drm");
  }

  const container = text("META-INF/container.xml");
  const opfPath = container && byLocal(parseXml(container, "application/xml"), "rootfile")[0]?.getAttribute("full-path");
  const opfText = opfPath && text(opfPath);
  if (!opfPath || !opfText) throw new EpubError("NotEpub", "no package");
  const opf = parseXml(opfText, "application/xml");

  const manifest = new Map<string, { path: string; type: string; properties: string }>();
  for (const item of byLocal(opf, "item")) {
    const id = item.getAttribute("id"), href = item.getAttribute("href");
    if (id && href) manifest.set(id, { path: resolvePath(opfPath, href).path, type: item.getAttribute("media-type") ?? "", properties: item.getAttribute("properties") ?? "" });
  }
  const spine = byLocal(opf, "itemref")
    .filter((r) => r.getAttribute("linear") !== "no")
    .map((r) => manifest.get(r.getAttribute("idref") ?? ""))
    .filter((m): m is { path: string; type: string; properties: string } => !!m && /html|xml/.test(m.type) && texts.has(m.path));

  const parsed = spine.map((m) => ({ path: m.path, doc: parseXml(texts.get(m.path) ?? "") }));
  // Parts that only repeat a picture shown elsewhere through a link around it (pictureOnly).
  const linkedPictures = new Set<string>();
  for (const { path, doc } of parsed) {
    for (const a of byLocal(doc, "a")) {
      const href = a.getAttribute("href");
      if (href && !/^[a-z]+:/i.test(href) && (a.getElementsByTagName("img").length || byLocal(a, "image").length)) linkedPictures.add(resolvePath(path, href).path);
    }
  }
  const kept = parsed.filter(({ path, doc }, i) => {
    const body = doc.body ?? doc.documentElement;
    return !(i > 0 && linkedPictures.has(path) && pictureOnly(body));
  });
  const indexOf = new Map(kept.map((p, i) => [p.path, i + 1]));
  const partOf = (path: string) => indexOf.get(path) ?? 0;

  const chapters = contentsOf(opf, opfPath, text, partOf);
  const parts: EpubPart[] = kept.map(({ path, doc }, i) => {
    const body = doc.body ?? doc.documentElement;
    const heading = byLocal(body, "h1")[0] ?? byLocal(body, "h2")[0] ?? byLocal(body, "h3")[0];
    const named = chapters.find((c) => c.page === i + 1 && c.depth === 0) ?? chapters.find((c) => c.page === i + 1);
    return { n: i + 1, path, body, title: (named?.title ?? heading?.textContent ?? doc.title ?? "").replace(/\s+/g, " ").trim() };
  });
  if (!parts.length) throw new EpubError("NotEpub", "no text");

  const coverId = byLocal(opf, "meta").find((m) => m.getAttribute("name") === "cover")?.getAttribute("content");
  const cover = [...manifest.values()].find((m) => m.properties.split(/\s+/).includes("cover-image"))?.path ?? (coverId ? manifest.get(coverId)?.path : undefined);
  const title = (byLocal(opf, "title")[0]?.textContent ?? "").replace(/\s+/g, " ").trim();

  const known = new Set(names);
  const blobs = new Map<string, Blob>(), urls = new Map<string, string>();
  const blob = (path: string): Blob | undefined => {
    if (!known.has(path)) return undefined;
    let b = blobs.get(path);
    if (!b) {
      const data = unzipSync(zip, { filter: (f) => f.name === path })[path];
      if (!data) return undefined;
      b = new Blob([data], { type: mimeOf(path) });
      blobs.set(path, b);
    }
    return b;
  };
  return {
    kind: "epub",
    title,
    parts,
    chapters,
    cover: cover && known.has(cover) ? cover : undefined,
    partOf,
    has: (path) => known.has(path),
    blob,
    url(path) {
      let u = urls.get(path);
      if (!u) {
        const b = blob(path);
        if (!b) return undefined;
        u = URL.createObjectURL(b);
        urls.set(path, u);
      }
      return u;
    },
    close() {
      for (const u of urls.values()) URL.revokeObjectURL(u);
      urls.clear();
      blobs.clear();
    },
  };
}

/** The book's cover as a small picture (a data URL) for its card in the library, as a PDF's first page is. */
export async function epubCover(book: Epub): Promise<string | undefined> {
  const first = book.parts.map((p) => ({ p, img: p.body.getElementsByTagName("img")[0] })).find((x) => x.img);
  const path = book.cover ?? (first ? resolvePath(first.p.path, first.img.getAttribute("src") ?? "").path : undefined);
  const b = path ? book.blob(path) : undefined;
  if (!b) return undefined;
  try {
    const bitmap = await createImageBitmap(b);
    const canvas = document.createElement("canvas");
    const k = 160 / bitmap.width;
    canvas.width = 160;
    canvas.height = Math.round(bitmap.height * k);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL("image/jpeg", 0.8);
  } catch {
    return undefined;
  }
}
