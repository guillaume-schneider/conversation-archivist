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

export function bytesToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  // Multiples of three keep padding confined to the last base64 block.
  for (let offset = 0; offset < bytes.length; offset += 24576) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + 24576))));
  }
  return parts.join("");
}

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Resolves once `target` has stopped mutating for `quiet` ms, or after `max` ms at the latest. */
export function settle(target: Node, max: number, quiet = 40): Promise<void> {
  return new Promise((resolve) => {
    const limit = setTimeout(done, max);
    let timer = setTimeout(done, quiet);
    const observer = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(done, quiet);
    });
    observer.observe(target, { childList: true, subtree: true, characterData: true, attributes: true });
    function done() {
      observer.disconnect();
      clearTimeout(timer);
      clearTimeout(limit);
      resolve();
    }
  });
}

/**
 * Resolves true as soon as `check` passes, tested on every mutation or scroll of `target`
 * and every 250 ms; false after `max` ms or on abort. A throwing check rejects.
 */
export function waitUntil(target: Element, check: () => boolean, max: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const finish = (value: boolean | Error) => {
      observer.disconnect();
      target.removeEventListener("scroll", test);
      signal?.removeEventListener("abort", test);
      clearInterval(tick);
      clearTimeout(limit);
      if (value instanceof Error) reject(value);
      else resolve(value);
    };
    function test() {
      try {
        if (check()) finish(true);
        else if (signal?.aborted) finish(false);
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
      }
    }
    const observer = new MutationObserver(test);
    observer.observe(target, { childList: true, subtree: true });
    target.addEventListener("scroll", test, { passive: true });
    signal?.addEventListener("abort", test);
    const tick = setInterval(test, 250);
    const limit = setTimeout(() => finish(false), max);
    test();
  });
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
