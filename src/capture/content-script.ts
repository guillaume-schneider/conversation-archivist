import { getAdapter } from "./adapter-registry";
import { archiveBaseName } from "../views/export/filename";
import { exportHtml } from "../views/export/html-exporter";
import { exportJson } from "../views/export/json-exporter";
import { exportMarkdown } from "../views/export/markdown-exporter";
import { exportZip } from "../views/export/zip-exporter";
import { assetPath, failureReason, fetchAttachment } from "../views/export/offline-assets";
import { buildDiagnostics } from "./diagnostics";
import { conversationKey } from "../data/conversation-key";
import { fingerprint } from "../data/fingerprint";
import { captureVersion } from "./capture-version";
import { inlineFavicons } from "./favicons";
import { mergeArchive, sweepEnd } from "../data/merge";
import type { PreparationResult } from "./types";
import { dispatchContentPluginMessage } from "../plugins/content-host";
import {
  SCHEMA_VERSION,
  type AnalyzeResult,
  type ArchiveSummary,
  type ArchivedMessage,
  type DiagnosticWarning,
  type ExportCoverage,
  type StoredArchive,
  type ExportJob,
  type ConversationArchive,
  type ExportedFile,
  type ExportOptions,
  type ExportResult
} from "../data/schema";
import { bytesToBase64, sha256Hex, warning } from "../shared/utils";

let job: ExportJob | undefined;
let jobUrl = "";
let controller: AbortController | undefined;
/** Set by watchArchive: checks the archive again once an export has finished scrolling the page. */
let watchJobEnd: () => void = () => {};

type RequestMessage =
  | { type: "ARCHIVIST_ANALYZE" }
  | { type: "ARCHIVIST_EXPORT" | "ARCHIVIST_START"; options: ExportOptions }
  | { type: "ARCHIVIST_STATUS" }
  | { type: "ARCHIVIST_STOP"; id: string }
  | { type: string; [key: string]: unknown };

const isolatedWindow = window as Window & { archivistListenerInstalled?: boolean };
if (!isolatedWindow.archivistListenerInstalled && getAdapter()) {
  chrome.runtime.onMessage.addListener((message: RequestMessage, _sender, sendResponse) => {
    void handleMessage(message).then(sendResponse).catch((error: unknown) => {
      sendResponse({ error: error instanceof Error ? error.message : String(error) });
    });
    return true;
  });
  // The beats of the archives page that follows this one, passed on to capture/page-visible.ts.
  chrome.runtime.onConnect?.addListener(port => {
    if (port.name !== "archivist-beat") return;
    port.onMessage.addListener(() => document.dispatchEvent(new CustomEvent("archivist-beat")));
  });
  isolatedWindow.archivistListenerInstalled = true;
  watchArchive();
}

async function handleMessage(message: RequestMessage) {
  if (message.type === "ARCHIVIST_ANALYZE") return analyze();
  if (message.type === "ARCHIVIST_STATUS" || message.type === "ARCHIVIST_STOP") {
    if (!job || jobUrl !== location.href) return null;
    if (message.type === "ARCHIVIST_STOP" && message.id === job.id && job.phase === "collecting") {
      job.phase = "stopping";
      controller?.abort();
    }
    return job;
  }
  if (message.type === "ARCHIVIST_EXPORT" || message.type === "ARCHIVIST_START") {
    const options = message.options as ExportOptions;
    if (controller) throw new Error("Un export est déjà en cours dans cet onglet.");
    jobUrl = location.href;
    job = {
      id: crypto.randomUUID(), count: 0, phase: options.mode === "fast" ? "saving" : "collecting",
      ...(options.destination ? { destination: options.destination } : {})
    };
    controller = new AbortController();
    const task = runJob(options, job, controller.signal);
    if (message.type === "ARCHIVIST_EXPORT") return task;
    void task.catch(() => {}); // Failure is reported by the next status request.
    return job;
  }
  const adapter = getAdapter();
  if (adapter) {
    const handled = dispatchContentPluginMessage(message, {
      provider: adapter.provider,
      extractMessages: () => adapter.extractMessages(),
      conversationKey: () => conversationKey(adapter.provider, location.href),
      isExportRunning: () => Boolean(controller)
    });
    if (handled !== undefined) return handled;
  }
  throw new Error("Message inconnu.");
}

async function runJob(options: ExportOptions, current: ExportJob, signal: AbortSignal) {
  try {
    current.result = options.destination === "library"
      ? await archiveConversation(options, current, signal)
      : options.destination === "inspect"
      ? await inspectConversation(options, current, signal)
      : await exportConversation(options, current, signal);
    current.phase = "done";
    return current.result;
  } catch (error) {
    current.phase = "failed";
    current.failure = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    controller = undefined;
    watchJobEnd();
  }
}

