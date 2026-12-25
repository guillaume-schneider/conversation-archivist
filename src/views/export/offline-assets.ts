import type { ArchivedAttachment, ConversationArchive, Provider } from "../../data/schema";
import { escapeHtml, safeUrl, warning } from "../../shared/utils";
import { exportHtml, messageHtml } from "./html-exporter";
import { capturePreview } from "./gemini-preview";
import type { PartialExcerpt } from "./partial-export";

export interface Asset {
  path: string;
  data: Uint8Array;
}

const extensions: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
  "image/avif": "avif", "image/svg+xml": "svg", "application/pdf": "pdf",
  "text/plain": "txt", "application/json": "json", "text/csv": "csv"
};

async function download(url: string, remaining: number) {
  const response = await fetch(url, { credentials: "same-origin", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(15000) });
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

/** A picture from a site's image host, read by the service worker (see IMAGE_HOSTS there). */
async function googlePreview(url: string, remaining: number) {
  const reply = await chrome.runtime.sendMessage({ type: "ARCHIVIST_IMAGE", url });
  return decodeImage(reply, remaining);
}

function decodeImage(reply: { base64?: string; mime?: string; failure?: string }, remaining: number) {
  if (!reply?.base64) throw new Error(reply?.failure || "Le service de copie ne répond pas");
  const binary = atob(reply.base64);
  if (binary.length > remaining) throw new RangeError();
  const data = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) data[i] = binary.charCodeAt(i);
  return { data, mime: String(reply.mime) };
}

/** Gemini shows 512 px previews; the `=s0` size option asks Google for the stored original. */
function fullSize(url: string) {
  const target = new URL(url);
  target.pathname = target.pathname.replace(/(=[\w-]*)?$/, "=s0");
  return target.href;
}

/** Downloads one attachment: from the page for most sites, through the service worker for Google images. */
export async function fetchAttachment(provider: Provider, item: ArchivedAttachment, remaining: number) {
  const url = item.originalUrl;
  if (!url) throw new Error("Adresse indisponible");
  const googleImage = provider === "gemini" && item.id.startsWith("image-") &&
    url.startsWith("https://lh3.googleusercontent.com/");
  // The pictures of ChatGPT's search results, on OpenAI's image host: no CORS grant either.
  const openaiImage = provider === "chatgpt" && item.id.startsWith("image-") && url.startsWith("https://images.openai.com/");
  // Gemini's page origin gets no CORS grant from Google and the image redirects through
  // lh3.google.com, so only the service worker, with host access to both, can read it.
  const file = googleImage
    ? await googlePreview(fullSize(url), remaining).catch(() => googlePreview(url, remaining))
    : openaiImage ? await googlePreview(url, remaining) : await download(url, remaining);
  if ((googleImage || openaiImage) && file.mime === "application/octet-stream") {
    const head = String.fromCharCode(...file.data.subarray(0, 12));
    if (head.startsWith("\x89PNG")) file.mime = "image/png";
    else if (head.startsWith("\xff\xd8\xff")) file.mime = "image/jpeg";
    else if (head.startsWith("GIF8")) file.mime = "image/gif";
    else if (head.endsWith("WEBP")) file.mime = "image/webp";
    else if (head.includes("ftypavif")) file.mime = "image/avif";
    else throw new Error("Format binaire inconnu");
  }
  return file;
}

/** Where an attachment's file sits inside an archive folder. */
export function assetPath(item: ArchivedAttachment, mime: string): string {
  const suffix = item.filename?.match(/\.(pdf|docx?|xlsx?|pptx?|csv|txt|zip|json|md|png|jpe?g|gif|webp|avif)$/i)?.[1];
  return "assets/" + item.id + "." + (extensions[mime] ?? suffix?.toLowerCase() ?? "bin");
}

export function failureReason(error: unknown): { code: string; reason: string } {
  return error instanceof RangeError
    ? { code: "ASSET_SIZE_LIMIT", reason: "limite de 100 Mio atteinte" }
    : { code: "ASSET_UNAVAILABLE", reason: error instanceof Error ? error.message : "téléchargement impossible" };
}

