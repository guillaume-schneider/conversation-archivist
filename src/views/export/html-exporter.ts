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
import { evaluateDilExpression } from "../../render/chatgpt/dil-expression";
import { activateReader } from "./reader";
import readerStyles from "./reader.css?raw";
import componentStyles from "./components.css?raw";

const styles = readerStyles + "\n" + componentStyles;

/** Line length of the conversation: about 65 characters, 85, or all the room there is. */
const readingWidths = [
  ["narrow", "Étroite", 6],
  ["normal", "Normale", 9],
  ["wide", "Large", 13]
].map(([value, label, half]) => `<button type="button" role="radio" aria-checked="false" data-width="${value}" aria-label="${label}" title="Largeur ${String(label).toLowerCase()}"><svg viewBox="0 0 28 20" aria-hidden="true"><path d="M${14 - Number(half)} 6h${2 * Number(half)}M${14 - Number(half)} 10h${2 * Number(half)}M${14 - Number(half)} 14h${2 * Number(half) - 4}"/></svg></button>`).join("");

export function exportHtml(archive: ConversationArchive): string {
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
  const messages = archive.messages.map((message, index) => {
    const role = roles[message.role] || "Message";
    const body = archive.provider === "gemini" && message.role === "user"
      ? geminiQuestion(renderMessage(message, archive.icons).html, message.rawHtml) : messageHtml(message, archive.icons);
    const typed = message.role === "user" ? typedQuestionHtml(message.markdown || message.text, body) : undefined;
    return `<article id="${escapeHtml(message.id)}" class="message ${escapeHtml(message.role)}">
      <header><strong>${escapeHtml(role)}</strong><span>№ ${index + 1}</span></header>
      <section>${typed ?? (imageReferences(body, message.rawHtml, images, archivedUrls) || `<p>${escapeHtml(message.text)}</p>`)}</section>
      ${message.warnings.length ? `<footer>${message.warnings.map(escapeHtml).join(", ")}</footer>` : ""}
    </article>`;
  }).join("\n");
  const sources = archive.sources.map((source, index) => {
    const label = escapeHtml(source.title || source.url || "Source " + (index + 1));
    return `<li>${source.url ? `<a href="${escapeHtml(source.url)}">${label}</a>` : label}</li>`;
  }).join("");
  return `<!doctype html>
<html lang="fr"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>${styles}</style></head>
<body><main>
<aside id="reader-summary" aria-label="Navigation dans la conversation">
  <div class="resize-handle" role="separator" tabindex="0" aria-orientation="vertical" aria-controls="reader-summary" aria-label="Largeur du sommaire" title="Tirer pour régler la largeur · double-clic : largeur par défaut" aria-valuemin="14" aria-valuemax="40" aria-valuenow="20"></div>
  <div class="summary-head">
    <span class="summary-title">Sommaire</span>
    <button class="open-search" aria-label="Rechercher dans les messages" title="Rechercher dans les messages"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/></svg></button>
    <button class="toggle-summary" aria-controls="summary-body" aria-expanded="true" aria-label="Masquer le sommaire" title="Masquer le sommaire"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M9 4.5v15"/><path class="chevron" d="m16 9.5-2.5 2.5 2.5 2.5"/></svg></button>
  </div>
  <div id="summary-body" class="summary-body">
  <input type="search" aria-label="Rechercher dans les messages" placeholder="Rechercher un message…">
  <div class="steps"><button class="prev" aria-label="Précédent">↑</button>
    <output></output><button class="next" aria-label="Suivant">↓</button></div>
  <nav aria-label="Questions"></nav>
  <div class="ends"><button class="first">Début</button><button class="last">Fin</button></div>
  </div>
</aside>
<div class="thread">
  <div class="heading">
    <div class="meta"><a href="${escapeHtml(archive.conversation.url)}" target="_blank" rel="noopener noreferrer">${providerIcon(archive.provider)}${provider} ↗</a>
    <span>${date}</span><span>${archive.messages.length} messages</span>
    <span class="reading-width" role="radiogroup" aria-label="Largeur de lecture">${readingWidths}</span></div>
    <h1>${title}</h1>

  </div>
  ${messages}
  ${brinsHtml(archive)}
  ${sources ? `<details><summary>Sources (${archive.sources.length})</summary><ol>${sources}</ol></details>` : ""}
  <dialog aria-label="Image agrandie"><button>Fermer ×</button></dialog>
</div>
</main><script>(${activateReader.toString()})(document, ${evaluateDilExpression.toString()})</script></body></html>`;
}

/**
 * A message's HTML; a ChatGPT reply archived before its layouts (diagrams, cards, sliders) were
 * kept is rebuilt from the page's markup the archive also holds.
 */
/** `icons`: its archive's (ConversationArchive.icons). */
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
