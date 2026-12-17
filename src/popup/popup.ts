import "./popup.css";
import type { AnalyzeResult, ExportFormat, ExportJob, ExportOptions } from "../shared/schema";

const providerEl = byId("provider");
const titleEl = byId("title");
const messagesEl = byId("messages");
const feedback = byId("warnings");
const progress = byId("progress") as HTMLProgressElement;
const analyze = byId("analyze") as HTMLButtonElement;
const exportButton = byId("export") as HTMLButtonElement;
const formatLabels = { zip: "ZIP", html: "HTML", json: "JSON", markdown: "Markdown" };
let available = false;
let operation: "analyze" | "export" | undefined;
let view = 0;
let watchedId: string | undefined;
const stopButton = byId("stop") as HTMLButtonElement;
let activeTabId: number | undefined;
let activeWindowId: number | undefined;

chrome.tabs.onActivated.addListener(info => {
  if (activeWindowId === undefined || info.windowId === activeWindowId) void runAnalyze();
});
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (tabId === activeTabId && (change.url || change.status === "complete")) void runAnalyze();
});

analyze.addEventListener("click", () => void runAnalyze());
exportButton.addEventListener("click", () => void runExport());
stopButton.addEventListener("click", async () => {
  if (!watchedId || activeTabId === undefined) return;
  const token = view;
  stopButton.disabled = true;
  try {
    await sendToTab(activeTabId, { type: "ARCHIVIST_STOP", id: watchedId });
  } catch (error) {
    if (token === view) showFeedback(errorText(error), "error");
  }
});
document.addEventListener("change", updateControls);
void runAnalyze();

async function runAnalyze(): Promise<void> {
  const token = ++view;
  watchedId = undefined;
  stopButton.hidden = true;
  byId("coverage").hidden = true;
  operation = "analyze";
  updateControls();
  showFeedback("Analyse de l’onglet…");
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (token !== view) return;
    activeTabId = tab?.id;
    activeWindowId = tab?.windowId;
    if (!tab || tab.id === undefined) throw new Error("Aucun onglet actif.");
    const url = tab.url && new URL(tab.url);
    if (!url || !chrome.runtime.getManifest().content_scripts?.[0]?.matches?.includes(url.origin + "/*")) {
      throw new Error("Ouvrez une conversation sur chatgpt.com, claude.ai ou gemini.google.com.");
    }
    const request = { type: "ARCHIVIST_ANALYZE" };
    let result: AnalyzeResult;
    try {
      result = await sendToTab<AnalyzeResult>(tab.id, request);
    } catch (error) {
      if (!/receiving end does not exist/i.test(String(error))) throw error;
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["assets/content-script.js"] });
      result = await sendToTab<AnalyzeResult>(tab.id, request);
    }
    if (token !== view) return;
    available = Boolean(result.provider);
    const names = { chatgpt: "ChatGPT", claude: "Claude", gemini: "Gemini" };
    providerEl.textContent = result.provider ? names[result.provider] : "Onglet actif";
    titleEl.textContent = result.title || "Aucune conversation détectée";
    titleEl.title = titleEl.textContent;
    setCount(result.messageCount, "détecté");
    showFeedback(result.warnings.map(item => item.details).join("\n"), "warning");
    if (result.job) await watchExport(tab.id, result.job, token);
  } catch (error) {
    if (token !== view) return;
    available = false;
    providerEl.textContent = "Onglet actif";
    titleEl.textContent = "Conversation inaccessible";
    titleEl.removeAttribute("title");
    messagesEl.textContent = "—";
    byId("count-label").textContent = "messages détectés";
    showFeedback(errorText(error), "error");
  } finally {
    finishOperation(token);
  }
}

async function runExport(): Promise<void> {
  const token = ++view;
  const options = readOptions();
  operation = "export";
  byId("coverage").hidden = true;
  updateControls();
  showFeedback("Vous pouvez fermer cette fenêtre pendant l’export.");
  try {
    if (activeTabId === undefined) throw new Error("Aucun onglet actif.");
    const tabId = activeTabId;
    const job = await sendToTab<ExportJob>(tabId, { type: "ARCHIVIST_START", options });
    await watchExport(tabId, job, token);
  } catch (error) {
    if (token === view) showFeedback(errorText(error), "error");
  } finally {
    finishOperation(token);
  }
}

