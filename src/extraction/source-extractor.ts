import type { ArchivedMessage, ArchivedSource } from "../shared/schema";
import { domainOf, safeUrl, stableId, textOf } from "../shared/utils";
import type { AdapterSelectors } from "../adapters/types";

const ORDINARY_LINK_TEXT = /^(https?:\/\/|www\.|mailto:|copy|download|open)$/i;

export async function extractSourcesFromMessages(
  messages: ArchivedMessage[],
  selectors: AdapterSelectors
): Promise<ArchivedSource[]> {
  const sources: ArchivedSource[] = [];
  for (const message of messages) {
    const wrapper = findMessageWrapper(message);
    if (!wrapper) continue;
    const candidates = collectSourceCandidates(wrapper, selectors);
    candidates.forEach((element, index) => {
      const href = element instanceof HTMLAnchorElement ? element.href : element.getAttribute("data-url");
      const url = safeUrl(href)?.href;
      const title = textOf(element).replace(/^\[\d+\]\s*/, "") || element.getAttribute("aria-label") || undefined;
      if (!url && !title) return;
      if (isOrdinaryLink(element, title, selectors)) return;
      const domain = domainOf(url);
      const source: ArchivedSource = {
        id: stableId("source", sources.length),
        messageId: message.id,
        citationIndex: index + 1,
        ...(title ? { title } : {}),
        ...(url ? { url, resolvedUrl: url } : {}),
        ...(domain ? { domain } : {}),
        rawHtml: element.outerHTML,
        extractionMethod: url ? "anchor" : "visible-text",
        warnings: url ? [] : ["SOURCE_URL_UNRESOLVED"]
      };
      sources.push(source);
      message.sourceRefs.push(source.id);
    });
  }
  return sources;
}

function findMessageWrapper(message: ArchivedMessage): Element | undefined {
  const raw = message.rawHtml;
  if (!raw) return undefined;
  const candidates = Array.from(document.querySelectorAll("[data-message-id], article, [data-testid]"));
  return candidates.find((element) => element.innerHTML === raw || element.innerHTML.includes(raw.slice(0, 200)));
}

function collectSourceCandidates(wrapper: Element, selectors: AdapterSelectors): Element[] {
  const fromSelectors = selectors.sourceCandidates.flatMap((selector) => Array.from(wrapper.querySelectorAll(selector)));
  if (fromSelectors.length > 0) return fromSelectors;
  return Array.from(wrapper.querySelectorAll("a[href]")).filter((anchor) => /\[\d+\]|\d+|source|cite/i.test(textOf(anchor)));
}

function isOrdinaryLink(element: Element, title: string | undefined, selectors: AdapterSelectors): boolean {
  const href = element.getAttribute("href") ?? "";
  const classText = element.getAttribute("class") ?? "";
  const semanticCitation =
    selectors.sourceCandidates.some((selector) => {
      try {
        return element.matches(selector);
      } catch {
        return false;
      }
    }) || /cite|source|reference|citation/i.test(classText);
  if (semanticCitation) return false;
  return Boolean(title && ORDINARY_LINK_TEXT.test(title)) || !/\[\d+\]|\d+|source|cite|reference/i.test(title ?? href);
}
