import { readerStyles as styles } from "./reader-styles";
import { readerControls } from "./reader-runtime";
import { readingWidths, readerSummary } from "./reader-controls";
import { providerIcon } from "../../shared/provider-icons";
import { rebuildWidgetMarkup } from "../../render/chatgpt/widgets";
import { normalizeRichContent } from "../../render/code-normalizer";
import { sanitizeHtml } from "../../render/html-sanitizer";
import { MARKUP_FORMAT, renderMessage } from "../../render/render";
import type { ArchivedMessage, ConversationArchive } from "../../data/schema";
import { escapeHtml } from "../../shared/utils";
import { typedQuestionHtml } from "../../render/typed-markdown";
import { brinsHtml } from "./brins-export";
import { providerNames } from "./ai-exporter";
import { excerptLabel, originalNumbersMap, type PartialExcerpt } from "./partial-export";
import { evaluateDilExpression } from "../../render/chatgpt/dil-expression";
import { activateReader, activateContent } from "./reader";
import { renderMarkdown, WHOLE } from "../../shared/markdown-render";
import { fileExtension, formatMediaSize } from "../../shared/media-attachments";
import { HELD, readCatchUp } from "../../data/held-conversations";

export function exportHtml(archive: ConversationArchive, excerpt?: PartialExcerpt): string {
  const numbers = originalNumbersMap(archive, excerpt);
  const provider = providerNames[archive.provider];
  const roles = { user: "Vous", assistant: provider, system: "Système", tool: "Outil", unknown: "Message" };
  const title = escapeHtml(archive.conversation.title);
  const date = new Date(archive.conversation.exportedAt).toLocaleDateString("fr-FR", { dateStyle: "long" });
  const images = new Map<string, Set<string>>();
  const archivedUrls = new Set<string>();
  for (const item of archive.attachments) {
    const url = item.localPath || item.originalUrl;
    if (!url || !/^(?:assets\/|https?:\/\/|blob:|data:image\/)/i.test(url)) continue;
    if (item.localPath) archivedUrls.add(url);
    const names = [item.filename];
    try {
      const source = new URL(item.originalUrl || "");
      names.push(decodeURIComponent(source.pathname.split("/").pop() || ""));
      for (const key of ["filename", "fileName", "name"]) names.push(source.searchParams.get(key) || "");
    } catch {}
    for (const name of names) {
      if (!name) continue;
      const key = name.normalize("NFC").trim().toLowerCase();
      const urls = images.get(key) ?? new Set<string>();
      urls.add(url);
      images.set(key, urls);
    }
  }
  const attachmentsById = new Map(archive.attachments.map(item => [item.id, item]));
  const messages = archive.messages.map((message, index) => {
    // Held in Brinfolio, each reply is signed by the moteur that wrote it.
    // Its model and power too, when they say more than its name: « Gemini · Aide au quotidien · Moyen ».
    const role = message.role === "assistant" && message.engine
      ? [message.engine.name, message.model && message.model !== message.engine.name ? message.model : "", message.power ?? ""].filter(Boolean).join(" · ")
      : roles[message.role] || "Message";
    const body = archive.provider === "gemini" && message.role === "user"
      ? geminiQuestion(renderMessage(message, archive.icons).html, message.rawHtml)
      : archive.provider === HELD ? heldHtml(message) : messageHtml(message, archive.icons);
    const typed = message.role === "user" ? catchUpHtml(message.text) ?? typedQuestionHtml(message.markdown || message.text, body) : undefined;
    const attached = archive.provider === HELD && message.attachmentRefs.length
      ? heldAttachmentsHtml(message, attachmentsById)
      : "";
    const displayNumber = excerpt?.numbers[index] ?? index + 1;
    return `<article id="${escapeHtml(message.id)}" class="message ${escapeHtml(message.role)}">
      <header><strong>${escapeHtml(role)}</strong><span>№ ${displayNumber}</span></header>
      <section>${attached}${typed ?? (imageReferences(body, message.rawHtml, images, archivedUrls) || `<p>${escapeHtml(message.text)}</p>`)}</section>
      ${message.warnings.length ? `<footer>${message.warnings.map(escapeHtml).join(", ")}</footer>` : ""}
    </article>`;
  }).join("\n");
  const sources = archive.sources.map((source, index) => {
    const label = escapeHtml(source.title || source.url || "Source " + (index + 1));
    return `<li>${source.url ? `<a href="${escapeHtml(source.url)}">${label}</a>` : label}</li>`;
  }).join("");
  const countLabel = excerpt ? escapeHtml(excerptLabel(excerpt)) : `${archive.messages.length} messages`;
  const singleAgent = archive.provider === HELD ? (() => {
    const replies = archive.messages.filter(m => m.role === "assistant" && m.engine?.kind === "agent");
    if (!replies.length || replies.length !== archive.messages.filter(m => m.role === "assistant").length) return undefined;
    const names = new Set(replies.map(m => m.engine!.name));
    if (names.size !== 1) return undefined;
    const name = replies[0]!.engine!.name;
    const iconProvider = /codex/i.test(name) ? "codex" as const : /antigravity|agy|gemini/i.test(name) ? "gemini" as const : "claude-code" as const;
    return { name, iconProvider };
  })() : undefined;
  const headerIcon = providerIcon(singleAgent ? singleAgent.iconProvider : archive.provider);
  const headerLabel = escapeHtml(singleAgent ? singleAgent.name : provider);
  const metaOrigin = archive.conversation.url
    ? `<a href="${escapeHtml(archive.conversation.url)}" target="_blank" rel="noopener noreferrer">${headerIcon}${headerLabel} ↗</a>`
    : `<span class="meta-origin">${headerIcon}${headerLabel}</span>`;
  return `<!doctype html>
<html lang="fr"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>${styles}</style></head>
<body><main>
${readerSummary}
<div class="thread">
  <div class="heading">
    <div class="meta">${metaOrigin}
    <span>${date}</span><span>${countLabel}</span>
    ${readingWidths}</div>
    <h1>${title}</h1>

  </div>
  ${messages}
  ${brinsHtml(archive, numbers)}
  ${sources ? `<details><summary>Sources (${archive.sources.length})</summary><ol>${sources}</ol></details>` : ""}
  <dialog aria-label="Image agrandie"><button>Fermer ×</button></dialog>
</div>
</main><script>(${activateReader.toString()})(document, ${readerControls.toString()}, ${activateContent.toString()}, ${evaluateDilExpression.toString()})</script></body></html>`;
}

