import type { ConversationArchive } from "../shared/schema";
import { escapeHtml, safeUrl, warning } from "../shared/utils";
import { exportHtml } from "./html-exporter";

interface Asset {
  path: string;
  data: Uint8Array;
}

const extensions: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
  "image/avif": "avif", "image/svg+xml": "svg", "application/pdf": "pdf",
  "text/plain": "txt", "application/json": "json", "text/csv": "csv"
};

async function download(url: string, remaining: number) {
  const response = await fetch(url, {
    credentials: "same-origin", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(15000)
  });
  const mime = response.headers.get("content-type")?.split(";")[0]?.toLowerCase() ?? "";
  if (!response.ok || !response.body || mime.includes("html")) {
    await response.body?.cancel();
    throw new Error("Fichier inaccessible");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > remaining) {
      await reader.cancel();
      throw new RangeError("Limite de taille atteinte");
    }
    chunks.push(value);
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { data, mime };
}

export async function collectAssets(archive: ConversationArchive): Promise<Asset[]> {
  const saved = new Map<string, Asset & { mime: string }>();
  let remaining = 100 * 1024 * 1024;
  for (const item of archive.attachments) {
    const url = item.originalUrl;
    if (!url) continue;
    try {
      let asset = saved.get(url);
      if (!asset) {
        const googleImage = archive.provider === "gemini" && item.id.startsWith("image-") &&
          url.startsWith("https://lh3.googleusercontent.com/");
        const { data, mime } = await download(url, remaining).catch(async error => {
          if (!googleImage || error instanceof RangeError) throw error;
          const image = await chrome.runtime.sendMessage({ type: "ARCHIVIST_GEMINI_IMAGE", url });
          if (!image) throw error;
          return download(image, remaining);
        });
        const suffix = item.filename?.match(/\.(pdf|docx?|xlsx?|pptx?|csv|txt|zip|json|md|png|jpe?g|gif|webp|avif)$/i)?.[1];
        const ext = extensions[mime] ?? suffix ?? "bin";
        asset = { path: "assets/" + item.id + "." + ext, data, mime };
        remaining -= data.byteLength;
        saved.set(url, asset);
      }
      item.localPath = asset.path;
      item.sizeBytes = asset.data.length;
      item.mimeType = asset.mime;
      item.status = "downloaded";
    } catch (error) {
      item.status = "failed";
      const code = error instanceof RangeError ? "ASSET_SIZE_LIMIT" : "ASSET_UNAVAILABLE";
      item.warnings.push(code);
      const reason = error instanceof RangeError ? "limite de 100 Mio atteinte" : "téléchargement impossible";
      archive.diagnostics.warnings.push(warning(code, (item.filename || item.id) + " — " + reason, item.messageId));
      if (archive.diagnostics.status === "complete") archive.diagnostics.status = "partial";
    }
  }
  return Array.from(saved.values());
}

export function offlineHtml(archive: ConversationArchive): string {
  const paths = new Map(archive.attachments.map(item => [item.originalUrl, item.localPath]));
  const messages = archive.messages.map(message => {
    const template = document.createElement("template");
    template.innerHTML = message.html;
    for (const node of template.content.querySelectorAll("img[src], a[href]")) {
      const attr = node.tagName === "IMG" ? "src" : "href";
      const url = safeUrl(node.getAttribute(attr))?.href;
      const path = paths.get(url);
      if (path) node.setAttribute(attr, path);
      else if (attr === "src") node.replaceWith(node.getAttribute("alt") || "[Image externe]");
      else if (url) node.setAttribute(attr, url);
    }
    if (archive.provider === "gemini") {
      const displayed = new Set(Array.from(template.content.querySelectorAll("img"), img => img.getAttribute("src")));
      for (const item of archive.attachments) {
        if (item.messageId !== message.id || !item.id.startsWith("image-") || !item.localPath || displayed.has(item.localPath)) continue;
        const image = document.createElement("img");
        image.src = item.localPath;
        image.alt = item.filename ?? "Image";
        template.content.append(image);
        displayed.add(item.localPath);
      }
    }
    return { ...message, html: template.innerHTML };
  });
  const list = archive.attachments.map(item => {
    const name = escapeHtml(item.filename || item.id);
    if (item.localPath) return '<li><a href="' + item.localPath + '">' + name + '</a></li>';
    if (item.originalUrl) return '<li><a href="' + escapeHtml(item.originalUrl) + '">' + name + '</a> · En ligne uniquement</li>';
    return "<li>" + name + " · Adresse indisponible</li>";
  });
  const html = exportHtml({ ...archive, messages });
  return list.length ? html.replace("</main>", () => "<h2>Fichiers et images</h2><ul>" + list.join("") + "</ul></main>") : html;
}