async function inspectConversation(options: ExportOptions, current: ExportJob, signal: AbortSignal): Promise<ExportResult> {
  const { archive, coverage } = await captureConversation(options, current, signal);
  return {
    coverage,
    messageCount: archive.messages.length,
    fileNames: [],
    warnings: archive.diagnostics.warnings,
    captured: archive
  };
}

async function analyze(): Promise<AnalyzeResult> {
  const adapter = getAdapter();
  if (!adapter) {
    return { messageCount: 0, warnings: [warning("UNSUPPORTED_PAGE", "Ouvrez une conversation sur ChatGPT, Claude ou Gemini.")] };
  }
  const metadata = await adapter.extractConversationMetadata();
  const key = conversationKey(adapter.provider, location.href);
  const messages = await adapter.extractMessages();
  const status = key ? await archiveStatus(key, messages).catch(() => undefined) : undefined;
  return {
    ...(job && location.href === jobUrl ? { job } : {}),
    provider: adapter.provider,
    ...(key ? { conversationKey: key } : {}),
    ...(status?.archived ? { unarchived: status.unarchived } : {}),
    title: metadata.title,
    messageCount: messages.length,
    warnings: messages.length ? [] : [warning("NO_MESSAGES_FOUND", "Aucun message visible n'a ete detecte.")]
  };
}

interface Capture {
  archive: ConversationArchive;
  coverage: ExportCoverage;
  preparation: PreparationResult;
  /** The page was drawn all along the read: see shownNow. */
  shown: boolean;
}

/**
 * Whether the browser draws this page. Read here, in the content script's own world, it is the
 * browser's answer: capture/page-visible.ts tells the site a window behind is visible, not us.
 * A page not drawn mounts no more turns as the read scrolls: it stalls as if at the thread's start.
 */
function shownNow(): boolean {
  return document.visibilityState === "visible";
}

async function captureConversation(
  options: ExportOptions,
  current: ExportJob,
  signal: AbortSignal,
  reached?: (ids: string[]) => boolean
): Promise<Capture> {
  const adapter = getAdapter();
  if (!adapter) throw new Error("Page non prise en charge.");
  let shown = shownNow();
  const preparation = await adapter.preparePage(options.mode, { signal, ...(reached ? { reached } : {}), progress(count) {
    checkLocation();
    current.count = count;
    shown &&= shownNow();
  } });
  checkLocation();
  shown &&= shownNow();
  current.phase = "saving";
  const conversation = await adapter.extractConversationMetadata();
  const version = captureVersion(adapter.provider);
  let messages = preparation.messages ?? await adapter.extractMessages();
  if (adapter.provider === "chatgpt" && options.destination !== "library") {
    const key = conversationKey(adapter.provider, conversation.url);
    if (key) {
      const byId = new Map(messages.map(message => [message.id, message]));
      const verified = await library<{ order: string[] | null }>({ type: "ARCHIVIST_LIBRARY_VERIFY", key, ids: messages.map(message => message.id) });
      if (verified.order && byId.size === messages.length) {
        if (messages.length && !verified.order.length) throw new Error("Tous les messages détectés appartiennent à un autre fil. Rechargez la conversation.");
        messages = verified.order.map((id, index) => {
          const message = byId.get(id)!;
          message.index = index;
          return message;
        });
      }
    }
  }
  // In place: each message object is tied to its page element (registerMessageWrapper).
  for (const message of messages) message.capture = version;
  const icons = await inlineFavicons(messages);
  current.count = messages.length;
  const sources = options.includeSources ? await adapter.extractSources(messages) : [];
  const attachments = options.includeAttachments || options.includeImages ? await adapter.extractAttachments(messages, options) : [];
  const artifacts = options.includeArtifacts ? await adapter.extractArtifacts(messages) : [];
  const archiveWithoutDiagnostics = {
    schemaVersion: SCHEMA_VERSION,
    provider: adapter.provider,
    conversation,
    messages,
    sources,
    attachments,
    artifacts,
    ...(Object.keys(icons).length ? { icons } : {})
  };
  const diagnostics = await adapter.validateExtraction({
    ...archiveWithoutDiagnostics,
    diagnostics: {
      status: "partial",
      provider: adapter.provider,
      messageCount: messages.length,
      sourceCount: sources.length,
      attachmentCount: attachments.length,
      artifactCount: artifacts.length,
      warnings: []
    }
  });
  // Reaching the oldest mounted turn does not prove that the site loaded its entire history.
  const coverageWarnings = new Set(preparation.warnings);
  if (signal.aborted) coverageWarnings.add("STOPPED_BY_USER");
  if (!reached) coverageWarnings.add(options.mode === "fast" ? "LOADED_MESSAGES_ONLY" : "FULL_HISTORY_UNCONFIRMED");
  for (const item of coverageWarnings) {
    const details = item === "LOADED_MESSAGES_ONLY"
      ? "Mode rapide : messages déjà chargés uniquement. Début de l’historique non vérifié."
      : item === "FULL_SCROLL_LIMIT_REACHED"
        ? "Limite de défilement atteinte."
        : item === "STOPPED_BY_USER" ? "Collecte arrêtée à votre demande." : "Mode complet : début de l’historique non vérifié.";
    diagnostics.warnings.push(warning(item, details));
    diagnostics.status = diagnostics.status === "failed" ? "failed" : "partial";
  }
  const coverage = {
    first: excerpt(messages[0]),
    last: excerpt(messages[messages.length - 1]),
    reason: signal.aborted ? "Collecte arrêtée à votre demande." : preparation.reason ?? "Export des messages déjà chargés."
  };
  diagnostics.coverage = coverage;
  return { archive: { ...archiveWithoutDiagnostics, diagnostics }, coverage, preparation, shown };
}

