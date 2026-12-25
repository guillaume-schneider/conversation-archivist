import { providerNames } from "../export/ai-exporter";
import "./popup.css";
import { DEFAULT_LOCAL_APP_URL } from "../../platform/bridge";
import { syncBackup } from "../../sync/backup";
import { folderOf, listFolders, moveArchive, type ArchiveFolder } from "../../data/folders";
import { getSummary, readArchive } from "../../data/store";
import { formatBytes, formatDate, plural } from "../../shared/format";
import { providerIcon } from "../../shared/provider-icons";
import { followTheme } from "../../shared/theme";
import { followLanguage } from "../../shared/i18n";
import type { AnalyzeResult, ArchiveSummary, ExportFormat, ExportJob, ExportOptions, LibraryUpdate } from "../../data/schema";

followTheme();
followLanguage();
const providerEl = byId("provider");
const titleEl = byId("title");
const messagesEl = byId("messages");
const feedback = byId("warnings");
const progress = byId("progress") as HTMLProgressElement;
const analyze = byId("analyze") as HTMLButtonElement;
const exportButton = byId("export") as HTMLButtonElement;
const formatLabels = { zip: "ZIP", html: "HTML", json: "JSON", markdown: "Markdown" };
let available = false;
let operation: "analyze" | "export" | "archive" | undefined;
let conversationKey: string | undefined;
let archived: ArchiveSummary | undefined;
/** Loaded messages of the conversation its archive lacks, as last analysed. */
let unarchived = 0;
const archiveButton = byId("archive") as HTMLButtonElement;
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
exportButton.addEventListener("click", () => void runExport("download"));
archiveButton.addEventListener("click", () => void runExport("library"));

/* The folder of the archives page to file the conversation in: now if archived, else once it is. */
const folderPick = byId("folder-pick");
const folderSelect = byId("folder-select") as HTMLSelectElement;
let popupFolders: ArchiveFolder[] = [];
async function showFolderPick(): Promise<void> {
  popupFolders = await listFolders().catch(() => []);
  folderPick.hidden = !popupFolders.length || !conversationKey;
  const wanted = archived ? folderOf(archived, popupFolders)?.id ?? "" : folderSelect.value;
  folderSelect.replaceChildren(new Option("Sans dossier", ""), ...popupFolders.map(folder => new Option("● " + folder.name, folder.id)));
  for (const option of folderSelect.options) if (option.value) option.dataset.color = popupFolders.find(f => f.id === option.value)!.color;
  folderSelect.value = popupFolders.some(folder => folder.id === wanted) ? wanted : "";
}
folderSelect.addEventListener("change", () => {
  if (!archived) return; // Applied when the conversation is archived.
  void fileIn(archived.key, folderSelect.value);
});
async function fileIn(key: string, folderId: string): Promise<void> {
  const summary = await moveArchive(key, folderId || undefined).catch(() => undefined);
  if (!summary) return;
  archived = summary;
  const folder = folderOf(summary, popupFolders);
  showFeedback(folder ? "Rangée dans « " + folder.name + " »." : "Retirée de son dossier.");
  void syncBackup(false, [key]).catch(() => undefined);
}
let localAppUrl: string | undefined;
async function detectLocalApp(): Promise<string | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 400);
  try {
    const response = await fetch(DEFAULT_LOCAL_APP_URL + "/api/health", { signal: controller.signal });
    if (!response.ok) return undefined;
    const data = await response.json() as { ok?: boolean; name?: string };
    if (data?.ok && data.name === "brinfolio") {
      localAppUrl = DEFAULT_LOCAL_APP_URL;
      const btn = byId("library");
      btn.textContent = "App locale";
      btn.title = "Ouvrir l’app locale Brinfolio (" + localAppUrl + ")";
      return localAppUrl;
    }
  } catch {
    // Local app not running: keep standard extension library button.
  } finally {
    clearTimeout(timer);
  }
  return undefined;
}
void detectLocalApp();

