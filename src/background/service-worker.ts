import { BRIDGE_PORT, centralPaused, HOST_NAME, openHost, runsInServiceWorker } from "../sync/central";
import type { SyncReport } from "../sync/folder";
import { archivedSet, unarchived, type Fingerprint } from "../data/fingerprint";
import { getSetting, getSummary, putFile, readArchive, saveArchive } from "../data/store";
import { CHATGPT_REFERENCE, verifiedOrder, type RepairIndex } from "../data/chatgpt-repair";
import { syncPrefs } from "../sync/sync-settings";
import { remoteBase } from "../sync/base";
import { DRIVE_TOKEN_REQUEST, driveToken } from "../sync/gdrive";
import type { StoredArchive } from "../data/schema";

const siteProviders: Record<string, string> = {
  "https://chatgpt.com": "chatgpt",
  "https://claude.ai": "claude",
  "https://gemini.google.com": "gemini"
};

type LibraryRequest =
  | { type: "ARCHIVIST_LIBRARY_VERIFY"; key: string; ids: string[] }
  | { type: "ARCHIVIST_LIBRARY_READ"; key: string }
  | { type: "ARCHIVIST_LIBRARY_FILE"; key: string; id: string; mime: string; base64: string }
  | { type: "ARCHIVIST_LIBRARY_SAVE"; archive: StoredArchive; dropped: string[] }
  | { type: "ARCHIVIST_LIBRARY_STATUS"; key: string; page: Fingerprint[] };

// Content scripts reach the library through here; each site may only touch its own archives.
chrome.runtime.onMessage.addListener((request: LibraryRequest, sender, respond) => {
  if (!request?.type?.startsWith("ARCHIVIST_LIBRARY_") || sender.id !== chrome.runtime.id) return;
  const provider = siteProviders[sender.origin ?? ""];
  const key = request.type === "ARCHIVIST_LIBRARY_SAVE" ? request.archive?.key : request.key;
  if (!provider || typeof key !== "string" || !key.startsWith(provider + ":")) {
    respond({ error: "Archive refusée pour ce site." });
    return;
  }
  void handleLibrary(request, sender.tab?.id).then(respond, (error: unknown) => respond({
    error: error instanceof Error ? error.message : "Archives indisponibles"
  }));
  return true;
});

