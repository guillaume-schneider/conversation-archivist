import { getAdapter } from "../adapters/adapter-registry";
import { archiveBaseName } from "../export/filename";
import { exportHtml } from "../export/html-exporter";
import { exportJson } from "../export/json-exporter";
import { exportMarkdown } from "../export/markdown-exporter";
import { exportZip } from "../export/zip-exporter";
import {
  SCHEMA_VERSION,
  type AnalyzeResult,
  type ConversationArchive,
  type ExportedFile,
  type ExportOptions,
  type ExportResult
} from "../shared/schema";
import { warning } from "../shared/utils";

let exportRunning = false;

type RequestMessage =
  | { type: "ARCHIVIST_ANALYZE" }
  | { type: "ARCHIVIST_EXPORT"; options: ExportOptions };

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

async function handleMessage(message: RequestMessage): Promise<AnalyzeResult | ExportResult> {
  if (message.type === "ARCHIVIST_ANALYZE") return analyze();
  if (message.type === "ARCHIVIST_EXPORT") {
    if (exportRunning) throw new Error("Un export est deja en cours dans cet onglet.");
    exportRunning = true;
    try {
      return await exportConversation(message.options);
    } finally {
      exportRunning = false;
    }
  }
  throw new Error("Message inconnu.");
}

async function analyze(): Promise<AnalyzeResult> {
  const adapter = getAdapter();
  if (!adapter) {
    return { messageCount: 0, warnings: [warning("UNSUPPORTED_PAGE", "Ouvrez une conversation sur ChatGPT, Claude ou Gemini.")] };
  }
  const metadata = await adapter.extractConversationMetadata();
  const messages = await adapter.extractMessages();
  return {
    provider: adapter.provider,
    title: metadata.title,
    messageCount: messages.length,
    warnings: messages.length ? [] : [warning("NO_MESSAGES_FOUND", "Aucun message visible n'a ete detecte.")]
  };
}

async function exportConversation(options: ExportOptions): Promise<ExportResult> {
  const adapter = getAdapter();
  if (!adapter) throw new Error("Page non prise en charge.");
  const preparation = await adapter.preparePage(options.mode);
  const conversation = await adapter.extractConversationMetadata();
  const messages = preparation.messages ?? await adapter.extractMessages();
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
  coverageWarnings.add(options.mode === "fast" ? "LOADED_MESSAGES_ONLY" : "FULL_HISTORY_UNCONFIRMED");
  for (const item of coverageWarnings) {
    const details = item === "LOADED_MESSAGES_ONLY"
      ? "Mode rapide : messages déjà chargés uniquement. Début de l’historique non vérifié."
      : item === "FULL_SCROLL_LIMIT_REACHED"
        ? "Limite de défilement atteinte."
        : "Mode complet : début de l’historique non vérifié.";
    diagnostics.warnings.push(warning(item, details));
    diagnostics.status = diagnostics.status === "failed" ? "failed" : "partial";
  }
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
    files.push({ name: `${base}.zip`, mimeType: "application/zip", data: await exportZip(archive, base) });
  }
  files.forEach(saveFile);
  return { messageCount: messages.length, fileNames: files.map((file) => file.name), warnings: diagnostics.warnings };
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
