/**
 * PlatformBridge (docs/plugins-et-architecture.md): isolates the Brinfolio core and library UI
 * from Chrome extension APIs (`chrome.*`) so the exact same UI runs either inside the Chromium
 * extension or as a standalone local web app / PWA served by `host/brinfolio-server.mjs`.
 */

export interface LocalAppConfig {
  /** Per-instance bearer token protecting 127.0.0.1 API endpoints against CSRF. */
  token: string;
  /** Base URL of the local server (defaults to window.location.origin). */
  url?: string;
  /** Central base directory currently served. */
  root?: string;
}

declare global {
  interface Window {
    __BRINFOLIO_APP__?: LocalAppConfig;
  }
}

export const DEFAULT_LOCAL_APP_URL = "http://127.0.0.1:4317";

export function localAppConfig(): LocalAppConfig | undefined {
  if (typeof window === "undefined") return undefined;
  const cfg = window.__BRINFOLIO_APP__;
  return cfg && typeof cfg.token === "string" && cfg.token ? cfg : undefined;
}

export function isLocalApp(): boolean {
  return localAppConfig() !== undefined;
}

export function isExtension(): boolean {
  return typeof chrome !== "undefined" && Boolean(chrome.runtime?.id);
}

/** Opens an external URL in a new tab, whether running as extension or local web app. */
export function openExternalUrl(url: string): void {
  if (typeof chrome !== "undefined" && chrome.tabs?.create) {
    void chrome.tabs.create({ url, active: true });
    return;
  }
  if (typeof window !== "undefined") {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/** Sends a runtime message when running inside the extension; no-op returning undefined in local app mode. */
export async function sendExtensionMessage<T = unknown>(message: Record<string, unknown>): Promise<T | undefined> {
  if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) return undefined;
  try {
    return (await chrome.runtime.sendMessage(message)) as T;
  } catch {
    return undefined;
  }
}

/** Subscribes to library change notifications (extension runtime message or local server SSE). */
export function onLibraryChanged(listener: () => void): () => void {
  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    const handler = (request: { type?: string }) => {
      if (request?.type === "ARCHIVIST_LIBRARY_CHANGED") listener();
    };
    chrome.runtime.onMessage.addListener(handler);
    return () => chrome.runtime.onMessage.removeListener(handler);
  }
  const app = localAppConfig();
  if (app && typeof EventSource !== "undefined") {
    const base = (app.url ?? window.location.origin).replace(/\/$/, "");
    const source = new EventSource(`${base}/api/events?token=${encodeURIComponent(app.token)}`);
    source.addEventListener("changed", () => listener());
    return () => source.close();
  }
  return () => {};
}