async function handleLibrary(request: LibraryRequest, tabId: number | undefined) {
  if (request.type === "ARCHIVIST_LIBRARY_VERIFY") {
    const index = await getSetting<RepairIndex>(CHATGPT_REFERENCE);
    const order = index && verifiedOrder(index, request.key, request.ids);
    if (order) return { order };
    const previous = await readArchive(request.key);
    const foreign = new Set(previous?.foreignMessageIds);
    return { order: foreign.size ? request.ids.filter(id => !foreign.has(id)) : null };
  }
  if (request.type === "ARCHIVIST_LIBRARY_STATUS") return archiveStatus(request.key, request.page, tabId);
  if (request.type === "ARCHIVIST_LIBRARY_READ") {
    // An update starts here: bring in what other browsers archived of this conversation first.
    await Promise.race([automaticSync([request.key]).catch(() => undefined), new Promise(done => setTimeout(done, 20000))]);
    return { archive: await readArchive(request.key) ?? null };
  }
  if (request.type === "ARCHIVIST_LIBRARY_FILE") {
    const binary = atob(request.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    await putFile({ key: request.key, id: request.id, mime: request.mime, bytes: bytes.buffer });
    return { ok: true };
  }
  const summary = await saveArchive(request.archive, request.dropped);
  libraryChanged();
  if (tabId !== undefined) showUnarchived(tabId, 0);
  void automaticSync([summary.key]).catch(() => undefined);
  return { summary };
}

/*
 * The central base. The service worker holds the only native ports: pages reach the host
 * through a bridge, and syncs run one after the other in an offscreen document, which has
 * the DOM the exporters need and goes on after the popup is closed.
 */
runsInServiceWorker();
const SYNC_ALARM = "archivist-sync";

function fromExtensionPage(sender: chrome.runtime.MessageSender | undefined): boolean {
  return sender?.id === chrome.runtime.id && (sender.url ?? "").startsWith(chrome.runtime.getURL(""));
}

chrome.runtime.onConnect?.addListener(port => {
  if (port.name !== BRIDGE_PORT) return;
  if (!fromExtensionPage(port.sender)) {
    port.disconnect();
    return;
  }
  const native = chrome.runtime.connectNative(HOST_NAME);
  let open = true;
  native.onMessage.addListener(message => port.postMessage(message));
  native.onDisconnect.addListener(() => {
    if (!open) return;
    open = false;
    // The page sees its port close, not the host's: tell it why first.
    port.postMessage({ closed: chrome.runtime.lastError?.message ?? "Base centrale déconnectée" });
    port.disconnect();
  });
  port.onMessage.addListener(message => native.postMessage(message));
  port.onDisconnect.addListener(() => {
    if (!open) return;
    open = false;
    native.disconnect();
  });
});

chrome.runtime.onMessage.addListener((request: { type?: string; keys?: unknown }, sender, respond) => {
  if (request?.type === DRIVE_TOKEN_REQUEST && fromExtensionPage(sender)) {
    // Silent: a window may only open on a click, in a page.
    // fresh: the token it had was refused.
    void driveToken((request as { fresh?: boolean }).fresh ? "fresh" : "cached").then(token => respond({ token }), (error: unknown) => respond({ error: error instanceof Error ? error.message : String(error) }));
    return true;
  }
  if (request?.type === "ARCHIVIST_SYNC_SCHEDULE" && fromExtensionPage(sender)) {
    void scheduleSync().then(() => respond({ ok: true }), () => respond({ ok: false }));
    return true;
  }
  if (request?.type !== "ARCHIVIST_SYNC" || !fromExtensionPage(sender)) return;
  const keys = Array.isArray(request.keys) ? request.keys.filter((key): key is string => typeof key === "string") : undefined;
  void backgroundSync(keys).then(
    report => respond({ report }),
    (error: unknown) => respond({ error: error instanceof Error ? error.message : String(error) })
  );
  return true;
});

/** Tells the open archives pages to list the library again. */
function libraryChanged(): void {
  void chrome.runtime.sendMessage?.({ type: "ARCHIVIST_LIBRARY_CHANGED" })?.catch(() => undefined);
}

let hostCheck: { at: number; ok: boolean } | undefined;

/** Whether the host is installed: asked again after 5 minutes, or 1 minute while it is missing. */
async function hostAvailable(): Promise<boolean> {
  // Google Drive: the offscreen document reaches it, signing in through this worker.
  if (await remoteBase() === "gdrive") return true;
  if (await centralPaused()) return false;
  if (hostCheck && Date.now() - hostCheck.at < (hostCheck.ok ? 300_000 : 60_000)) return hostCheck.ok;
  const ok = await openHost().then(host => {
    host.close();
    return true;
  }, () => false);
  hostCheck = { at: Date.now(), ok };
  return ok;
}

let queue: Promise<unknown> = Promise.resolve();
let queued = 0;

/** A sync nobody clicked for: only while automatic syncing is on. */
async function automaticSync(keys?: string[]): Promise<SyncReport | undefined> {
  return (await syncPrefs()).auto ? backgroundSync(keys) : undefined;
}

/** A sync with the central base, after those already asked for; undefined without the base. */
function backgroundSync(keys?: string[]): Promise<SyncReport | undefined> {
  queued++;
  const run = queue.catch(() => undefined).then(async () => {
    if (!chrome.offscreen || !(await hostAvailable())) return undefined;
    await openOffscreen();
    const reply = await chrome.runtime.sendMessage({ type: "ARCHIVIST_OFFSCREEN_SYNC", ...(keys ? { keys } : {}) }) as
      { report?: SyncReport; error?: string } | undefined;
    if (reply?.error) throw new Error(reply.error);
    const report = reply?.report;
    if (report && (report.written || report.removed || report.pulled || report.deletedHere)) libraryChanged();
    return report;
  }).finally(() => {
    if (--queued === 0) void chrome.offscreen?.closeDocument().catch(() => undefined);
  });
  queue = run;
  return run;
}

async function openOffscreen(): Promise<void> {
  try {
    await chrome.offscreen.createDocument({
      url: "src/sync/offscreen.html",
      reasons: ["DOM_PARSER" as chrome.offscreen.Reason],
      justification: "Synchroniser les archives avec la base centrale."
    });
  } catch (error) {
    // Already open: a sync that ended as this one started.
    if (!/single offscreen|already/i.test(String(error))) throw error;
  }
}

// Archives changed in other browsers come in without a visit to the archives page.
chrome.runtime.onStartup?.addListener(() => void automaticSync().catch(() => undefined));
chrome.alarms?.onAlarm.addListener(alarm => {
  if (alarm.name === SYNC_ALARM) void automaticSync().catch(() => undefined);
});

/**
 * The periodic sync, at the interval chosen in the settings, none while syncing is off.
 * Kept when it already has that interval: recreating it on each wake of the service worker
 * would push it back each time.
 */
async function scheduleSync(): Promise<void> {
  if (!chrome.alarms) return;
  const [prefs, alarm] = await Promise.all([syncPrefs(), chrome.alarms.get(SYNC_ALARM)]);
  if (!prefs.auto) {
    if (alarm) await chrome.alarms.clear(SYNC_ALARM);
  } else if (alarm?.periodInMinutes !== prefs.every) await chrome.alarms.create(SYNC_ALARM, { periodInMinutes: prefs.every });
}
void scheduleSync().catch(() => undefined);

/** Archived messages as fingerprints, per conversation, while the archive does not change. */
const fingerprints = new Map<string, { updatedAt: string; archived: Set<string> }>();

/** How many messages the page shows that its archive lacks; the tab's badge says so. */
async function archiveStatus(key: string, page: unknown, tabId: number | undefined) {
  const summary = await getSummary(key);
  let count = 0;
  if (summary && Array.isArray(page)) {
    let known = fingerprints.get(key);
    if (known?.updatedAt !== summary.updatedAt) {
      known = { updatedAt: summary.updatedAt, archived: archivedSet(await readArchive(key) ?? { messages: [] }) };
      fingerprints.set(key, known);
    }
    count = unarchived(known.archived, page.filter(isFingerprint));
  }
  if (tabId !== undefined) showUnarchived(tabId, summary ? count : 0);
  return { archived: Boolean(summary), unarchived: count };
}

function isFingerprint(item: unknown): item is Fingerprint {
  const value = item as Fingerprint;
  return typeof value?.id === "string" && typeof value.role === "string" && typeof value.hash === "string";
}

function showUnarchived(tabId: number, count: number): void {
  if (!chrome.action) return;
  void chrome.action.setBadgeText({ tabId, text: count ? (count > 99 ? "99+" : String(count)) : "" }).catch(() => undefined);
  void chrome.action.setBadgeBackgroundColor({ tabId, color: "#21634f" }).catch(() => undefined);
  void chrome.action.setTitle({
    tabId,
    title: count ? "Brinfolio · " + count + (count > 1 ? " nouveaux messages" : " nouveau message") + " à archiver" : "Brinfolio"
  }).catch(() => undefined);
}

chrome.runtime.onMessage.addListener((request, sender, respond) => {
  if (request?.type === "ARCHIVIST_BADGE_CLEAR" && siteProviders[sender.origin ?? ""] && sender.tab?.id !== undefined) {
    showUnarchived(sender.tab.id, 0);
    return;
  }
  if (request?.type === "ARCHIVIST_PREVIEW" && sender.origin === "https://gemini.google.com" && sender.tab) {
    void cropPreview(sender.tab, request).then(respond, error => respond({ failure: String(error) }));
    return true;
  }
  if (request?.type === "ARCHIVIST_FAVICON" && siteProviders[sender.origin ?? ""]) {
    if (typeof request.url !== "string" || !/^https:\/\/www\.google\.com\/s2\/favicons\?/.test(request.url)) return;
    void readFavicon(request.url).then(respond, () => respond({}));
    return true;
  }
  if (request?.type !== "ARCHIVIST_IMAGE" || typeof request.url !== "string") return;
  // The pictures a site shows from its own image host, which its page cannot read (no CORS
  // grant): Google's for Gemini, OpenAI's for ChatGPT (the pictures of its search results).
  const allowed = IMAGE_HOSTS[sender.origin ?? ""];
  if (!allowed || !request.url.startsWith(allowed)) return;
  void readImage(request.url, sender.origin === "https://gemini.google.com").then(respond, error => respond({
    failure: error instanceof Error ? error.message : "Image inaccessible"
  }));
  return true;
});

/** Each site's image host, read for its pages only. */
const IMAGE_HOSTS: Record<string, string> = {
  "https://gemini.google.com": "https://lh3.googleusercontent.com/",
  "https://chatgpt.com": "https://images.openai.com/"
};

async function readImage(url: string, signedIn: boolean) {
  // Google redirects /gg/ images through lh3.google.com and back; each hop needs host access,
  // and the person's Google session. OpenAI's pictures are public: no cookie is sent.
  const response = await fetch(url, {
    credentials: signedIn ? "include" : "omit",
    referrerPolicy: "no-referrer",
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

/** A site icon from Google's favicon service (it redirects to gstatic.com): small, no cookie sent. */
async function readFavicon(url: string) {
  const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(8000) });
  const mime = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!response.ok || !mime.startsWith("image/") || !bytes.length || bytes.length > 64 * 1024) return {};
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
