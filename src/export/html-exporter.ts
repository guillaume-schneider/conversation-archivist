import type { ConversationArchive } from "../shared/schema";
import { escapeHtml } from "../shared/utils";
import { activateReader } from "./reader";
import styles from "./reader.css?raw";

export function exportHtml(archive: ConversationArchive): string {
  const provider = { gemini: "Gemini", chatgpt: "ChatGPT", claude: "Claude" }[archive.provider];
  const roles = { user: "Vous", assistant: provider, system: "Système", tool: "Outil", unknown: "Message" };
  const title = escapeHtml(archive.conversation.title);
  const date = new Date(archive.conversation.exportedAt).toLocaleDateString("fr-FR", { dateStyle: "long" });
  const messages = archive.messages.map((message, index) => {
    const role = roles[message.role] || "Message";
    const body = archive.provider === "gemini" && message.role === "user"
      ? geminiQuestion(message.html, message.rawHtml) : message.html;
    return `<article id="${escapeHtml(message.id)}" class="message ${escapeHtml(message.role)}">
      <header><strong>${escapeHtml(role)}</strong><span>№ ${index + 1}</span></header>
      <section>${body || `<p>${escapeHtml(message.text)}</p>`}</section>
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
<aside aria-label="Navigation dans la conversation">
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
</main><script>(${activateReader.toString()})(document)</script></body></html>`;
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