byId("library").addEventListener("click", () => {
  const url = localAppUrl ?? chrome.runtime.getURL("src/views/library/library.html");
  void chrome.tabs.create({ url });
  window.close();
});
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
      throw new Error("Ouvrez une conversation sur un site pris en charge par Brinfolio.");
    }
    const request = { type: "ARCHIVIST_ANALYZE" };
    let result: AnalyzeResult;
    try {
      result = await sendToTab<AnalyzeResult>(tab.id, request);
    } catch (error) {
      if (!/receiving end does not exist/i.test(String(error))) throw error;
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["assets/content-script.js"] });
      // A tab opened before the extension was (re)loaded lacks its page script too: the one that
      // reads ChatGPT's layouts and simulators (capture/chatgpt/dil-state.ts). It ignores a second run.
      if (url.hostname === "chatgpt.com") {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["assets/dil-state.js"], world: "MAIN" }).catch(() => undefined);
      }
      result = await sendToTab<AnalyzeResult>(tab.id, request);
    }
    if (token !== view) return;
    available = Boolean(result.provider);
    const names = providerNames;
    providerEl.textContent = result.provider ? names[result.provider] : "Onglet actif";
    if (result.provider) providerEl.insertAdjacentHTML("afterbegin", providerIcon(result.provider));
    titleEl.textContent = result.title || "Aucune conversation détectée";
    titleEl.title = titleEl.textContent;
    setCount(result.messageCount, "détecté");
    conversationKey = result.conversationKey;
    unarchived = result.unarchived ?? 0;
    await showArchiveStatus(token);
    if (token !== view) return;
    showFeedback(result.warnings.map(item => item.details).join("\n"), "warning");
    if (result.job) await watchExport(tab.id, result.job, token);
  } catch (error) {
    if (token !== view) return;
    available = false;
    conversationKey = undefined;
    archived = undefined;
    byId("archive-status").hidden = true;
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

async function runExport(destination: "download" | "library"): Promise<void> {
  const token = ++view;
  const options = { ...readOptions(), destination };
  operation = destination === "library" ? "archive" : "export";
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
      const { coverage, messageCount, fileNames, warnings, library } = job.result;
      if (library) {
        setCount(messageCount, "archivé");
        showFeedback(libraryReport(library));
        archived = library.summary;
        unarchived = 0;
        // The folder chosen before archiving.
        if (folderSelect.value && folderSelect.value !== (folderOf(archived, popupFolders)?.id ?? "")) {
          archived = await moveArchive(archived.key, folderSelect.value) ?? archived;
        }
        await showArchiveStatus(token);
        // Mirror the update into the backup folder while Chrome still grants access to it. With
        // the central base, the service worker has already started: this waits for it.
        const copy = await syncBackup(false, [library.summary.key]).catch(() => undefined);
        if (token !== view) return;
        if (localAppUrl && !copy?.done) {
          const full = await readArchive(library.summary.key).catch(() => undefined);
          if (full) {
            const pushed = await fetch(localAppUrl + "/api/ingest", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ archive: full })
            }).then(res => res.ok, () => false);
            if (pushed) appendDetail("Envoyée vers l’app locale Brinfolio.");
          }
        }
        if (copy?.folder) {
          appendDetail(copy.done ? (copy.pulled === undefined ? "Copie à jour dans « " : "Base centrale à jour : « ") + copy.folder + " »."
            : copy.failures.length ? "Copie incomplète dans « " + copy.folder + " » : voir Archives."
            : "Sauvegarde à reconnecter depuis Archives.", copy.done ? "" : "warning");
        }
      } else {
        setCount(messageCount, "exporté");
        showFeedback("Téléchargement lancé");
      }
      for (const name of fileNames) appendDetail(name);
      for (const item of warnings) appendDetail(item.details, "warning");
      byId("first-message").textContent = coverage.first;
      byId("last-message").textContent = coverage.last;
      byId("stop-reason").textContent = coverage.reason;
      byId("coverage").hidden = false;
      return;
    }
    operation = job.destination === "library" ? "archive" : "export";
    updateControls();
    setCount(job.count, "collecté");
    stopButton.hidden = job.phase !== "collecting";
    stopButton.disabled = !job.count;
    stopButton.textContent = (operation === "archive" ? "Arrêter et archiver les " : "Arrêter et exporter les ") + job.count + " messages";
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
    capturePreviews: !byId("preview-option").hidden && (byId("previews") as HTMLInputElement).checked,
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
  byId("preview-option").hidden = providerEl.textContent !== "Gemini" ||
    !formats.includes("zip") || !document.querySelector("#offline:checked") || !document.querySelector("#images:checked");
  byId("offline-hint").textContent = canCopy
    ? "Télécharge les ressources sélectionnées depuis leurs sites d’origine."
    : "Sélectionnez ZIP et au moins un type de fichier ou d’image.";
  analyze.disabled = busy;
  exportButton.disabled = busy || !available || formats.length === 0;
  archiveButton.disabled = busy || !available || !conversationKey;
  archiveButton.title = available && !conversationKey ? "Envoyez un premier message pour pouvoir archiver la conversation." : "";
  archiveButton.textContent = operation === "archive" ? "Archivage en cours…"
    : archived ? "Mettre à jour l’archive" + (unarchived ? " (+" + unarchived + ")" : "") : "Enregistrer dans les archives";
  progress.hidden = !busy;
  for (const field of document.querySelectorAll("fieldset")) field.disabled = busy;
  const selection = formats.length === 1 ? formatLabels[formats[0]!] : formats.length + " formats";
  byId("format-summary").textContent = formats.length ? selection : "Aucun format";
  if (operation === "export") exportButton.textContent = "Export en cours…";
  else if (!formats.length) exportButton.textContent = "Choisissez un format";
  else exportButton.textContent = (formats.length === 1 ? "Exporter en " : "Exporter · ") + selection;
}

