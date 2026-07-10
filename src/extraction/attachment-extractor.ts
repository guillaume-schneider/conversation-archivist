import type { ArchivedAttachment, ArchivedMessage } from "../shared/schema";
import { safeUrl, stableId, textOf } from "../shared/utils";
import type { AdapterSelectors } from "../adapters/types";

const DOCUMENT_EXT = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|zip|json|md)$/i;

export function extractAttachmentsFromMessages(
  messages: ArchivedMessage[],
  selectors: AdapterSelectors,
  includeImages: boolean
): ArchivedAttachment[] {
  const attachments: ArchivedAttachment[] = [];
  for (const message of messages) {
    const wrapper = findMessageWrapper(message);
    if (!wrapper) continue;
    const candidates = selectors.attachmentCandidates.flatMap((selector) => Array.from(wrapper.querySelectorAll(selector)));
    for (const element of candidates) {
      const url = safeUrl(element.getAttribute("href") ?? element.getAttribute("src"))?.href;
      const text = textOf(element);
      const filename = filenameFromElement(element, url, text);
      const isImage = element.tagName === "IMG";
      if (isImage && !includeImages) continue;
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

function findMessageWrapper(message: ArchivedMessage): Element | undefined {
  const raw = message.rawHtml;
  if (!raw) return undefined;
  return Array.from(document.querySelectorAll("[data-message-id], article, [data-testid]")).find(
    (element) => element.innerHTML === raw || element.innerHTML.includes(raw.slice(0, 200))
  );
}

function filenameFromElement(element: Element, url: string | undefined, text: string): string | undefined {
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
