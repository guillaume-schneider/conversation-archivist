import type { DiagnosticWarning, MessageRole } from "./schema";

export function textOf(element: Element | null | undefined): string {
  return (element?.textContent ?? "").replace(/\u00a0/g, " ").trim();
}

export function stableId(prefix: string, index: number): string {
  return `${prefix}-${String(index + 1).padStart(4, "0")}`;
}

export function dedupeByText<T extends { text?: string; html?: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.text ?? ""}|${item.html ?? ""}`.slice(0, 5000);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function inferRole(element: Element, providerHints: string[] = []): MessageRole {
  const joined = [
    element.getAttribute("data-message-author-role"),
    element.getAttribute("data-testid"),
    element.getAttribute("aria-label"),
    element.getAttribute("class"),
    ...providerHints
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (/\b(user|human|you)\b/.test(joined)) return "user";
  if (/\b(assistant|chatgpt|claude|model)\b/.test(joined)) return "assistant";
  if (/\b(system)\b/.test(joined)) return "system";
  if (/\b(tool|function)\b/.test(joined)) return "tool";
  return "unknown";
}

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Site icons drawn beside citations: decoration, not conversation content. */
export function isFaviconUrl(value: string | null | undefined): boolean {
  return Boolean(value && /favicon/i.test(value));
}

export function warning(code: string, details: string, messageId?: string): DiagnosticWarning {
  return messageId ? { code, details, messageId } : { code, details };
}

export function safeUrl(value: string | null | undefined): URL | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value, globalThis.location?.href);
    if (["http:", "https:", "blob:", "data:"].includes(url.protocol)) return url;
  } catch {
    return undefined;
  }
  return undefined;
}

export function domainOf(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return undefined;
  }
}

export function escapeMarkdown(value: string): string {
  return value.replace(/[\\`*_{}\[\]()#+\-.!|]/g, "\\$&");
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