async function showArchiveStatus(token: number): Promise<void> {
  const status = byId("archive-status");
  if (conversationKey && archived?.key !== conversationKey) {
    archived = await getSummary(conversationKey).catch(() => undefined);
    if (token !== view) return;
  }
  if (!conversationKey) archived = undefined;
  status.hidden = !archived;
  await showFolderPick();
  if (token !== view) return;
  if (archived) {
    status.textContent = "Archivée · " + plural(archived.messageCount, "message") + " · " +
      formatBytes(archived.sizeBytes) + " · " + formatDate(archived.updatedAt) +
      (unarchived ? " · " + unarchived + (unarchived > 1 ? " nouveaux messages" : " nouveau message") + " à archiver" : "");
    status.classList.toggle("behind", unarchived > 0);
  }
  updateControls();
}

function libraryReport(update: LibraryUpdate): string {
  if (update.created) {
    const { messageCount, imageCount, fileCount } = update.summary;
    const parts = [plural(messageCount, "message"), imageCount && plural(imageCount, "image"), fileCount && plural(fileCount, "fichier")];
    return "Conversation enregistrée dans les archives (" + parts.filter(Boolean).join(", ") + ").";
  }
  const count = (n: number, one: string, many: string) => n ? n + " " + (n > 1 ? many : one) : "";
  const changes = [
    count(update.restored ?? 0, "message récupéré", "messages récupérés"),
    count(update.added, "nouveau message", "nouveaux messages"),
    count(update.edited, "message modifié", "messages modifiés"),
    count(update.superseded, "message remplacé", "messages remplacés"),
    count(update.refreshed ?? 0, "message recapturé (format plus complet)", "messages recapturés (format plus complet)"),
    count(update.imagesSaved, "image ajoutée", "images ajoutées"),
    count(update.filesSaved, "fichier ajouté", "fichiers ajoutés")
  ].filter(Boolean);
  return changes.length ? "Archive mise à jour : " + changes.join(", ") + "." : "Archive déjà à jour.";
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