function checkLocation(): void {
  if (location.href !== jobUrl) throw new Error("La conversation a changé pendant l’export.");
}

async function exportConversation(options: ExportOptions, current: ExportJob, signal: AbortSignal): Promise<ExportResult> {
  const { archive, coverage } = await captureConversation(options, current, signal);
  const { conversation, provider, diagnostics } = archive;
  const base = archiveBaseName(new Date(conversation.exportedAt), provider, conversation.title);
  const files: ExportedFile[] = [];
  if (options.formats.includes("json")) {
    files.push({ name: `${base}.json`, mimeType: "application/json", data: exportJson(archive) });
  }
  if (options.formats.includes("markdown")) {
    files.push({ name: `${base}.md`, mimeType: "text/markdown", data: exportMarkdown(archive) });
  }
  if (options.formats.includes("html")) {
    files.push({ name: `${base}.html`, mimeType: "text/html", data: exportHtml(archive) });
  }
  if (options.formats.includes("zip")) {
    files.push({ name: `${base}.zip`, mimeType: "application/zip", data: await exportZip(archive, base, options.includeFilesOffline, undefined, options.capturePreviews) });
  }
  checkLocation();
  files.forEach(saveFile);
  return { coverage, messageCount: archive.messages.length, fileNames: files.map((file) => file.name), warnings: diagnostics.warnings };
}

/**
 * Saves the conversation into the library, or brings its archive up to date. An update
 * sweeps from the newest message toward older ones only until it meets archived messages,
 * then merges (see mergeArchive) and fetches the files of new messages alone.
 */
async function archiveConversation(options: ExportOptions, current: ExportJob, signal: AbortSignal): Promise<ExportResult> {
  const adapter = getAdapter();
  if (!adapter) throw new Error("Page non prise en charge.");
  const key = conversationKey(adapter.provider, location.href);
  if (!key) throw new Error("Cette page n’a pas encore d’adresse de conversation. Envoyez un premier message, puis réessayez.");
  const previous = (await library<{ archive: StoredArchive | null }>({ type: "ARCHIVIST_LIBRARY_READ", key })).archive ?? undefined;
  // Stopping at the archived messages leaves any hole above or between them: only an archive
  // known to hold the thread from its start may stop there. Others are read whole, once.
  const reached = previous?.readFromStart ? sweepEnd(previous) : undefined;
  const mode = previous ? "complete" : options.mode;
  current.phase = mode === "fast" ? "saving" : "collecting";
  const { archive: capture, coverage, preparation, shown } = await captureConversation({ ...options, mode }, current, signal, reached);
  // Without a shared message, a capture may only replace the archive if the adapter confirmed
  // it reached the thread's start. A sweep that stopped because nothing older loaded
  // (FULL_HISTORY_UNCONFIRMED: Gemini in a window behind, a slow network) holds only the newest
  // messages: taken as the whole thread, it superseded the whole archive.
  const spansThread = mode === "complete" && !signal.aborted && preparation.completed;
  const now = new Date().toISOString();
  const merged = mergeArchive(previous, capture, key, now, spansThread);
  if (!merged) {
    throw new Error("Mise à jour annulée, archive intacte : le site n’a chargé aucun des messages déjà archivés. Relancez-la, la conversation affichée.");
  }
  const { archive } = merged;
  // Only if the page was drawn all along: in a window covered by others, the site stops
  // mounting turns, and the sweep stalls where it stands, as if at the thread's start.
  if (preparation.startReached && !signal.aborted && shown) archive.readFromStart = now;
  const failures: DiagnosticWarning[] = [];
  let remaining = 100 * 1024 * 1024;
  let filesSaved = 0;
  let imagesSaved = 0;
  for (const item of merged.fetch) {
    try {
      if (!remaining) throw new RangeError();
      const file = await fetchAttachment(archive.provider, item, remaining);
      remaining -= file.data.byteLength;
      await library({ type: "ARCHIVIST_LIBRARY_FILE", key, id: item.id, mime: file.mime, base64: bytesToBase64(file.data) });
      Object.assign(item, { status: "downloaded", localPath: assetPath(item, file.mime), sizeBytes: file.data.byteLength, mimeType: file.mime });
      const digest = await sha256Hex(file.data);
      if (digest) item.sha256 = digest;
      if (item.id.startsWith("image-")) imagesSaved++;
      else filesSaved++;
    } catch (error) {
      const { code, reason } = failureReason(error);
      item.status = "failed";
      item.warnings = [code];
      failures.push(warning(code, (item.filename || item.id) + " — " + reason, item.messageId));
    }
  }
  archive.diagnostics = buildDiagnostics(archive.provider, archive);
  archive.diagnostics.coverage = {
    first: excerpt(archive.messages[0]),
    last: excerpt(archive.messages[archive.messages.length - 1]),
    reason: coverage.reason
  };
  checkLocation();
  const { summary } = await library<{ summary: ArchiveSummary }>({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: merged.dropped });
  const warnings = [...failures, ...(previous ? [] : capture.diagnostics.warnings.filter(item => !item.messageId))];
  return {
    coverage: archive.diagnostics.coverage,
    messageCount: archive.messages.length,
    fileNames: [],
    warnings,
    library: {
      created: !previous,
      added: merged.added,
      edited: merged.edited,
      superseded: merged.superseded,
      refreshed: merged.refreshed,
      restored: merged.restored,
      imagesSaved,
      filesSaved,
      filesFailed: failures.length,
      summary
    }
  };
}