async function watchExport(tabId: number, initial: ExportJob, token: number): Promise<void> {
  let job = initial;
  while (token === view) {
    watchedId = job.id;
    if (job.phase === "failed") {
      showFeedback(job.failure ?? "Échec de l’export.", "error");
      return;
    }
    if (job.result) {
      const { coverage, messageCount, fileNames, warnings } = job.result;
      setCount(messageCount, "exporté");
      showFeedback("Téléchargement lancé");
      for (const name of fileNames) appendDetail(name);
      for (const item of warnings) appendDetail(item.details, "warning");
      byId("first-message").textContent = coverage.first;
      byId("last-message").textContent = coverage.last;
      byId("stop-reason").textContent = coverage.reason;
      byId("coverage").hidden = false;
      return;
    }
    operation = "export";
    updateControls();
    setCount(job.count, "collecté");
    stopButton.hidden = job.phase !== "collecting";
    stopButton.disabled = !job.count;
    stopButton.textContent = `Arrêter et exporter les ${job.count} messages`;
    showFeedback(job.phase === "saving" ? "Préparation des fichiers…" :
      job.phase === "stopping" ? "Arrêt de la collecte…" : "Recherche d’échanges plus anciens…");
    await new Promise(resolve => setTimeout(resolve, 300));
    if (token !== view) return;
    const next = await sendToTab<ExportJob | null>(tabId, { type: "ARCHIVIST_STATUS" });
    if (!next) {
      if (token === view) void runAnalyze();
      return;
    }
    job = next;
  }
}

function finishOperation(token: number): void {
  if (token !== view) return;
  stopButton.hidden = true;
  watchedId = undefined;
  operation = undefined;
  updateControls();
}

function selectedFormats(): ExportFormat[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>("input[name=format]:checked"),
    input => input.value as ExportFormat);
}

function readOptions(): ExportOptions {
  return {
    includeFilesOffline: (byId("offline") as HTMLInputElement).checked,
    mode: document.querySelector<HTMLInputElement>("input[name=mode]:checked")!.value as ExportOptions["mode"],
    formats: selectedFormats(),
    includeImages: (byId("images") as HTMLInputElement).checked,
    includeAttachments: (byId("attachments") as HTMLInputElement).checked,
    includeSources: (byId("sources") as HTMLInputElement).checked,
    includeArtifacts: (byId("artifacts") as HTMLInputElement).checked
  };
}

function updateControls(): void {
  const formats = selectedFormats();
  const busy = Boolean(operation);
  const canCopy = formats.includes("zip") && document.querySelector("#images:checked, #attachments:checked");
  (byId("offline") as HTMLInputElement).disabled = !canCopy;
  byId("offline-hint").textContent = canCopy
    ? "Télécharge les ressources sélectionnées depuis leurs sites d’origine."
    : "Sélectionnez ZIP et au moins un type de fichier ou d’image.";
  analyze.disabled = busy;
  exportButton.disabled = busy || !available || formats.length === 0;
  progress.hidden = !busy;
  for (const field of document.querySelectorAll("fieldset")) field.disabled = busy;
  const selection = formats.length === 1 ? formatLabels[formats[0]!] : formats.length + " formats";
  byId("format-summary").textContent = formats.length ? selection : "Aucun format";
  if (operation === "export") exportButton.textContent = "Export en cours…";
  else if (!formats.length) exportButton.textContent = "Choisissez un format";
  else exportButton.textContent = (formats.length === 1 ? "Exporter en " : "Exporter · ") + selection;
}

function setCount(count: number, label: string): void {
  messagesEl.textContent = String(count);
  const suffix = count > 1 ? "s" : "";
  byId("count-label").textContent = "message" + suffix + " " + label + suffix;
}

function showFeedback(text: string, tone = "info"): void {
  feedback.dataset.tone = tone;
  feedback.textContent = text;
}

function appendDetail(text: string, className = ""): void {
  const line = document.createElement("span");
  line.className = className;
  line.textContent = text;
  feedback.append(line);
}

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/receiving end does not exist|could not establish connection/i.test(message)) {
    return "Ouvrez une conversation ChatGPT, Claude ou Gemini. Si elle est déjà ouverte, actualisez l’onglet.";
  }
  return message;
}

async function sendToTab<T>(tabId: number, message: unknown): Promise<T> {
  const response = await chrome.tabs.sendMessage(tabId, message);
  if (response?.error) throw new Error(response.error);
  return response as T;
}

function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Élément manquant : ${id}`);
  return element;
}
