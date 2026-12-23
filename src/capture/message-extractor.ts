import { normalizeRichContent } from "../render/code-normalizer";
import { htmlToMarkdown } from "../render/markdown-converter";
import { sanitizeHtml } from "../render/html-sanitizer";
import type { ArchivedMessage, MessageRole } from "../data/schema";
import { inferRole, stableId, textOf } from "../shared/utils";
import type { AdapterSelectors } from "./types";
import { registerMessageWrapper } from "./message-wrapper";
import { captureMarkup, MARKUP_FORMAT, RENDER_VERSION, renderMarkup, type Rendered } from "../render/render";

export interface MessageParts {
  /** The element that bounds the message; sources and attachments are searched in it. */
  wrapper: Element;
  /** The elements holding its text, in reading order. Empty means the wrapper itself. */
  contents: Element[];
  role: MessageRole;
  id: string;
  index: number;
}

export function extractMessagesFromDom(providerPrefix: string, selectors: AdapterSelectors, root: ParentNode = document, include?: (element: Element) => boolean): ArchivedMessage[] {
  const candidates = collectMessageElements(selectors, root, include);
  const messages: ArchivedMessage[] = [];
  const seen = new Set<string>();
  const contentElements = new Set<Element>();
  for (const element of candidates) {
    // Claude may mark both the message wrapper and its content with a message test id.
    if (contentElements.has(element)) continue;
    const content = findContentElement(element, selectors) ?? element;
    contentElements.add(content);
    const sourceId = element.getAttribute("data-message-id");
    if (sourceId && seen.has(sourceId)) continue;
    const message = messageFromElement(providerPrefix, element, content, messages.length, selectors);
    if (!message.text && !message.html) continue;
    if (sourceId) seen.add(sourceId);
    messages.push(message);
  }
  return messages;
}

/** The archived id of a message read under `key`. */
export function messageIdFor(providerPrefix: string, key: string): string {
  return key.startsWith(providerPrefix) ? key : `${providerPrefix}-${key}`;
}

export function buildMessage(providerPrefix: string, parts: MessageParts): ArchivedMessage {
  const contents = parts.contents.length > 0 ? parts.contents : [parts.wrapper];
  // The capture keeps the page's markup; what is shown is rendered from it (render/render.ts),
  // here as whenever the archive is shown. The html, text and markdown kept are a cache of it.
  const { markup, page } = captureMarkup(contents);
  const rendered = renderMarkup(markup, page ? { page } : {});
  const { html, text, markdown } = rendered ?? renderCopies(contents);
  const message: ArchivedMessage = {
    id: messageIdFor(providerPrefix, parts.id),
    index: parts.index,
    role: parts.role,
    text,
    markdown,
    html,
    rawHtml: rendered ? markup : contents.length === 1 ? contents[0]!.innerHTML : contents.map((content) => content.outerHTML).join("\n"),
    ...(rendered ? { markup: MARKUP_FORMAT, render: RENDER_VERSION, ...(page ? { page } : {}) } : {}),
    sourceRefs: [],
    attachmentRefs: [],
    artifactRefs: [],
    warnings: parts.role === "unknown" ? ["ROLE_UNCERTAIN"] : []
  };
  registerMessageWrapper(message, parts.wrapper);
  return message;
}

/** A page's markup XML cannot read back: rendered once, from copies of its blocks, and kept as is. */
function renderCopies(contents: Element[]): Rendered {
  const blocks = contents.map((content) => {
    const copy = content.cloneNode(true) as Element;
    normalizeRichContent(copy);
    return copy;
  });
  const html = sanitizeHtml(blocks.length === 1 ? blocks[0]!.innerHTML : blocks.map((block) => `<div>${block.innerHTML}</div>`).join(""));
  return { html, text: blocks.map(textOf).filter(Boolean).join("\n\n"), markdown: htmlToMarkdown(html) };
}

function collectMessageElements(selectors: AdapterSelectors, root: ParentNode, include?: (element: Element) => boolean): Element[] {
  for (const selector of selectors.messageContainers) {
    const elements = Array.from(root.querySelectorAll(selector)).filter(element => (!include || include(element)) && isUsefulMessageElement(element));
    if (elements.length > 0) return elements;
  }
  return [];
}

function isUsefulMessageElement(element: Element): boolean {
  const text = textOf(element);
  if (!text) return element.querySelector("img[src], a[download]") !== null;
  return !/^(copy|edit|retry|share)$/i.test(text);
}

function messageFromElement(
  providerPrefix: string,
  element: Element,
  content: Element,
  index: number,
  selectors: AdapterSelectors
): ArchivedMessage {
  const role = refineRole(inferRole(element), element, selectors);
  const id = element.getAttribute("data-message-id") || stableId(role, index);
  return buildMessage(providerPrefix, { wrapper: element, contents: [content], role, id, index });
}

function findContentElement(element: Element, selectors: AdapterSelectors): Element | undefined {
  for (const selector of selectors.contentContainers) {
    const found = element.matches(selector) ? element : element.querySelector(selector);
    if (found && textOf(found)) return found;
  }
  return undefined;
}

function refineRole(role: MessageRole, element: Element, selectors: AdapterSelectors): MessageRole {
  if (role !== "unknown") return role;
  const text = `${element.getAttribute("class") ?? ""} ${element.getAttribute("data-testid") ?? ""}`.toLowerCase();
  if (selectors.assistantHints.some((hint) => text.includes(hint))) return "assistant";
  if (selectors.userHints.some((hint) => text.includes(hint))) return "user";
  return "unknown";
}
