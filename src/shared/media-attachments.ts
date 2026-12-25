/**
 * Media and document attachments sent with AI conversation messages.
 *
 * Pure data model, validation, encoding, and provider-specific payload builders
 * (OpenAI-compatible, Ollama native, Anthropic Messages API).
 */

export type MediaKind = "image" | "pdf" | "text";

export interface MediaAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: MediaKind;
  /** Standard base64 without a data: URI prefix. */
  base64: string;
  /** Decoded UTF-8 text for text/code documents. */
  textContent?: string;
}

/** Lightweight metadata stored on a consultation turn (bytes live in IndexedDB `files`). */
export interface MediaAttachmentMeta {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: MediaKind;
}

export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024; // 20 MB per file
export const MAX_TOTAL_ATTACHMENT_BYTES = 50 * 1024 * 1024; // 50 MB per message
export const MAX_ATTACHMENTS_PER_MESSAGE = 10;

export const IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif"
]);

const TEXT_MIME_TYPES = new Set([
  "application/json",
  "application/xml",
  "application/javascript",
  "application/typescript",
  "application/x-javascript",
  "application/x-typescript",
  "application/x-yaml",
  "application/yaml",
  "application/toml",
  "application/csv",
  "application/sql",
  "application/x-sh",
  "application/x-python-code",
  "image/svg+xml"
]);

const TEXT_EXTENSIONS = new Set([
  ".txt", ".md", ".markdown", ".csv", ".tsv", ".json", ".jsonl", ".yaml", ".yml",
  ".xml", ".html", ".htm", ".css", ".scss", ".less", ".js", ".mjs", ".cjs",
  ".ts", ".tsx", ".jsx", ".py", ".rs", ".go", ".java", ".kt", ".swift", ".c",
  ".cpp", ".cc", ".h", ".hpp", ".cs", ".rb", ".php", ".sh", ".bash", ".zsh",
  ".ps1", ".bat", ".cmd", ".sql", ".toml", ".ini", ".cfg", ".conf", ".env",
  ".log", ".svg", ".tex", ".rst", ".org", ".dockerfile", ".makefile"
]);

const MIME_BY_EXTENSION: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".csv": "text/csv",
  ".tsv": "text/tab-separated-values",
  ".json": "application/json",
  ".xml": "application/xml",
  ".html": "text/html",
  ".htm": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".ts": "text/typescript",
  ".svg": "image/svg+xml"
};

export const MEDIA_ACCEPT_ATTRIBUTE = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
  "text/*",
  ".md", ".json", ".jsonl", ".yaml", ".yml", ".toml", ".csv", ".tsv",
  ".js", ".mjs", ".ts", ".tsx", ".jsx", ".py", ".rs", ".go", ".java",
  ".c", ".cpp", ".h", ".cs", ".rb", ".php", ".sh", ".ps1", ".sql", ".xml", ".svg", ".log"
].join(",");

/** Extension (lowercase, with leading dot) of a filename, or empty string. */
export function fileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return "";
  return name.slice(dot).toLowerCase();
}

/** Normalized MIME type inferred from declared type or filename extension. */
export function inferMimeType(name: string, declaredType = ""): string {
  const clean = declaredType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (clean && clean !== "application/octet-stream") return clean;
  const ext = fileExtension(name);
  return MIME_BY_EXTENSION[ext] ?? (TEXT_EXTENSIONS.has(ext) ? "text/plain" : clean || "application/octet-stream");
}

/** Classifies a file as image, pdf, or text; returns undefined when unsupported. */
export function classifyMedia(name: string, declaredType = ""): { kind: MediaKind; mimeType: string } | undefined {
  const mimeType = inferMimeType(name, declaredType);
  if (IMAGE_MIME_TYPES.has(mimeType)) return { kind: "image", mimeType };
  if (mimeType === "application/pdf" || fileExtension(name) === ".pdf") {
    return { kind: "pdf", mimeType: "application/pdf" };
  }
  if (mimeType.startsWith("text/") || TEXT_MIME_TYPES.has(mimeType) || TEXT_EXTENSIONS.has(fileExtension(name))) {
    return { kind: "text", mimeType: mimeType === "application/octet-stream" ? "text/plain" : mimeType };
  }
  return undefined;
}

