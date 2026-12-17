import type { ArchivedMessage, ArchivedSource } from "../shared/schema";
import { domainOf, safeUrl, stableId, textOf } from "../shared/utils";
import type { AdapterSelectors } from "../adapters/types";
import { findMessageWrapper } from "./message-wrapper";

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
      // A citation pill can sit inside its link or wrap it.
      const anchor = element instanceof HTMLAnchorElement ? element : element.closest("a[href]") ?? element.querySelector("a[href]");
      // tel:, mailto: and similar buttons are actions, not cited pages.
      if (anchor instanceof HTMLAnchorElement && anchor.getAttribute("href") && !/^https?:$/.test(anchor.protocol)) return;
      const href = anchor instanceof HTMLAnchorElement ? anchor.href : element.getAttribute("data-url");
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