/**
 * A message's HTML; a ChatGPT reply archived before its layouts (diagrams, cards, sliders) were
 * kept is rebuilt from the page's markup the archive also holds.
 */
/** `icons`: its archive's (ConversationArchive.icons). */
/**
 * A question sent to a site from a conversation held in Brinfolio (docs/moteurs.md, step 8): what
 * was given back to the site first, folded under one line, then the question as typed.
 */
function catchUpHtml(text: string): string | undefined {
  const read = readCatchUp(text);
  if (!read) return undefined;
  const count = read.count === 1 ? "1 message" : read.count + " messages";
  const question = read.question.split(/\n{2,}/).map(part => "<p>" + escapeHtml(part).replace(/\n/g, "<br>") + "</p>").join("");
  return `<details class="bf-catch-up"><summary>Contexte redonné par Brinfolio · ${count}</summary><div>${escapeHtml(read.context)}</div></details>${question}`;
}

/**
 * A message held in Brinfolio is drawn again from its Markdown, so earlier conversations
 * follow the rendering as it improves (headings, rules, nested lists). Built element by
 * element (shared/markdown-render.ts), never from the text as markup.
 */
function heldAttachmentsHtml(
  message: ArchivedMessage,
  byId: Map<string, ConversationArchive["attachments"][number]>
): string {
  const items: string[] = [];
  for (const ref of message.attachmentRefs) {
    const item = byId.get(ref);
    if (!item) continue;
    const url = item.localPath || item.originalUrl || "";
    const safeUrl = /^(?:assets\/|https?:\/\/|blob:|data:image\/)/i.test(url) ? url : "";
    const name = item.filename || "Pièce jointe";
    if (item.mimeType?.startsWith("image/") && safeUrl) {
      items.push(`<figure class="bf-attachment-image"><img src="${escapeHtml(safeUrl)}" alt="${escapeHtml(name)}" loading="lazy"></figure>`);
    } else {
      const ext = fileExtension(name).replace(/^\./, "").toUpperCase() || (item.mimeType === "application/pdf" ? "PDF" : "DOC");
      const size = item.sizeBytes ? `<span class="bf-attachment-size">${escapeHtml(formatMediaSize(item.sizeBytes))}</span>` : "";
      const inner = `<span class="bf-attachment-badge">${escapeHtml(ext)}</span><span class="bf-attachment-name">${escapeHtml(name)}</span>${size}`;
      items.push(safeUrl
        ? `<a class="bf-attachment-doc" href="${escapeHtml(safeUrl)}" download="${escapeHtml(name)}">${inner}</a>`
        : `<span class="bf-attachment-doc">${inner}</span>`);
    }
  }
  return items.length ? `<div class="bf-attachments">${items.join("")}</div>` : "";
}

