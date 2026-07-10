import type { ConversationArchive } from "../shared/schema";
import { escapeHtml } from "../shared/utils";

export function exportHtml(archive: ConversationArchive): string {
  const messages = archive.messages
    .map(
      (message) => `<article id="${escapeHtml(message.id)}" class="message ${message.role}">
<header><span>${message.index + 1}</span><strong>${escapeHtml(message.role)}</strong></header>
<section>${message.html || `<p>${escapeHtml(message.text)}</p>`}</section>
${message.warnings.length ? `<footer>${message.warnings.map(escapeHtml).join(", ")}</footer>` : ""}
</article>`
    )
    .join("\n");
  const sources = archive.sources
    .map((source, index) => {
      const title = escapeHtml(source.title ?? source.url ?? `Source ${index + 1}`);
      const href = source.url ? ` href="${escapeHtml(source.url)}"` : "";
      return `<li><a${href}>${title}</a><small>${escapeHtml(source.messageId)}${source.domain ? ` - ${escapeHtml(source.domain)}` : ""}</small></li>`;
    })
    .join("\n");
  return `<!doctype html>
<html lang="${escapeHtml(archive.conversation.language ?? "en")}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(archive.conversation.title)}</title>
<style>
body{margin:0;font:15px/1.55 system-ui,-apple-system,Segoe UI,sans-serif;color:#1f2933;background:#f7f7f4}
main{max-width:980px;margin:0 auto;padding:32px 18px}
h1{font-size:28px;margin:0 0 8px}
.meta{color:#52606d;margin-bottom:24px}
.message{border:1px solid #d9ded8;background:#fff;border-radius:8px;margin:14px 0;padding:16px}
.message.user{border-left:4px solid #376996}.message.assistant{border-left:4px solid #3f7d20}.message.unknown{border-left:4px solid #8d6e63}
header{display:flex;gap:10px;align-items:center;color:#52606d;margin-bottom:10px}
pre{overflow:auto;background:#111827;color:#f9fafb;padding:12px;border-radius:6px}
code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
table{border-collapse:collapse;width:100%;margin:10px 0}td,th{border:1px solid #d9ded8;padding:6px;text-align:left}
blockquote{border-left:3px solid #b7c1b2;margin-left:0;padding-left:12px;color:#3e4c59}
img{max-width:100%;height:auto}footer{color:#8a4b00;font-size:13px;margin-top:10px}
a{color:#1d4ed8}
</style>
</head>
<body><main>
<h1>${escapeHtml(archive.conversation.title)}</h1>
<div class="meta">${escapeHtml(archive.provider)} - ${escapeHtml(archive.conversation.exportedAt)} - <a href="${escapeHtml(archive.conversation.url)}">${escapeHtml(archive.conversation.url)}</a></div>
${messages}
<h2>Sources</h2>
<ol>${sources || "<li>Aucune source detectee.</li>"}</ol>
</main></body></html>`;
}
