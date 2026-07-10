import { getAdapter } from "../adapters/adapter-registry";
import { archiveBaseName } from "../export/filename";
import { exportHtml } from "../export/html-exporter";
import { exportJson } from "../export/json-exporter";
import { exportMarkdown } from "../export/markdown-exporter";
import { exportZip } from "../export/zip-exporter";
import { SCHEMA_VERSION, type AnalyzeResult, type ConversationArchive, type ExportOptions, type ExportResult } from "../shared/schema";
import { warning } from "../shared/utils";

type RequestMessage =
  | { type: "ARCHIVIST_ANALYZE" }
  | { type: "ARCHIVIST_EXPORT"; options: ExportOptions };

chrome.runtime.onMessage.addListener((message: RequestMessage, _sender, sendResponse) => {
  void handleMessage(message).then(sendResponse).catch((error: unknown) => {
    sendResponse({ error: error instanceof Error ? error.message : String(error) });
  });
  return true;
});

async function handleMessage(message: RequestMessage): Promise<AnalyzeResult | ExportResult> {
  if (message.type === "ARCHIVIST_ANALYZE") return analyze();
  if (message.type === "ARCHIVIST_EXPORT") return exportConversation(message.options);
  throw new Error("Message inconnu.");
}

async function analyze(): Promise<AnalyzeResult> {
  const adapter = getAdapter();
  if (!adapter) {
    return { messageCount: 0, warnings: [warning("UNSUPPORTED_PAGE", "Cette page n'est ni chatgpt.com ni claude.ai.")] };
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
  const messages = await adapter.extractMessages();
  const sources = options.includeSources ? await adapter.extractSources(messages) : [];
  const attachments = options.includeAttachments || options.includeImages ? await adapter.extractAttachments(messages) : [];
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
  for (const item of preparation.warnings) {
    diagnostics.warnings.push(warning(item, "Le chargement complet de la page n'a pas pu etre confirme."));
    diagnostics.status = diagnostics.status === "failed" ? "failed" : "partial";
  }
  const archive: ConversationArchive = { ...archiveWithoutDiagnostics, diagnostics };
  const base = archiveBaseName(new Date(conversation.exportedAt), adapter.provider, conversation.title);
  const files = [];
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
  return { archive, files };
}
