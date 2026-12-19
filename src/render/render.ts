/**
 * The rendering (docs/architecture.md): a message's capture, as the page held it, turned into
 * Brinfolio's document (docs/composants.md), its text and its Markdown. The same function runs
 * when a conversation is captured and when it is shown, exported or written to the folder: an
 * improvement of a translator reaches every archive by raising RENDER_VERSION, without going
 * back to the sites.
 */

import { readDescription } from "../normalization/chatgpt-widgets";
import { normalizeRichContent } from "../normalization/code-normalizer";
import { sanitizeHtml } from "../normalization/html-sanitizer";
import { htmlToMarkdown } from "../normalization/markdown-converter";
import type { ArchivedMessage, PageData } from "../shared/schema";
import { textOf } from "../shared/utils";

import { RENDER_VERSION } from "./version";
export { RENDER_VERSION };

/** How a message's capture is kept: XHTML, read back as the very tree the page held. */
export const MARKUP_FORMAT = "xhtml";

export interface Rendered {
  html: string;
  text: string;
  markdown: string;
}

const XHTML = "http://www.w3.org/1999/xhtml";

export interface Capture {
  markup: string;
  /** Undefined when the page held nothing beside its markup. */
  page?: PageData;
}

/**
 * A message's blocks as the page holds them, serialized as XHTML. Read back as HTML, a block the
 * page put inside a paragraph (a source pill) would be moved out of it; read back as XML, the
 * tree is the one captured. What Brinfolio wrote into the page to be read with it (the
 * descriptions dil-state.ts writes) is taken out of the markup and kept as data: `page`.
 */
export function captureMarkup(contents: Element[]): Capture {
  const serializer = new (document.defaultView!.XMLSerializer)();
  const page: PageData = {};
  const markup = contents.map((content) => serializer.serializeToString(pageData(xmlSafe(content), page))).join("\n");
  return Object.keys(page).length ? { markup, page } : { markup };
}

/** Takes Brinfolio's own attributes out of a copy of the page, the data they carry into `page`. */
function pageData(copy: Element, page: PageData): Element {
  for (const container of [copy, ...Array.from(copy.querySelectorAll("[data-brinfolio-dil], [data-brinfolio-dil-loading]"))]) {
    const description = readDescription(container.getAttribute("data-brinfolio-dil"));
    const source = container.getAttribute("data-dil-source-message-id");
    if (description && source) (page.layouts ??= {})[source] = description;
    container.removeAttribute("data-brinfolio-dil");
    container.removeAttribute("data-brinfolio-dil-loading");
  }
  return copy;
}

export interface RenderInputs {
  /** The site icons kept when it was captured, by their address; those not kept are left out (they would load from the web). Without them, their addresses stay, for the capture to fetch them. */
  icons?: Record<string, string>;
  /** The data kept beside the markup. */
  page?: PageData;
}

