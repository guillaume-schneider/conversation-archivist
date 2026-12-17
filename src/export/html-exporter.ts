import type { ConversationArchive } from "../shared/schema";
import { escapeHtml } from "../shared/utils";
import { activateReader, activateWidths, widthControls } from "./reader";
import styles from "./reader.css?raw";

export function exportHtml(archive: ConversationArchive): string {
  const provider = { gemini: "Gemini", chatgpt: "ChatGPT", claude: "Claude" }[archive.provider];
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
      ? geminiQuestion(message.html, message.rawHtml) : message.html;
    return `<article id="${escapeHtml(message.id)}" class="message ${escapeHtml(message.role)}">
      <header><strong>${escapeHtml(role)}</strong><span>№ ${index + 1}</span></header>
      <section>${imageReferences(body, message.rawHtml, images, archivedUrls) || `<p>${escapeHtml(message.text)}</p>`}</section>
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
<div class="reader-tools">
  <button class="toggle-summary" aria-controls="reader-summary" aria-expanded="true">Masquer le sommaire</button>
  <details class="layout"><summary>Paramètres de lecture</summary><div>${widthControls}
    <label hidden>Relier les images d’un dossier <input class="image-folder" type="file" webkitdirectory multiple></label>
  </div></details>
</div>
<aside id="reader-summary" aria-label="Navigation dans la conversation">
  <input type="search" aria-label="Rechercher dans les messages" placeholder="Rechercher un message…">
  <div class="steps"><button class="prev" aria-label="Précédent">↑</button>
    <output></output><button class="next" aria-label="Suivant">↓</button></div>
  <nav aria-label="Questions"></nav>
  <div class="ends"><button class="first">Début</button><button class="last">Fin du fil</button></div>
</aside>
<div class="thread">
  <div class="heading">
    <div class="meta"><a href="${escapeHtml(archive.conversation.url)}" target="_blank" rel="noopener noreferrer">${provider} ↗</a>
    <span>${date}</span><span>${archive.messages.length} messages</span></div>
    <h1>${title}</h1>

  </div>
  ${messages}
  ${sources ? `<details><summary>Sources (${archive.sources.length})</summary><ol>${sources}</ol></details>` : ""}
  <dialog aria-label="Image agrandie"><button>Fermer ×</button></dialog>
</div>
</main><script>(${activateWidths.toString()})(document, document.querySelector("main"));(${activateReader.toString()})(document)</script></body></html>`;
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
