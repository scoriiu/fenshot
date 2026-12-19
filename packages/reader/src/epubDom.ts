import { resolvePath, type Epub, type EpubPart } from "./epub";
import { turnSaid } from "./pdf";

/**
 * A part of an EPUB made into the page's own elements, element by element, keeping only what a book needs to be
 * read: the words and their structure, tables, lists, links and pictures. A book's scripts, styles, forms and
 * frames never reach the page (a book is a file from anywhere), and its own look gives way to the reader's, so
 * every book reads alike, light or dark.
 */
export interface Figure {
  /** The picture's index in its part, 0-based, in reading order. */
  image: number;
  /** The picture's file in the zip. */
  path: string;
  el: HTMLElement;
  /** Who is to move, when a caption beside the picture says so ("Black to play"). */
  turn?: "w" | "b";
  /** The heading the picture is under (the chapter, the example), for the board to say where it is from. */
  where: string;
}

export interface BuiltPart {
  el: HTMLElement;
  figures: Figure[];
}

const KEEP = new Set([
  "p", "div", "section", "article", "aside", "header", "footer", "main", "blockquote", "pre", "code", "span", "em", "strong",
  "b", "i", "u", "s", "sub", "sup", "small", "br", "hr", "ul", "ol", "li", "dl", "dt", "dd", "table", "thead", "tbody", "tfoot",
  "tr", "td", "th", "caption", "figure", "figcaption", "h1", "h2", "h3", "h4", "h5", "h6", "abbr", "cite", "q", "kbd", "var", "mark",
]);
/** Old tags kept as the element that does the same now. */
const AS: Record<string, string> = { center: "div", big: "span", font: "span", tt: "code", strike: "s", del: "s", ins: "u", nav: "div" };
/** Dropped with everything inside them. */
const DROP = new Set(["script", "style", "noscript", "iframe", "object", "embed", "form", "input", "button", "select", "textarea", "audio", "video", "canvas", "math", "head", "title", "meta", "link", "template"]);

const centered = (el: Element) => el.getAttribute("align") === "center" || /text-align\s*:\s*center/i.test(el.getAttribute("style") ?? "") || el.localName === "center";

/** The words a caption could be in: the picture's own block, the blocks after it, its figure's caption. */
function turnBeside(original: Element): "w" | "b" | undefined {
  const block = original.closest("p, div, figure, td, li") ?? original.parentElement;
  const lines: string[] = [];
  const figcaption = original.closest("figure")?.getElementsByTagName("figcaption")[0];
  if (figcaption) lines.push(figcaption.textContent ?? "");
  if (block) lines.push(block.textContent ?? "");
  let next = block?.nextElementSibling ?? null;
  for (let i = 0; next && i < 2; i++, next = next.nextElementSibling) lines.push(next.textContent ?? "");
  for (const line of lines) {
    for (const piece of line.split(/\n|(?<=[.!])\s+/)) {
      const said = turnSaid(piece);
      if (said) return said;
    }
  }
  return undefined;
}

/**
 * The part as elements. `onLink`: where a link inside the book goes (its part, 1-based, and the place in it).
 * Ids are made unique across the book ("p<part>-<id>"), so a link finds its target in a book read as one page.
 */
export function buildPart(book: Epub, part: EpubPart, doc: Document): BuiltPart {
  const figures: Figure[] = [];
  let heading = part.title;
  const idOf = (n: number, id: string) => `p${n}-${id}`;

  const picture = (original: Element, src: string | null): HTMLElement | null => {
    if (!src) return null;
    const { path } = resolvePath(part.path, src);
    if (!book.has(path)) return null;
    const holder = doc.createElement("span");
    holder.className = "rd-ep-fig";
    // The picture is taken out of the zip when it comes near the screen (EpubReader), not with the whole book.
    const img = doc.createElement("img");
    img.dataset.path = path;
    img.alt = original.getAttribute("alt") ?? "";
    img.decoding = "async";
    const w = Number(original.getAttribute("width")), h = Number(original.getAttribute("height"));
    if (w > 0 && h > 0) { img.width = w; img.height = h; }
    img.draggable = false;
    holder.append(img);
    const figure: Figure = { image: figures.length, path, el: holder, turn: turnBeside(original), where: heading };
    holder.dataset.part = String(part.n);
    holder.dataset.image = String(figure.image);
    figures.push(figure);
    return holder;
  };

  const copy = (node: Node, into: HTMLElement) => {
    if (node.nodeType === Node.TEXT_NODE) { into.append(doc.createTextNode(node.textContent ?? "")); return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const name = el.localName.toLowerCase();
    if (DROP.has(name)) return;
    if (name === "img") { const pic = picture(el, el.getAttribute("src")); if (pic) into.append(pic); return; }
    if (name === "svg") {
      // An SVG is kept only for the picture it shows (a cover page draws its picture this way).
      const image = Array.from(el.getElementsByTagName("*")).find((e) => e.localName === "image");
      const pic = image && picture(image, image.getAttribute("href") ?? image.getAttributeNS("http://www.w3.org/1999/xlink", "href"));
      if (pic) into.append(pic);
      return;
    }
    if (name === "a") {
      const href = el.getAttribute("href");
      const hasPicture = el.getElementsByTagName("img").length > 0 || Array.from(el.getElementsByTagName("*")).some((e) => e.localName === "image");
      // A link around a picture leads to the picture alone: the picture is the diagram, a press on it opens it.
      if (!href || hasPicture) { el.childNodes.forEach((c) => copy(c, into)); return; }
      const a = doc.createElement("a");
      if (/^(https?:|mailto:)/i.test(href)) { a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer"; }
      else {
        const { path, anchor } = resolvePath(part.path, href);
        const n = book.partOf(path);
        if (n) { a.href = `#${anchor ? idOf(n, anchor) : `p${n}`}`; a.dataset.to = String(n); if (anchor) a.dataset.anchor = idOf(n, anchor); }
      }
      if (el.id) a.id = idOf(part.n, el.id);
      el.childNodes.forEach((c) => copy(c, a));
      into.append(a);
      return;
    }
    if (/^h[1-4]$/.test(name)) heading = (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 120) || heading;
    const tag = KEEP.has(name) ? name : AS[name];
    if (!tag) { el.childNodes.forEach((c) => copy(c, into)); return; }
    const out = doc.createElement(tag);
    if (el.id) out.id = idOf(part.n, el.id);
    if (centered(el)) out.className = "rd-ep-center";
    for (const attr of ["colspan", "rowspan", "lang", "dir"]) { const v = el.getAttribute(attr); if (v) out.setAttribute(attr, v); }
    el.childNodes.forEach((c) => copy(c, out));
    into.append(out);
  };

  const el = doc.createElement("section");
  el.className = "rd-ep-part";
  el.id = `p${part.n}`;
  el.dataset.part = String(part.n);
  part.body.childNodes.forEach((c) => copy(c, el));
  return { el, figures };
}