/** Safe file extension for archive asset storage. */
export function assetExtensionForMedia(name: string, mimeType: string): string {
  const ext = fileExtension(name);
  if (ext && /^\.[a-z0-9]{1,12}$/.test(ext)) return ext;
  const map: Record<string, string> = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "application/pdf": ".pdf",
    "text/plain": ".txt",
    "text/markdown": ".md",
    "application/json": ".json"
  };
  return map[mimeType] ?? ".bin";
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function mediaDataUrl(attachment: Pick<MediaAttachment, "mimeType" | "base64">): string {
  return "data:" + attachment.mimeType + ";base64," + attachment.base64;
}

export function mediaMeta(attachment: MediaAttachment): MediaAttachmentMeta {
  return {
    id: attachment.id,
    name: attachment.name,
    mimeType: attachment.mimeType,
    sizeBytes: attachment.sizeBytes,
    kind: attachment.kind
  };
}

/** Human-readable French file size (o, Ko, Mo). */
export function formatMediaSize(bytes: number): string {
  if (bytes < 1024) return bytes + " o";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0).replace(".", ",") + " Ko";
  return (bytes / (1024 * 1024)).toFixed(1).replace(".", ",") + " Mo";
}

/** Reads and validates a browser File into a MediaAttachment. */
export async function readMediaFile(
  file: File,
  existing: readonly MediaAttachment[] = []
): Promise<{ attachment?: MediaAttachment; error?: string }> {
  const name = file.name || defaultNameForMime(file.type);
  const classified = classifyMedia(name, file.type);
  if (!classified) {
    return { error: "Type de fichier non pris en charge : « " + name + " » (images PNG/JPEG/WebP/GIF, PDF ou texte/code)." };
  }
  if (existing.length >= MAX_ATTACHMENTS_PER_MESSAGE) {
    return { error: "Limite de " + MAX_ATTACHMENTS_PER_MESSAGE + " fichiers par message atteinte." };
  }
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return { error: "« " + name + " » dépasse la limite de " + formatMediaSize(MAX_ATTACHMENT_BYTES) + "." };
  }
  const existingBytes = existing.reduce((sum, item) => sum + item.sizeBytes, 0);
  if (existingBytes + file.size > MAX_TOTAL_ATTACHMENT_BYTES) {
    return { error: "La taille totale des pièces jointes dépasse " + formatMediaSize(MAX_TOTAL_ATTACHMENT_BYTES) + "." };
  }
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const base64 = bytesToBase64(bytes);
  let textContent: string | undefined;
  if (classified.kind === "text") {
    textContent = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  }
  return {
    attachment: {
      id: crypto.randomUUID(),
      name,
      mimeType: classified.mimeType,
      sizeBytes: bytes.byteLength,
      kind: classified.kind,
      base64,
      ...(textContent !== undefined ? { textContent } : {})
    }
  };
}

function defaultNameForMime(mime: string): string {
  const clean = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (clean === "image/png") return "image.png";
  if (clean === "image/jpeg") return "image.jpg";
  if (clean === "image/webp") return "image.webp";
  if (clean === "image/gif") return "image.gif";
  if (clean === "application/pdf") return "document.pdf";
  return "fichier.txt";
}

/** Reconstructs a MediaAttachment from stored bytes (e.g. IndexedDB StoredFile). */
export function mediaFromStoredBytes(
  id: string,
  name: string,
  mimeType: string,
  bytes: ArrayBuffer
): MediaAttachment | undefined {
  const classified = classifyMedia(name, mimeType);
  if (!classified) return undefined;
  const view = new Uint8Array(bytes);
  const base64 = bytesToBase64(view);
  const textContent = classified.kind === "text"
    ? new TextDecoder("utf-8", { fatal: false }).decode(view)
    : undefined;
  return {
    id,
    name,
    mimeType: classified.mimeType,
    sizeBytes: view.byteLength,
    kind: classified.kind,
    base64,
    ...(textContent !== undefined ? { textContent } : {})
  };
}

/** Formats a text/code attachment as a readable block for text-only or OpenAI-compatible payloads. */
function formatTextAttachment(att: MediaAttachment): string {
  const body = att.textContent ?? new TextDecoder("utf-8", { fatal: false }).decode(base64ToBytes(att.base64));
  const ext = fileExtension(att.name).replace(/^\./, "");
  return "Fichier joint : " + att.name + "\n```" + ext + "\n" + body + "\n```";
}

