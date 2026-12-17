import type { ArchivedAttachment, ArchivedMessage, AttachmentOptions } from "../shared/schema";
import { isFaviconUrl, safeUrl, stableId, textOf } from "../shared/utils";
import type { AdapterSelectors } from "../adapters/types";
import { findMessageWrapper } from "./message-wrapper";

const DOCUMENT_EXT = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|zip|json|md)$/i;

export function extractAttachmentsFromMessages(
  messages: ArchivedMessage[],
  selectors: AdapterSelectors,
  options: AttachmentOptions
): ArchivedAttachment[] {
  const attachments: ArchivedAttachment[] = [];
  for (const message of messages) {
    const wrapper = findMessageWrapper(message);
    if (!wrapper) continue;
    const candidates = wrapper.querySelectorAll(selectors.attachmentCandidates.join(", "));
    for (const element of candidates) {
      const url = safeUrl(element.getAttribute("href") ?? element.getAttribute("src"))?.href;
      const text = textOf(element);
      const filename = filenameFromElement(element, url, text);
      const isImage = element.tagName === "IMG";
      if (isImage && (!options.includeImages || isFaviconUrl(url))) continue;
      if (!isImage && !options.includeAttachments) continue;
      if (!isImage && !filename && !DOCUMENT_EXT.test(url ?? text)) continue;
      const attachment: ArchivedAttachment = {
        id: stableId(isImage ? "image" : "attachment", attachments.length),
        messageId: message.id,
        ...(filename ? { filename } : {}),
        ...(url ? { originalUrl: url } : {}),
        status: url ? "detected" : "metadata-only",
        warnings: url ? [] : ["ATTACHMENT_URL_UNAVAILABLE"]
      };
      attachments.push(attachment);
      message.attachmentRefs.push(attachment.id);
    }
  }
  return attachments;
}

function filenameFromElement(element: Element, url: string | undefined, text: string): string | undefined {
  if (element.tagName === "IMG") {
    const owner = element.closest("button, a, figure, [data-filename]");
    const candidates = [element, ...(owner && owner.querySelectorAll("img").length === 1 ? [owner] : [])];
    for (const candidate of candidates) {
      for (const attr of ["data-filename", "download", "title", "alt", "aria-label"]) {
        const label = candidate.getAttribute(attr)?.trim();
        if (label && /\.(?:png|jpe?g|gif|webp|avif|heic)$/i.test(label)) return label;
      }
    }
  }
  const explicit = element.getAttribute("download") ?? element.getAttribute("alt") ?? element.getAttribute("title");
  if (explicit?.trim()) return explicit.trim();
  if (DOCUMENT_EXT.test(text)) return text.trim();
  if (!url) return undefined;
  try {
    const tail = new URL(url).pathname.split("/").filter(Boolean).pop();
    return tail ? decodeURIComponent(tail) : undefined;
  } catch {
    return undefined;
  }
}
