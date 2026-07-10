import { htmlToMarkdown } from "../normalization/markdown-converter";
import { sanitizeHtml } from "../normalization/html-sanitizer";
import type { ArchivedMessage, MessageRole } from "../shared/schema";
import { inferRole, stableId, textOf } from "../shared/utils";
import type { AdapterSelectors } from "../adapters/types";

export function extractMessagesFromDom(providerPrefix: string, selectors: AdapterSelectors): ArchivedMessage[] {
  const candidates = collectMessageElements(selectors);
  const messages = candidates.map((element, index) => messageFromElement(providerPrefix, element, index, selectors));
  const seen = new Set<string>();
  return messages.filter((message) => {
    const key = `${message.role}|${message.text}|${message.rawHtml ?? ""}`.slice(0, 4000);
    if (!message.text && !message.html) return false;
    if (seen.has(key)) {
      message.warnings.push("DUPLICATE_MESSAGE_SKIPPED");
      return false;
    }
    seen.add(key);
    return true;
  });
}

function collectMessageElements(selectors: AdapterSelectors): Element[] {
  for (const selector of selectors.messageContainers) {
    const elements = Array.from(document.querySelectorAll(selector)).filter(isUsefulMessageElement);
    if (elements.length > 0) return elements;
  }
  return Array.from(document.querySelectorAll("main article, main [role='article'], main [data-testid]")).filter(
    isUsefulMessageElement
  );
}

function isUsefulMessageElement(element: Element): boolean {
  const text = textOf(element);
  return text.length > 0 && !/^(copy|edit|retry|share)$/i.test(text);
}

function messageFromElement(
  providerPrefix: string,
  element: Element,
  index: number,
  selectors: AdapterSelectors
): ArchivedMessage {
  const content = findContentElement(element, selectors) ?? element;
  const rawHtml = content.innerHTML;
  const html = sanitizeHtml(rawHtml);
  const role = refineRole(inferRole(element), element, selectors);
  const id = element.getAttribute("data-message-id") ?? element.getAttribute("data-testid") ?? stableId(role, index);
  return {
    id: id.startsWith(providerPrefix) ? id : `${providerPrefix}-${id}`,
    index,
    role,
    text: textOf(content),
    markdown: htmlToMarkdown(html),
    html,
    rawHtml,
    sourceRefs: [],
    attachmentRefs: [],
    artifactRefs: [],
    warnings: role === "unknown" ? ["ROLE_UNCERTAIN"] : []
  };
}

function findContentElement(element: Element, selectors: AdapterSelectors): Element | undefined {
  for (const selector of selectors.contentContainers) {
    const found = element.matches(selector) ? element : element.querySelector(selector);
    if (found && textOf(found)) return found;
  }
  return undefined;
}

function refineRole(role: MessageRole, element: Element, selectors: AdapterSelectors): MessageRole {
  if (role !== "unknown") return role;
  const text = `${element.getAttribute("class") ?? ""} ${element.getAttribute("data-testid") ?? ""}`.toLowerCase();
  if (selectors.assistantHints.some((hint) => text.includes(hint))) return "assistant";
  if (selectors.userHints.some((hint) => text.includes(hint))) return "user";
  return "unknown";
}
