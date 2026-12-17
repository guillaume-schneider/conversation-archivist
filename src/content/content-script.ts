import { getAdapter } from "../adapters/adapter-registry";
import { archiveBaseName } from "../export/filename";
import { exportHtml } from "../export/html-exporter";
import { exportJson } from "../export/json-exporter";
import { exportMarkdown } from "../export/markdown-exporter";
import { exportZip } from "../export/zip-exporter";
import {
  SCHEMA_VERSION,
  type AnalyzeResult,
  type ArchivedMessage,
  type ExportJob,
  type ConversationArchive,
  type ExportedFile,
  type ExportOptions,
  type ExportResult
} from "../shared/schema";
import { warning } from "../shared/utils";

let job: ExportJob | undefined;
let jobUrl = "";
let controller: AbortController | undefined;

type RequestMessage =
  | { type: "ARCHIVIST_ANALYZE" }
  | { type: "ARCHIVIST_EXPORT" | "ARCHIVIST_START"; options: ExportOptions }
  | { type: "ARCHIVIST_STATUS" }
  | { type: "ARCHIVIST_STOP"; id: string };

const isolatedWindow = window as Window & { archivistListenerInstalled?: boolean };
if (!isolatedWindow.archivistListenerInstalled && getAdapter()) {
  chrome.runtime.onMessage.addListener((message: RequestMessage, _sender, sendResponse) => {
    void handleMessage(message).then(sendResponse).catch((error: unknown) => {
      sendResponse({ error: error instanceof Error ? error.message : String(error) });
    });
    return true;
  });
  isolatedWindow.archivistListenerInstalled = true;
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
    if (controller) throw new Error("Un export est déjà en cours dans cet onglet.");
    jobUrl = location.href;
    job = { id: crypto.randomUUID(), count: 0, phase: message.options.mode === "fast" ? "saving" : "collecting" };
    controller = new AbortController();
    const task = runJob(message.options, job, controller.signal);
    if (message.type === "ARCHIVIST_EXPORT") return task;
    void task.catch(() => {}); // Failure is reported by the next status request.
    return job;
  }
  throw new Error("Message inconnu.");
}

async function runJob(options: ExportOptions, current: ExportJob, signal: AbortSignal) {
  try {
    current.result = await exportConversation(options, current, signal);
    current.phase = "done";
    return current.result;
  } catch (error) {
    current.phase = "failed";
    current.failure = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    controller = undefined;
  }
}

async function analyze(): Promise<AnalyzeResult> {
  const adapter = getAdapter();
  if (!adapter) {
    return { messageCount: 0, warnings: [warning("UNSUPPORTED_PAGE", "Ouvrez une conversation sur ChatGPT, Claude ou Gemini.")] };
  }
  const metadata = await adapter.extractConversationMetadata();
  const messages = await adapter.extractMessages();
  return {
    ...(job && location.href === jobUrl ? { job } : {}),
    provider: adapter.provider,
    title: metadata.title,
    messageCount: messages.length,
    warnings: messages.length ? [] : [warning("NO_MESSAGES_FOUND", "Aucun message visible n'a ete detecte.")]
  };
}

async function exportConversation(options: ExportOptions, current: ExportJob, signal: AbortSignal): Promise<ExportResult> {
  const adapter = getAdapter();
  if (!adapter) throw new Error("Page non prise en charge.");
  const checkLocation = () => {
    if (location.href !== jobUrl) throw new Error("La conversation a changé pendant l’export.");
  };
  const preparation = await adapter.preparePage(options.mode, { signal, progress(count) {
    checkLocation();
    current.count = count;
  } });
  checkLocation();
  current.phase = "saving";
  const conversation = await adapter.extractConversationMetadata();
  const messages = preparation.messages ?? await adapter.extractMessages();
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
    artifacts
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
  coverageWarnings.add(options.mode === "fast" ? "LOADED_MESSAGES_ONLY" : "FULL_HISTORY_UNCONFIRMED");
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
  const archive: ConversationArchive = { ...archiveWithoutDiagnostics, diagnostics };
  const base = archiveBaseName(new Date(conversation.exportedAt), adapter.provider, conversation.title);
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
    files.push({ name: `${base}.zip`, mimeType: "application/zip", data: await exportZip(archive, base, options.includeFilesOffline) });
  }
  checkLocation();
  files.forEach(saveFile);
  return { coverage, messageCount: messages.length, fileNames: files.map((file) => file.name), warnings: diagnostics.warnings };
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