/** Names XML takes (HTML takes more: « [class] », « @click »). */
const XML_NAME = /^[A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?$/;
/** Characters XML refuses, which a page may hold: controls, lone surrogates, U+FFFE and U+FFFF. */
const NOT_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** A copy of `content` that serializes as well-formed XML: what XML cannot hold is left out. */
function xmlSafe(content: Element): Element {
  const copy = content.cloneNode(true) as Element;
  const walker = copy.ownerDocument.createTreeWalker(copy, 0x1 | 0x4 | 0x80 /* elements, texts, comments */);
  const comments: Node[] = [];
  for (let node: Node | null = copy; node; node = walker.nextNode()) {
    if (node.nodeType === 8) comments.push(node);
    else if (node.nodeType === 3) {
      const text = node as Text;
      if (NOT_XML.test(text.data)) text.data = text.data.replace(NOT_XML, "");
      NOT_XML.lastIndex = 0;
    } else {
      for (const attr of Array.from((node as Element).attributes)) {
        if (!XML_NAME.test(attr.name)) (node as Element).removeAttribute(attr.name);
        else if (NOT_XML.test(attr.value)) attr.value = attr.value.replace(NOT_XML, "");
        NOT_XML.lastIndex = 0;
      }
    }
  }
  for (const comment of comments) comment.parentNode?.removeChild(comment);
  return copy;
}

/**
 * Renders a capture kept by captureMarkup. Read in a document of its own, inert: nothing it
 * holds loads or runs. Undefined when the markup is not well-formed XML.
 */
export function renderMarkup(markup: string, { icons, page }: RenderInputs = {}): Rendered | undefined {
  const view = document.defaultView!;
  const parsed = new view.DOMParser().parseFromString(`<root xmlns="${XHTML}">${markup}</root>`, "application/xhtml+xml");
  if (parsed.getElementsByTagName("parsererror").length) return undefined;
  const inert = document.implementation.createHTMLDocument("");
  const blocks = Array.from(parsed.documentElement.children, (element) => {
    const block = inert.importNode(element, true) as Element;
    inert.body.append(block);
    normalizeRichContent(block, page);
    if (icons) useIcons(block, icons);
    return block;
  });
  const html = sanitizeHtml(blocks.length === 1 ? blocks[0]!.innerHTML : blocks.map((block) => `<div>${block.innerHTML}</div>`).join(""));
  return {
    html,
    text: blocks.map(textOf).filter(Boolean).join("\n\n"),
    markdown: htmlToMarkdown(html)
  };
}

/** The site icons a rendered capture shows: their addresses, to be kept when it is captured. */
export function iconAddresses(html: string): string[] {
  const template = document.createElement("template");
  template.innerHTML = html;
  const found = new Set<string>();
  for (const image of Array.from(template.content.querySelectorAll("img.bf-favicon"))) found.add(image.getAttribute("src") ?? "");
  for (const link of Array.from(template.content.querySelectorAll("[data-bf-cites]"))) {
    for (const source of parseSources(link.getAttribute("data-bf-cites"))) if (typeof source.icon === "string") found.add(source.icon);
  }
  found.delete("");
  return Array.from(found).filter((address) => !address.startsWith("data:"));
}

/** An icon kept: a small raster picture, as data. One read from a folder may be anything else. */
const ICON = /^data:image\/(?:png|x-icon|vnd\.microsoft\.icon|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/;

function useIcons(root: Element, given: Record<string, string>): void {
  const icons: Record<string, string> = {};
  for (const [address, data] of Object.entries(given)) if (typeof data === "string" && ICON.test(data)) icons[address] = data;
  for (const image of Array.from(root.querySelectorAll("img.bf-favicon"))) {
    const kept = icons[image.getAttribute("src") ?? ""];
    if (kept) image.setAttribute("src", kept);
    else image.remove();
  }
  for (const link of Array.from(root.querySelectorAll("[data-bf-cites]"))) {
    const sources = parseSources(link.getAttribute("data-bf-cites"));
    for (const source of sources) {
      if (typeof source.icon !== "string") continue;
      if (icons[source.icon]) source.icon = icons[source.icon]!;
      else delete source.icon;
    }
    link.setAttribute("data-bf-cites", JSON.stringify(sources));
  }
}

function parseSources(value: string | null): Array<Record<string, string>> {
  try {
    const list = JSON.parse(value ?? "");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

const rendered = new Map<string, Rendered>();

/**
 * A message as shown: rendered from its capture with the current translators, or as it was
 * stored when its capture cannot be rendered again (captured before RENDER_VERSION existed).
 * `icons`: its archive's. Kept in memory for the page's life.
 */
export function renderMessage(message: ArchivedMessage, icons: Record<string, string> = {}): Rendered {
  const stored = { html: message.html, text: message.text, markdown: message.markdown };
  if (message.markup !== MARKUP_FORMAT || !message.rawHtml) return stored;
  if (message.render === RENDER_VERSION) return stored;
  const key = message.id + "\u0000" + fingerprint(message.rawHtml + "\u0000" + JSON.stringify(message.page ?? {})) + "\u0000" + Object.keys(icons).length;
  let result = rendered.get(key);
  if (!result) {
    result = renderMarkup(message.rawHtml, { icons, ...(message.page ? { page: message.page } : {}) }) ?? stored;
    if (rendered.size > 5000) rendered.clear();
    rendered.set(key, result);
  }
  return result;
}

/** A short digest of a capture, to tell two apart (FNV-1a, with its length). */
function fingerprint(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 0x01000193);
  return value.length.toString(36) + "." + (hash >>> 0).toString(36);
}