function heldHtml(message: ArchivedMessage): string {
  if (typeof document === "undefined" || !message.markdown) return message.html;
  const box = document.createElement("div");
  box.append(renderMarkdown(message.markdown, document, WHOLE));
  return box.innerHTML;
}

export function messageHtml(message: ArchivedMessage, icons?: Record<string, string>): string {
  if (message.markup === MARKUP_FORMAT) return renderMessage(message, icons).html;
  const raw = message.rawHtml;
  if (!raw?.includes("data-d-component") || /class="(?:bf|dw)-/.test(message.html)) return legacyComponents(message.html);
  return sanitizeHtml(rebuildWidgetMarkup(raw, normalizeRichContent).innerHTML) || message.html;
}

/**
 * Archived before the components were named for Brinfolio (docs/composants.md), a reply holds
 * them as dw-*: the sanitizer reads them under their current names (bf-*).
 */
function legacyComponents(html: string): string {
  return /class="[^"]*\bdw-|\sdata-dw-/.test(html) ? sanitizeHtml(html) : html;
}

function imageReferences(html: string, raw: string | undefined, images: Map<string, Set<string>>, archivedUrls: Set<string>): string {
  if (!raw?.includes("source-inline-chip")) return html;
  const original = document.createElement("template");
  original.innerHTML = raw;
  const rendered = document.createElement("template");
  rendered.innerHTML = html;
  const spans = Array.from(rendered.content.querySelectorAll("span"));
  let cursor = 0;
  for (const source of original.content.querySelectorAll(".source-title")) {
    const button = source.closest("button");
    if (!button) continue;
    const title = source.textContent.trim();
    if (!title || !/\.(?:png|jpe?g|gif|webp|avif|heic)$/i.test(title)) continue;
    const pos = spans.findIndex((span, i) => i >= cursor && !span.childElementCount && span.textContent.trim() === title);
    if (pos < 0) continue;
    cursor = pos + 1;
    const span = spans[pos]!;
    const next = span.nextElementSibling;
    const count = next?.textContent.trim() || "";
    const named = button.getAttribute("aria-label")?.matchAll(/(?:PNG|JPE?G|GIF|WEBP|AVIF|HEIC)\s*:\s*([^,:]+?\.(?:png|jpe?g|gif|webp|avif|heic))\b/gi);
    const names = new Set([title, ...Array.from(named || [], m => m[1]!.trim())]);
    const group = document.createElement("span");
    group.className = "image-references";
    for (const name of names) {
      const urls = images.get(name.normalize("NFC").trim().toLowerCase());
      const url = urls?.size === 1 ? Array.from(urls)[0] : undefined;
      const link = document.createElement(url ? "a" : "button");
      link.textContent = name;
      if (url) {
        link.setAttribute("href", url);
        link.setAttribute("target", "_blank");
        link.setAttribute("rel", "noopener noreferrer");
        if (!archivedUrls.has(url)) link.setAttribute("data-online-image", name);
      } else {
        link.setAttribute("data-local-image", name);
        link.setAttribute("title", "Choisir cette image sur votre appareil");
      }
      group.append(link);
    }
    if (/^\+\s*\d+$/.test(count)) {
      const missing = Number(count.slice(1).trim()) + 1 - names.size;
      if (missing > 0) group.append(" + " + missing + " référence(s) non identifiée(s)");
      next?.remove();
    }
    span.replaceWith(group);
  }
  return rendered.innerHTML;
}

// Older archives retained Gemini's screen-reader heading but stripped its CSS class.
function geminiQuestion(html: string, raw?: string): string {
  if (!/<h5\b/i.test(html)) return html;
  const template = document.createElement("template");
  template.innerHTML = html;
  const heading = template.content.querySelector("h5");
  if (!heading) return html;
  const match = heading.textContent.trim().match(/^(?:vous avez dit|you said)\b\s*[:：]?\s*([\s\S]*)$/i);
  if (!match) return html;
  heading.remove();
  const compact = (value: string) => value.replace(/\s+/g, "");
  const rest = compact(template.content.textContent || "");
  const accessibleLabel = /<h5\b[^>]*\bclass=["'][^"']*\bscreen-reader-user-query-label\b/i.test(raw || "");
  return rest && (accessibleLabel || rest.startsWith(compact(match[1]!))) ? template.innerHTML : html;
}