/** Fallback prompt when the user sends media without any typed text. */
export const DEFAULT_MEDIA_PROMPT = "Veuillez analyser les fichiers joints.";

export type OpenAiContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } }
  | { type: "file"; file: { filename: string; file_data: string } };

/**
 * Builds the `content` field for an OpenAI-compatible `/chat/completions` message.
 * Returns a plain string when there are no binary (image/pdf) attachments for maximum compatibility.
 */
export function toOpenAiContent(text: string, attachments?: readonly MediaAttachment[]): string | OpenAiContentPart[] {
  if (!attachments?.length) return text;
  const textDocs = attachments.filter(att => att.kind === "text");
  const binary = attachments.filter(att => att.kind !== "text");
  const combinedText = [
    ...textDocs.map(formatTextAttachment),
    text.trim()
  ].filter(Boolean).join("\n\n");

  if (!binary.length) return combinedText || DEFAULT_MEDIA_PROMPT;

  const parts: OpenAiContentPart[] = [];
  parts.push({ type: "text", text: combinedText || DEFAULT_MEDIA_PROMPT });
  for (const att of binary) {
    if (att.kind === "image") {
      parts.push({ type: "image_url", image_url: { url: mediaDataUrl(att) } });
    } else if (att.kind === "pdf") {
      parts.push({ type: "file", file: { filename: att.name, file_data: mediaDataUrl(att) } });
    }
  }
  return parts;
}

/**
 * Builds a native Ollama `/api/chat` message: images go into `images: string[]` (raw base64),
 * text documents are inlined into `content`.
 */
export function toOllamaMessage(
  role: "user" | "assistant" | "system",
  text: string,
  attachments?: readonly MediaAttachment[]
): { role: "user" | "assistant" | "system"; content: string; images?: string[] } {
  if (!attachments?.length) return { role, content: text };
  const textDocs = attachments.filter(att => att.kind === "text");
  const images = attachments.filter(att => att.kind === "image").map(att => att.base64);
  const pdfs = attachments.filter(att => att.kind === "pdf");
  const notes = pdfs.map(att => "[Document PDF joint : " + att.name + " (" + formatMediaSize(att.sizeBytes) + ") — non lisible nativement par Ollama]");
  const content = [
    ...textDocs.map(formatTextAttachment),
    ...notes,
    text.trim()
  ].filter(Boolean).join("\n\n") || DEFAULT_MEDIA_PROMPT;
  return { role, content, ...(images.length ? { images } : {}) };
}

export type AnthropicContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; source: { type: "base64"; media_type: string; data: string } }
  | { type: "document"; source: { type: "base64"; media_type: "application/pdf"; data: string }; title?: string }
  | { type: "document"; source: { type: "text"; media_type: "text/plain"; data: string }; title?: string };

/**
 * Builds the `content` field for an Anthropic `/messages` message.
 * Uses native `image` and `document` blocks (PDF base64 and plain-text documents).
 */
export function toAnthropicContent(text: string, attachments?: readonly MediaAttachment[]): string | AnthropicContentBlock[] {
  if (!attachments?.length) return text;
  const blocks: AnthropicContentBlock[] = [];
  for (const att of attachments) {
    if (att.kind === "image") {
      blocks.push({ type: "image", source: { type: "base64", media_type: att.mimeType, data: att.base64 } });
    } else if (att.kind === "pdf") {
      blocks.push({
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: att.base64 },
        title: att.name
      });
    } else {
      const data = att.textContent ?? new TextDecoder("utf-8", { fatal: false }).decode(base64ToBytes(att.base64));
      blocks.push({
        type: "document",
        source: { type: "text", media_type: "text/plain", data },
        title: att.name
      });
    }
  }
  blocks.push({ type: "text", text: text.trim() || DEFAULT_MEDIA_PROMPT });
  return blocks;
}

/** Summary label for a list of attachments (e.g. "2 pièces jointes" or "photo.png"). */
export function attachmentsSummary(attachments: readonly Pick<MediaAttachment, "name">[]): string {
  if (!attachments.length) return "";
  if (attachments.length === 1) return attachments[0]!.name;
  return attachments.length + " pièces jointes";
}