/** Compares the loaded messages with the archive; the extension's icon shows how many it lacks. */
function archiveStatus(key: string, messages: ArchivedMessage[]) {
  return library<{ archived: boolean; unarchived: number }>({ type: "ARCHIVIST_LIBRARY_STATUS", key, page: messages.map(fingerprint) });
}

/**
 * Watches an archived conversation for messages its archive lacks: after the page has been
 * still for 3 s (a reply being written is checked once finished), at most 10 s after the
 * first change, and when another conversation is opened. Never during an export, which
 * scrolls the page.
 */
function watchArchive(): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let since = 0;
  let checking = false;
  /** The page changed during a check: one more look after it, but never a chain of them. */
  let missed = false;
  let followUp = false;
  let url = location.href;
  const check = async () => {
    timer = undefined;
    since = 0;
    const adapter = getAdapter();
    if (!adapter || controller || checking) return;
    checking = true;
    try {
      const key = conversationKey(adapter.provider, location.href);
      if (key) await archiveStatus(key, await adapter.extractMessages());
      else await chrome.runtime.sendMessage({ type: "ARCHIVIST_BADGE_CLEAR" });
    } catch {
      // The extension was reloaded or the page is changing: the next change checks again.
    } finally {
      if (observer.takeRecords().length) missed = true;
      checking = false;
      // A message may have come while the page was read; reading may also have stirred it.
      if (missed && !followUp) {
        followUp = true;
        schedule(3000);
      }
      missed = false;
    }
  };
  const schedule = (delay: number) => {
    const now = Date.now();
    since ||= now;
    clearTimeout(timer);
    timer = setTimeout(() => void check(), Math.max(0, Math.min(delay, since + 10_000 - now)));
  };
  const observer = new MutationObserver(() => {
    if (checking) {
      missed = true;
      return;
    }
    followUp = false;
    schedule(3000);
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  setInterval(() => {
    if (location.href === url) return;
    url = location.href;
    schedule(1500);
  }, 1000);
  watchJobEnd = () => schedule(500);
  schedule(2000);
}

async function library<T = unknown>(message: unknown): Promise<T> {
  const reply = await chrome.runtime.sendMessage(message);
  if (!reply) throw new Error("Le service des archives ne répond pas.");
  if (reply.error) throw new Error(reply.error);
  return reply as T;
}

function excerpt(message?: ArchivedMessage): string {
  if (!message) return "Aucun message";
  const text = message.text.replace(/\s+/g, " ").trim();
  return text.length > 150 ? text.slice(0, 149) + "…" : text || "Message sans texte";
}

/**
 * Saves a file from the tab itself rather than from the popup: the popup closes as soon as
 * it loses focus (and a "Save as" dialog takes it), which used to drop the downloads, and
 * extension messages are JSON, which turned the ZIP bytes into an object. The anchor stays
 * detached so no page listener sees the click.
 */
function saveFile(file: ExportedFile): void {
  const part = typeof file.data === "string" ? file.data : file.data.slice().buffer;
  const url = URL.createObjectURL(new Blob([part], { type: file.mimeType }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = file.name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
