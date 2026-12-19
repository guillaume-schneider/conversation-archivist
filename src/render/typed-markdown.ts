import { renderMarkdown } from "../shared/markdown-render";
import { escapeHtml } from "../shared/utils";

/**
 * A question typed or pasted in Markdown (a heading, a table, bold, a link…): the sites show it
 * as typed, its marks and all; the reader shows it formatted, the text typed kept on the block
 * (data-typed) for its copies and to be shown again as it was. Built by markdown-render.ts,
 * element by element: nothing typed becomes markup.
 */
export function typedQuestionHtml(typed: string, shown: string, doc: Document | undefined = globalThis.document): string | undefined {
  // Written where there is no page to build it in (a worker): kept as captured.
  if (!doc) return undefined;
  // Already formatted by the site (a question with its own structure): kept as captured.
  if (/<(?:h[1-6]|table|ul|ol|pre|blockquote|strong|b|em|a)\b/i.test(shown)) return undefined;
  if (!looksLikeMarkdown(typed)) return undefined;
  const box = doc.createElement("div");
  box.append(renderMarkdown(typed, doc));
  return `<div class="bf-typed" data-typed="${escapeHtml(typed)}">${box.innerHTML}</div>`;
}

/** Markdown by its structure: a single « 1. » or an asterisk in a sentence is not enough. */
export function looksLikeMarkdown(text: string): boolean {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines.some(line => /^\s*(?:#{1,6}\s+\S|```|~~~)/.test(line))) return true;
  if (lines.some((line, index) => /^\s*\|.*\|\s*$/.test(line) && /^[\s|:-]+$/.test(lines[index + 1] ?? "") && (lines[index + 1] ?? "").includes("-"))) return true;
  let run = 0;
  for (const line of lines) {
    run = /^\s*(?:[-*+]|\d+[.)])\s+\S/.test(line) ? run + 1 : 0;
    if (run >= 2) return true;
  }
  return /\*\*(?=\S)[^*\n]*\S\*\*|\[[^\]\n]+\]\([^()\s]+\)/.test(text);
}
