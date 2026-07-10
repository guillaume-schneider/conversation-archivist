import "./popup.css";
import type { AnalyzeResult, ExportFormat, ExportOptions, ExportResult } from "../shared/schema";

const providerEl = byId("provider");
const titleEl = byId("title");
const messagesEl = byId("messages");
const warningsEl = byId("warnings");
const progressEl = byId("progress") as HTMLProgressElement;
const analyzeButton = byId("analyze") as HTMLButtonElement;
const exportButton = byId("export") as HTMLButtonElement;

analyzeButton.addEventListener("click", () => void runAnalyze());
exportButton.addEventListener("click", () => void runExport());
void runAnalyze();

async function runAnalyze(): Promise<void> {
  setBusy(true);
  try {
    const result = await sendToActiveTab<AnalyzeResult>({ type: "ARCHIVIST_ANALYZE" });
    providerEl.textContent = result.provider ?? "Non prise en charge";
    titleEl.textContent = result.title ?? "-";
    messagesEl.textContent = String(result.messageCount);
    renderWarnings(result.warnings.map((item) => item.details));
  } catch (error) {
    renderWarnings([error instanceof Error ? error.message : String(error)]);
  } finally {
    setBusy(false);
  }
}

async function runExport(): Promise<void> {
  setBusy(true);
  try {
    const result = await sendToActiveTab<ExportResult>({ type: "ARCHIVIST_EXPORT", options: readOptions() });
    for (const file of result.files) {
      await downloadFile(file.name, file.mimeType, file.data);
    }
    renderWarnings(result.archive.diagnostics.warnings.map((item) => `${item.code}: ${item.details}`));
    messagesEl.textContent = String(result.archive.messages.length);
  } catch (error) {
    renderWarnings([error instanceof Error ? error.message : String(error)]);
  } finally {
    setBusy(false);
  }
}

function readOptions(): ExportOptions {
  const mode = (document.querySelector("input[name='mode']:checked") as HTMLInputElement).value as ExportOptions["mode"];
  const formats = Array.from(document.querySelectorAll("input[name='format']:checked")).map(
    (item) => (item as HTMLInputElement).value as ExportFormat
  );
  return {
    mode,
    formats: formats.length ? formats : ["zip"],
    includeImages: (byId("images") as HTMLInputElement).checked,
    includeAttachments: (byId("attachments") as HTMLInputElement).checked,
    includeSources: (byId("sources") as HTMLInputElement).checked,
    includeArtifacts: (byId("artifacts") as HTMLInputElement).checked
  };
}

async function sendToActiveTab<T>(message: unknown): Promise<T> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("Aucun onglet actif.");
  const response = await chrome.tabs.sendMessage(tab.id, message);
  if (response?.error) throw new Error(response.error);
  return response as T;
}

async function downloadFile(name: string, mimeType: string, data: string | Uint8Array): Promise<void> {
  const blobPart = data instanceof Uint8Array ? data.slice().buffer : data;
  const blob = new Blob([blobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  try {
    await chrome.downloads.download({ url, filename: name, saveAs: true });
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function renderWarnings(items: string[]): void {
  warningsEl.textContent = items.length ? items.join("\n") : "Pret.";
}

function setBusy(value: boolean): void {
  analyzeButton.disabled = value;
  exportButton.disabled = value;
  progressEl.hidden = !value;
}

function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Element manquant: ${id}`);
  return element;
}
