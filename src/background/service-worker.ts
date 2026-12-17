import { putFile, readArchive, saveArchive } from "../library/store";
import type { StoredArchive } from "../shared/schema";

const siteProviders: Record<string, string> = {
  "https://chatgpt.com": "chatgpt",
  "https://claude.ai": "claude",
  "https://gemini.google.com": "gemini"
};

type LibraryRequest =
  | { type: "ARCHIVIST_LIBRARY_READ"; key: string }
  | { type: "ARCHIVIST_LIBRARY_FILE"; key: string; id: string; mime: string; base64: string }
  | { type: "ARCHIVIST_LIBRARY_SAVE"; archive: StoredArchive; dropped: string[] };

// Content scripts reach the library through here; each site may only touch its own archives.
chrome.runtime.onMessage.addListener((request: LibraryRequest, sender, respond) => {
  if (!request?.type?.startsWith("ARCHIVIST_LIBRARY_") || sender.id !== chrome.runtime.id) return;
  const provider = siteProviders[sender.origin ?? ""];
  const key = request.type === "ARCHIVIST_LIBRARY_SAVE" ? request.archive?.key : request.key;
  if (!provider || typeof key !== "string" || !key.startsWith(provider + ":")) {
    respond({ error: "Archive refusée pour ce site." });
    return;
  }
  void handleLibrary(request).then(respond, (error: unknown) => respond({
    error: error instanceof Error ? error.message : "Archives indisponibles"
  }));
  return true;
});

async function handleLibrary(request: LibraryRequest) {
  if (request.type === "ARCHIVIST_LIBRARY_READ") return { archive: await readArchive(request.key) ?? null };
  if (request.type === "ARCHIVIST_LIBRARY_FILE") {
    const binary = atob(request.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    await putFile({ key: request.key, id: request.id, mime: request.mime, bytes: bytes.buffer });
    return { ok: true };
  }
  return { summary: await saveArchive(request.archive, request.dropped) };
}

chrome.runtime.onMessage.addListener((request, sender, respond) => {
  if (request?.type === "ARCHIVIST_PREVIEW" && sender.origin === "https://gemini.google.com" && sender.tab) {
    void cropPreview(sender.tab, request).then(respond, error => respond({ failure: String(error) }));
    return true;
  }
  if (request?.type !== "ARCHIVIST_GEMINI_IMAGE" || sender.origin !== "https://gemini.google.com") return;
  if (typeof request.url !== "string" || !request.url.startsWith("https://lh3.googleusercontent.com/")) return;
  void readImage(request.url).then(respond, error => respond({
    failure: error instanceof Error ? error.message : "Image inaccessible"
  }));
  return true;
});

async function readImage(url: string) {
  // Google redirects /gg/ images through lh3.google.com and back; each hop needs host access.
  const response = await fetch(url, {
    credentials: "include",
    signal: AbortSignal.timeout(15000)
  }).catch((error: unknown) => {
    if (error instanceof Error && error.name === "TimeoutError") throw new Error("Délai dépassé");
    throw new Error("Réseau refusé (redirection Google vers un domaine non autorisé ?)");
  });
  const mime = response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
  if (!response.ok || !response.body || !/^(image\/(png|jpeg|webp|gif|avif)|application\/octet-stream)$/i.test(mime)) {
    await response.body?.cancel();
    if (!response.ok) throw new Error("Google HTTP " + response.status);
    throw new Error(mime === "text/html" ? "Google demande une connexion (" + new URL(response.url).host + ")" : "Format inattendu : " + mime);
  }
  // Leave room for base64 expansion in the extension message.
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 32 * 1024 * 1024) {
      await reader.cancel();
      throw new Error("Image trop volumineuse");
    }
    chunks.push(value);
  }
  if (!size) throw new Error("Image vide");
  const bytes = new Uint8Array(size);
  let cursor = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, cursor);
    cursor += chunk.length;
  }
  return encodeImage(bytes, mime);
}

function encodeImage(bytes: Uint8Array, mime: string) {
  const parts: string[] = [];
  // Multiples of three keep padding confined to the last base64 block.
  for (let offset = 0; offset < bytes.length; offset += 24576) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + 24576))));
  }
  return { base64: parts.join(""), mime };
}

interface PreviewRect {
  width: number;
  height: number;
  x: number;
  y: number;
  w: number;
  h: number;
  color: number[];
}

async function cropPreview(tab: chrome.tabs.Tab, rect: PreviewRect) {
  const checkActive = async () => {
    const [active] = await chrome.tabs.query({ windowId: tab.windowId, active: true });
    if (!active || active.id !== tab.id || active.url !== tab.url) throw new Error("Onglet Gemini inactif");
  };
  await checkActive();
  const screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
  await checkActive();
  const binary = atob(screenshot.slice(screenshot.indexOf(",") + 1));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  try {
    const sx = bitmap.width / rect.width;
    const sy = bitmap.height / rect.height;
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(rect.w * sx)), Math.max(1, Math.round(rect.h * sy)));
    const ctx = canvas.getContext("2d")!;
    for (const [x, y] of [[10, 10], [rect.width - 10, rect.height - 10]] as const) {
      ctx.drawImage(bitmap, Math.floor(x * sx), Math.floor(y * sy), 1, 1, 0, 0, 1, 1);
      const pixel = ctx.getImageData(0, 0, 1, 1).data;
      if (rect.color.some((c, i) => Math.abs(c - pixel[i]!) > 6)) throw new Error("Aperçu masqué ou déplacé");
    }
    ctx.drawImage(bitmap, rect.x * sx, rect.y * sy, rect.w * sx, rect.h * sy, 0, 0, canvas.width, canvas.height);
    const png = await canvas.convertToBlob();
    return encodeImage(new Uint8Array(await png.arrayBuffer()), "image/png");
  } finally {
    bitmap.close();
  }
}