export async function collectAssets(archive: ConversationArchive, capturePreviews = false): Promise<Asset[]> {
  const saved = new Map<string, Asset & { mime: string }>();
  let remaining = 100 * 1024 * 1024;
  const unique = new Map<string, typeof archive.attachments[number]>();
  for (const item of archive.attachments) {
    if (item.originalUrl && !unique.has(item.originalUrl)) unique.set(item.originalUrl, item);
  }
  const queue = Array.from(unique.entries());
  const failures = new Map<string, unknown>();
  // Commit results in archive order so the size limit always favors the same files.
  for (let index = 0; index < queue.length; index += 4) {
    const batch = queue.slice(index, index + 4);
    const results = await Promise.allSettled(batch.map(async ([, item]) => {
      if (!remaining) throw new RangeError();
      return fetchAttachment(archive.provider, item, remaining);
    }));
    results.forEach((result, position) => {
      const [url, item] = batch[position]!;
      if (result.status === "rejected") {
        failures.set(url, result.reason);
        return;
      }
      const { data, mime } = result.value;
      if (data.byteLength > remaining) {
        failures.set(url, new RangeError());
        return;
      }
      const asset = { path: assetPath(item, mime), data, mime };
      remaining -= data.byteLength;
      saved.set(url, asset);
    });
  }
  if (capturePreviews && archive.provider === "gemini") {
    for (const [url, item] of queue) {
      if (!remaining || !failures.has(url) || !item.id.startsWith("image-") || !url.startsWith("https://lh3.googleusercontent.com/")) continue;
      try {
        const reply = await capturePreview(url, archive.conversation.url);
        const file = decodeImage(reply, remaining);
        saved.set(url, { ...file, path: "assets/" + item.id + "-preview.png" });
        remaining -= file.data.length;
        item.warnings.push("PREVIEW_CAPTURED");
      } catch (error) {
        failures.set(url, error);
      }
    }
  }
  for (const item of archive.attachments) {
    const url = item.originalUrl;
    if (!url) continue;
    const asset = saved.get(url);
    if (asset) {
      item.localPath = asset.path;
      item.sizeBytes = asset.data.length;
      item.mimeType = asset.mime;
      item.status = "downloaded";
    } else {
      const { code, reason } = failureReason(failures.get(url));
      item.status = "failed";
      item.warnings.push(code);
      archive.diagnostics.warnings.push(warning(code, (item.filename || item.id) + " — " + reason, item.messageId));
      if (archive.diagnostics.status === "complete") archive.diagnostics.status = "partial";
    }
  }
  return Array.from(saved.values());
}

export function offlineHtml(archive: ConversationArchive, excerpt?: PartialExcerpt): string {
  const paths = new Map(archive.attachments.map(item => [item.originalUrl, item.localPath]));
  const messages = archive.messages.map(message => {
    const template = document.createElement("template");
    template.innerHTML = messageHtml(message, archive.icons);
    for (const node of template.content.querySelectorAll("img[src], a[href]")) {
      const attr = node.tagName === "IMG" ? "src" : "href";
      // A site icon is in the page already (inlineFavicons); one that is not would load remotely.
      if (node.classList.contains("bf-favicon")) {
        if (!/^data:image\//.test(node.getAttribute("src") ?? "")) node.remove();
        continue;
      }
      // A picture inlined in the page (a figure) is in the archive already.
      if (attr === "src" && /^data:image\//.test(node.getAttribute("src") ?? "")) continue;
      const url = safeUrl(node.getAttribute(attr))?.href;
      const path = paths.get(url);
      if (path) node.setAttribute(attr, path);
      // A thumbnail beside a text in a layout: its caption would take the text's room.
      else if (attr === "src" && node.classList.contains("bf-thumb")) node.remove();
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
    // A data URL is already inlined where the file appears: linking it again would double the page.
    if (item.localPath?.startsWith("data:")) return "<li>" + name + "</li>";
    if (item.localPath) return '<li><a href="' + item.localPath + '">' + name + '</a></li>';
    if (item.originalUrl) return '<li><a href="' + escapeHtml(item.originalUrl) + '">' + name + '</a> · En ligne uniquement</li>';
    return "<li>" + name + " · Adresse indisponible</li>";
  });
  const html = exportHtml({ ...archive, messages }, excerpt);
  return list.length ? html.replace("<dialog ", () =>
    "<details><summary>Fichiers et images (" + list.length + ")</summary><ul>" + list.join("") + "</ul></details><dialog ") : html;
}
