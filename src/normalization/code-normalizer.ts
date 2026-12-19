import { normalizeWidgets } from "./chatgpt-widgets";
import type { PageData } from "../shared/schema";
import { normalizeGeminiWidgets } from "./gemini-widgets";
import { normalizeClaudeWidgets } from "./claude-widgets";

export interface CodeBlock {
  language?: string;
  filename?: string;
  code: string;
}

export function extractCodeBlock(pre: Element): CodeBlock {
  const codeElement = pre.querySelector("code") ?? pre;
  const languageClass = Array.from(codeElement.classList).find((name) =>
    /^(language-|lang-)/.test(name)
  );
  const language = languageClass?.replace(/^(language-|lang-)/, "");
  const filename =
    pre.getAttribute("data-filename") ??
    pre.querySelector("[data-filename]")?.getAttribute("data-filename") ??
    undefined;
  return {
    code: codeTextOf(codeElement),
    ...(language ? { language } : {}),
    ...(filename ? { filename } : {})
  };
}

/**
 * Rewrites provider-specific markup inside a detached copy of a message into the plain
 * HTML the sanitizer and the Markdown converter understand. Run it before sanitizing:
 * the sanitizer drops the data-* attributes these rules key on.
 */
/** `page`: the message's data kept beside its markup (PageData), which the translators read. */
export function normalizeRichContent(root: Element, page?: PageData): void {
  // Screen-reader headings ("You said:", "ChatGPT said:") are not visible content.
  for (const hidden of Array.from(root.querySelectorAll(".sr-only"))) hidden.remove();
  for (const block of Array.from(root.querySelectorAll("[data-code-block]"))) {
    block.replaceWith(canonicalCodeBlock(block));
  }
  // ChatGPT 2026-10 renders inline code as <span class="InlineCode-…">.
  for (const span of Array.from(root.querySelectorAll("[class*='InlineCode-']"))) {
    if (span.closest("pre, code")) continue;
    const code = root.ownerDocument.createElement("code");
    code.textContent = span.textContent ?? "";
    span.replaceWith(code);
  }
  normalizeWidgets(root, page);
  normalizeGeminiWidgets(root);
  normalizeClaudeWidgets(root);
}

/**
 * Text of a code element with its line structure: lines rendered as block elements or
 * separated by <br> get their newline back, which textContent alone would drop.
 */
export function codeTextOf(root: Node): string {
  let out = "";
  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.textContent ?? "";
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const tag = (node as Element).tagName;
    if (tag === "BR") {
      out += "\n";
      return;
    }
    const isBlock = tag === "DIV" || tag === "P";
    if (isBlock && out && !out.endsWith("\n")) out += "\n";
    node.childNodes.forEach(visit);
    if (isBlock && out && !out.endsWith("\n")) out += "\n";
  };
  root.childNodes.forEach(visit);
  return out.replace(/\n$/, "");
}

// ChatGPT 2026-10 code block: a [data-code-block] root holding a header row (icon,
// language label, copy/wrap controls), then the code as [data-code-block-source] > code
// or as pre > code.
function canonicalCodeBlock(block: Element): Element {
  const doc = block.ownerDocument;
  const header = codeBlockHeader(block);
  const language = header ? languageLabel(header) : undefined;
  const body =
    block.querySelector("[data-code-block-source]") ??
    block.querySelector("pre") ??
    Array.from(block.querySelectorAll("code")).find((code) => !header?.contains(code));
  const pre = doc.createElement("pre");
  const code = doc.createElement("code");
  if (language) code.className = `language-${language}`;
  code.textContent = body ? codeTextOf(body) : "";
  pre.append(code);
  return pre;
}

// The header row is the root's child holding the copy/wrap controls: nothing in its
// class names says "header".
function codeBlockHeader(block: Element): Element | undefined {
  let node = block.querySelector("[data-code-block-controls]");
  while (node && node.parentElement !== block) node = node.parentElement;
  return node ?? undefined;
}

function languageLabel(header: Element): string | undefined {
  const copy = header.cloneNode(true) as Element;
  for (const noise of Array.from(copy.querySelectorAll("[data-code-block-controls], button, svg"))) noise.remove();
  const label = (copy.textContent ?? "").trim().toLowerCase().replace(/\s+/g, "");
  return /^[\w#+.-]{1,30}$/.test(label) ? label : undefined;
}
