import "./library.css";
import { archiveBaseName } from "../export/filename";
import { activateReader } from "../export/reader";
import { exportJson } from "../export/json-exporter";
import { exportMarkdown } from "../export/markdown-exporter";
import { offlineHtml, type Asset } from "../export/offline-assets";
import { exportZip } from "../export/zip-exporter";
import { formatBytes, formatDate, plural } from "../shared/format";
import { providerIcon } from "../shared/provider-icons";
import type { ArchiveSummary, StoredArchive } from "../shared/schema";
import { followTheme, saveTheme, savedTheme, themeLabels, type Theme } from "../shared/theme";
import { bytesToBase64 } from "../shared/utils";
import {
  chooseFolder, folderState, forgetFolder, importFiles, importFolder, importZip, removeArchive,
  type FolderState, type ImportReport, type SyncReport
} from "./folder";
import { syncBackup } from "./backup";
import { centralFailure } from "./central";
import { checkText, RefreshSession, refreshText } from "./refresh";
import { searchArchive, searchTerms, type ArchiveMatch } from "./search";
import { listArchives, readArchive, readFiles, renameArchive, type StoredFile } from "./store";

type Format = "zip" | "markdown" | "html" | "json";

const providers = { chatgpt: "ChatGPT", claude: "Claude", gemini: "Gemini" };
const list = byId("archives");

/* Theme: automatic, light or dark, kept for every page of the extension. */
const themeButton = byId("theme") as HTMLButtonElement;
const themeOrder: Theme[] = ["auto", "light", "dark"];
function showTheme(theme: Theme): void {
  themeButton.dataset.theme = theme;
  themeButton.querySelector(".theme-label")!.textContent = themeLabels[theme];
  themeButton.title = "Thème : " + themeLabels[theme].toLowerCase() + " · cliquer pour changer";
}
followTheme(showTheme);
showTheme(savedTheme());
themeButton.addEventListener("click", () => {
  const next = themeOrder[(themeOrder.indexOf(savedTheme()) + 1) % themeOrder.length]!;
  saveTheme(next);
  showTheme(next);
});
const status = byId("status");
/** Shows a confirmation that goes away by itself, unless another message took its place. */
function confirmation(text: string): void {
  status.textContent = text;
  setTimeout(() => { if (status.textContent === text) status.textContent = ""; }, 4000);
}
const reader = byId("reader");
let readerUrls: string[] = [];

byId("back").addEventListener("click", () => {
  history.pushState(null, "", location.pathname);
  void route();
});
addEventListener("popstate", () => void route());
const search = byId("search") as HTMLInputElement;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
search.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => void renderList(), 150);
});
// Archives change while this page is open whenever a conversation is updated from the popup.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && reader.hidden) void renderList().then(() => backgroundSync());
});
void route().then(() => backgroundSync());
// Archived from a conversation, or received from another browser: the list follows.
if (typeof chrome !== "undefined") {
  chrome.runtime?.onMessage?.addListener((request: { type?: string }) => {
    if (request?.type === "ARCHIVIST_LIBRARY_CHANGED" && reader.hidden) void renderList().then(renderBackup);
  });
}

byId("backup-choose").addEventListener("click", () => void folderAction(async () => {
  const report = await chooseFolder();
  return syncMessage(report) + " Si ce dossier contient déjà des sauvegardes, « Importer depuis le dossier » les restaure.";
}));
byId("backup-sync").addEventListener("click", () => void folderAction(async () => syncMessage(await syncBackup(true))));
byId("central-copy").addEventListener("click", () => {
  void navigator.clipboard.writeText(byId("central-command").textContent ?? "").then(() => { byId("central-copy").textContent = "Copiée"; });
});
byId("backup-import").addEventListener("click", () => void folderAction(async () => importMessage(await importFolder())));
const zipInput = byId("import-file") as HTMLInputElement;
byId("import-archive").addEventListener("click", () => zipInput.click());
zipInput.addEventListener("change", () => {
  const files = Array.from(zipInput.files ?? []);
  zipInput.value = "";
  if (!files.length) return;
  void folderAction(async () => {
    const total: ImportReport = { imported: 0, skipped: 0, failures: [] };
    for (const file of files) {
      try {
        const report = await importZip(file);
        if (!report.imported && !report.skipped && !report.failures.length) total.failures.push(file.name + " — aucune archive dans ce ZIP");
        total.imported += report.imported;
        total.skipped += report.skipped;
        total.failures.push(...report.failures.map(item => file.name + " : " + item));
      } catch (error) {
        total.failures.push(file.name + " — " + (error instanceof Error ? error.message : String(error)));
      }
    }
    return importMessage(total);
  });
});
const directoryInput = byId("import-directory") as HTMLInputElement;
byId("import-folder").addEventListener("click", () => directoryInput.click());
directoryInput.addEventListener("change", () => {
  const files = Array.from(directoryInput.files ?? []);
  directoryInput.value = "";
  if (!files.length) return;
  void folderAction(async () => {
    const report = await importFiles(files);
    if (!report.imported && !report.skipped && !report.failures.length) {
      return "Aucune archive dans ce dossier : choisissez le sous-dossier d’une conversation (il contient conversation.json) ou le dossier de sauvegarde.";
    }
    return importMessage(report);
  });
});
byId("backup-hide").addEventListener("click", () => {
  localStorage.setItem("archivist.backupHidden", "1");
  void renderBackup();
});
byId("backup-show").addEventListener("click", () => {
  localStorage.removeItem("archivist.backupHidden");
  void renderBackup();
});

async function importMessage(report: ImportReport): Promise<string> {
  await renderList();
  return [
    report.imported ? plural(report.imported, "archive") + " restaurée" + (report.imported > 1 ? "s" : "") + "." : "Aucune archive à restaurer.",
    report.skipped ? plural(report.skipped, "archive") + " déjà à jour dans l’extension." : "",
    ...report.failures.map(item => "Échec : " + item)
  ].filter(Boolean).join(" ");
}
byId("backup-forget").addEventListener("click", () => void folderAction(async () => {
  if (!confirm("Ne plus copier les archives dans ce dossier ?\n\nLes fichiers déjà écrits restent sur le disque.")) return "";
  await forgetFolder();
  return "Dossier oublié. Ses fichiers sont toujours sur le disque.";
}));

/** Keeps the folder up to date without a click, when Chrome still grants access to it. */
async function backgroundSync(): Promise<void> {
  const report = await syncBackup(false).catch(() => undefined);
  // Archives received from other browsers or deleted there change the list.
  if (report?.pulled || report?.deletedHere) await renderList();
  if (report?.failures.length) status.textContent = report.failures.map(item => "Copie impossible : " + item).join("\n");
  await renderBackup();
}

async function folderAction(action: () => Promise<string>): Promise<void> {
  const buttons = document.querySelectorAll<HTMLButtonElement>("#backup button, .toolbar button");
  buttons.forEach(button => { button.disabled = true; });
  try {
    const message = await action();
    if (message) status.textContent = message;
  } catch (error) {
    // Closing the folder picker is not an error.
    if (!(error instanceof DOMException && error.name === "AbortError")) {
      status.textContent = error instanceof Error ? error.message : String(error);
    }
  } finally {
    buttons.forEach(button => { button.disabled = false; });
    await renderBackup(); // Also disables « Choisir un dossier » again where folders are unavailable.
  }
}

function syncMessage(report: SyncReport): string {
  if (!report.folder) return "";
  if (!report.done && !report.failures.length) return "Accès au dossier « " + report.folder + " » refusé.";
  const count = (n: number | undefined, one: string, many: string) => n ? n + " " + (n > 1 ? many : one) : "";
  const changes = [
    count(report.written, "archive copiée", "archives copiées"),
    count(report.pulled, "archive reçue d’un autre navigateur", "archives reçues d’autres navigateurs"),
    count(report.removed, "archive retirée", "archives retirées"),
    count(report.deletedHere, "archive supprimée ailleurs", "archives supprimées ailleurs")
  ].filter(Boolean);
  return [
    "Dossier « " + report.folder + " » " + (changes.length ? ": " + changes.join(", ") + "." : "déjà à jour."),
    ...report.failures.map(item => "Échec : " + item)
  ].join(" ");
}

const stateLabels = {
  central: "Base centrale", unsupported: "Indisponible", none: "Non configuré", disconnected: "Accès à redonner", ready: "À jour", pending: "En attente"
};

async function renderBackup(): Promise<void> {
  const state = await folderState().catch((): FolderState => ({ state: "unsupported" }));
  const central = state.state === "central";
  const connected = central || state.state === "ready" || state.state === "disconnected";
  const downloads = "via" in state && state.via === "downloads";
  const pendingCount = "pending" in state ? state.pending : 0;
  // The panel can be put away while there is no folder to show; a chosen folder always shows.
  const putAway = !connected && localStorage.getItem("archivist.backupHidden") === "1";
  const section = byId("backup");
  section.hidden = putAway;
  byId("backup-show").hidden = !putAway;

  // The Downloads copy has one place, and the central base is set up outside the browser.
  const choose = byId("backup-choose") as HTMLButtonElement;
  choose.disabled = state.state === "unsupported";
  choose.hidden = central || (downloads && connected);
  choose.textContent = downloads ? "Activer la copie dans Téléchargements" : connected ? "Changer de dossier" : "Choisir un dossier";
  byId("backup-import").hidden = !connected || downloads || central;
  byId("backup-forget").hidden = !connected || central;
  byId("backup-forget").textContent = downloads ? "Arrêter la copie" : "Oublier le dossier";
  byId("backup-hide").hidden = connected;
  const sync = byId("backup-sync");
  sync.hidden = !central && (!connected || (state.state === "ready" && !pendingCount));
  sync.textContent = state.state === "disconnected" ? "Redonner l’accès et synchroniser" : "Synchroniser";

  const shown = (state.state === "ready" || central) && pendingCount ? "pending" : state.state;
  section.dataset.state = shown;
  byId("backup-title").firstChild!.textContent = central ? "Base centrale " : "Dossier de sauvegarde ";
  byId("backup-state").textContent = stateLabels[shown];
  byId("backup-status").textContent = backupStatus(state);
  renderCentralSetup(central);
}

function backupStatus(state: FolderState): string {
  const brave = "brave" in navigator;
  const pending = "pending" in state && state.pending ? " " + plural(state.pending, "modification") + " en attente." : "";
  const upToDate = "pending" in state && state.pending ? "copie en cours de mise à jour." + pending : "chaque conversation y a son sous-dossier, à jour.";
  switch (state.state) {
    case "central":
      return "« " + state.name + " » : partagée par tous vos navigateurs, un sous-dossier par conversation." + pending;
    case "ready":
      return "« " + state.name + " » : " + upToDate + (state.via === "downloads" ? " Pour restaurer, « Importer un dossier »." : "");
    case "disconnected":
      return "« " + state.name + " » : Chrome demande à nouveau l’accès après un redémarrage." + pending;
    case "none":
      return state.via === "downloads"
        ? (brave ? "Brave ne laisse pas l’extension choisir un dossier. " : "") +
          "La copie peut aller dans Téléchargements/Conversation Archivist, un sous-dossier par conversation, mis à jour à chaque archivage. Les fichiers apparaîtront dans la liste des téléchargements."
        : "Vos archives ne sont que dans l’extension : la supprimer de Chrome les efface. Choisissez un dossier pour en garder une copie à jour, un sous-dossier par conversation.";
    case "unsupported":
      return (brave
        ? "Brave désactive l’écriture dans un dossier. Pour l’activer : ouvrez brave://flags/#file-system-access-api, choisissez « Enabled », puis redémarrez Brave."
        : "Ce navigateur ne permet pas à l’extension d’écrire dans un dossier.") +
        " En attendant, exportez chaque archive en « ZIP complet » : « Importer une archive » la restaure.";
  }
}

/** How to install the central base, while it is not answering in this browser. */
function renderCentralSetup(central: boolean): void {
  const setup = byId("central-setup");
  setup.hidden = central;
  if (central) return;
  const id = typeof chrome !== "undefined" ? chrome.runtime?.id ?? "" : "";
  byId("central-command").textContent = "powershell -ExecutionPolicy Bypass -File host\\install.ps1 -ExtensionId " + id;
  const reason = centralFailure();
  byId("central-reason").textContent = !reason || /not found|introuvable/i.test(reason)
    ? "Pas encore installée dans ce navigateur."
    : "La base ne répond pas : " + reason;
}

async function route(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const key = params.get("key");
  if (key) await openReader(key, params.get("q") ?? "", params.get("m") ?? "");
  else {
    closeReader();
    await renderList();
  }
}

async function renderList(): Promise<void> {
  let archives: ArchiveSummary[];
  try {
    archives = await listArchives();
  } catch (error) {
    status.textContent = "Archives illisibles : " + (error instanceof Error ? error.message : String(error));
    return;
  }
  const total = archives.reduce((sum, item) => sum + item.sizeBytes, 0);
  byId("total").textContent = archives.length
    ? plural(archives.length, "conversation") + " · " + formatBytes(total)
    : "";
  byId("empty").hidden = archives.length > 0;
  search.parentElement!.hidden = archives.length === 0;
  const terms = searchTerms(search.value);
  if (!terms.length) {
    byId("search-count").textContent = "";
    list.replaceChildren(...archives.map(summary => row(summary)));
    return;
  }
  const query = search.value;
  const matches = await findArchives(archives, terms);
  if (query !== search.value) return; // Typed on meanwhile: the next render shows that.
  byId("search-count").textContent = matches.length
    ? plural(matches.length, "conversation") + " · " + plural(matches.reduce((sum, match) => sum + match.hits, 0), "passage")
    : "Aucune archive ne contient « " + query.trim() + " ».";
  const byKey = new Map(archives.map(summary => [summary.key, summary]));
  list.replaceChildren(...matches.map(match => row(byKey.get(match.key)!, match)));
}

/** Archives read for searching, kept while they do not change. */
const searchCache = new Map<string, StoredArchive>();

async function findArchives(archives: ArchiveSummary[], terms: string[]): Promise<ArchiveMatch[]> {
  const matches: ArchiveMatch[] = [];
  for (const summary of archives) {
    let archive = searchCache.get(summary.key);
    if (archive?.updatedAt !== summary.updatedAt) {
      archive = await readArchive(summary.key);
      if (!archive) continue;
      searchCache.set(summary.key, archive);
    }
    const match = searchArchive(archive, terms);
    if (match) matches.push(match);
  }
  return matches.sort((a, b) => b.hits - a.hits);
}

const roles: Record<string, string> = { user: "Vous", assistant: "Réponse" };

function excerptList(match: ArchiveMatch): HTMLElement[] {
  return match.excerpts.map(excerpt => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    const role = document.createElement("span");
    role.className = "role";
    role.textContent = roles[excerpt.role] ?? "Message";
    button.append(role);
    let at = 0;
    for (const [from, to] of excerpt.marks) {
      if (from < at) continue;
      const mark = document.createElement("mark");
      mark.textContent = excerpt.text.slice(from, to);
      button.append(excerpt.text.slice(at, from), mark);
      at = to;
    }
    button.append(excerpt.text.slice(at));
    button.addEventListener("click", () => openArchive(match.key, excerpt.messageId));
    item.append(button);
    return item;
  });
}

/** Opens an archive in the reader; from a search, at the message found and with the words looked for. */
function openArchive(key: string, messageId?: string): void {
  const params = new URLSearchParams({ key });
  if (messageId) {
    params.set("q", search.value.trim());
    params.set("m", messageId);
  }
  history.pushState(null, "", "?" + params.toString());
  void route();
}

function row(summary: ArchiveSummary, match?: ArchiveMatch): HTMLElement {
  const template = byId("row") as HTMLTemplateElement;
  const item = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
  const find = <T extends Element>(selector: string) => item.querySelector(selector) as T;
  find(".provider").innerHTML = providerIcon(summary.provider);
  find(".provider").append(providers[summary.provider]);
  find(".provider").setAttribute("data-provider", summary.provider);
  find(".title").textContent = summary.title;
  const resources = [
    plural(summary.messageCount, "message"),
    summary.imageCount ? plural(summary.imageCount, "image") : "",
    summary.fileCount ? plural(summary.fileCount, "fichier") : "",
    formatBytes(summary.sizeBytes)
  ].filter(Boolean);
  find(".figures").textContent = resources.join(" · ");
  find(".dates").textContent = "Mise à jour le " + formatDate(summary.updatedAt) +
    (summary.createdAt !== summary.updatedAt ? " · créée le " + formatDate(summary.createdAt) : "");
  find<HTMLAnchorElement>(".source").href = summary.url;
  if (match) {
    find(".figures").textContent = plural(match.hits, "passage") + " · " + find(".figures").textContent;
    const excerpts = find<HTMLElement>(".excerpts");
    excerpts.replaceChildren(...excerptList(match));
    excerpts.hidden = match.excerpts.length === 0;
  }
  const open = () => openArchive(summary.key, match?.excerpts[0]?.messageId);
  find(".title").addEventListener("click", open);
  find(".rename").addEventListener("click", () => renameInPlace(find(".title"), find(".rename"), summary.key, summary.title, () => void renderList()));
  find(".open").addEventListener("click", open);
  const download = find<HTMLButtonElement>(".download");
  download.addEventListener("click", () => void runExport(summary.key, find<HTMLSelectElement>("select").value as Format, download));
  find(".delete").addEventListener("click", () => void remove(summary));
  item.dataset.key = summary.key;
  find(".refresh").addEventListener("click", () => void runSession("update", [summary]));
  showRefresh(item);
  return item;
}

const pencil = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-4-4L4 16z"/><path d="m14 6 4 4"/></svg>';

/**
 * Swaps `title` for a field holding `current`: Enter or leaving it saves, Escape cancels, and an
 * empty field gives the archive back the site's own title. `saved` receives the new title.
 */
function renameInPlace(title: HTMLElement, button: HTMLElement, key: string, current: string, saved: (title: string) => void): void {
  const field = title.ownerDocument.createElement("input");
  field.className = "title-field";
  field.value = current;
  field.maxLength = 300;
  field.placeholder = "Laisser vide pour le titre d’origine";
  field.setAttribute("aria-label", "Titre de la conversation");
  title.hidden = button.hidden = true;
  title.after(field);
  field.focus();
  field.select();
  let settled = false;
  const finish = async (save: boolean) => {
    if (settled) return;
    settled = true;
    const value = field.value;
    field.remove();
    title.hidden = button.hidden = false;
    button.focus();
    if (!save || value.trim() === current) return;
    try {
      const summary = await renameArchive(key, value);
      if (!summary) throw new Error("Cette archive n’existe plus.");
      confirmation(value.trim() ? "Archive renommée « " + summary.title + " »." : "Titre d’origine rétabli : « " + summary.title + " ».");
      saved(summary.title);
      void backgroundSync();
    } catch (error) {
      status.textContent = "Renommage impossible : " + (error instanceof Error ? error.message : String(error));
    }
  };
  field.addEventListener("keydown", event => {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    event.preventDefault();
    void finish(event.key === "Enter");
  });
  field.addEventListener("blur", () => void finish(true));
}

/* Checking and updating archives from here: see refresh.ts. */
type Line = { text: string; failed?: boolean; running?: boolean; behind?: boolean };
type Run = "check" | "update";
let session: RefreshSession | undefined;
/** Each archive's last check or update line; kept across renders of the list, which saves trigger. */
const refreshLines = new Map<string, Line>();
/** Archives the last check found behind their conversation. */
const behind = new Set<string>();
const runButtons: Record<Run | "behind", HTMLButtonElement> = {
  check: byId("check-all") as HTMLButtonElement,
  update: byId("refresh-all") as HTMLButtonElement,
  behind: byId("refresh-behind") as HTMLButtonElement
};
const WINDOW_NOTE = "Chacune s’ouvre à son tour dans une fenêtre à part, qui se ferme à la fin. Laissez cette fenêtre ouverte, même derrière les autres : " +
  "réduite, les sites ne chargent plus les messages.";

function startOrStop(kind: Run, button: HTMLButtonElement, pick: (archives: ArchiveSummary[]) => ArchiveSummary[], ask: (count: number) => string): void {
  if (session) {
    session.stop();
    button.disabled = true;
    button.textContent = "Arrêt après cette conversation…";
    return;
  }
  void listArchives().then(archives => {
    const chosen = pick(archives);
    if (chosen.length && confirm(ask(chosen.length) + "\n\n" + WINDOW_NOTE)) void runSession(kind, chosen, button);
  });
}

runButtons.check.addEventListener("click", () => startOrStop("check", runButtons.check, archives => archives,
  count => "Vérifier si " + (count > 1 ? count + " conversations ont" : "la conversation a") + " de nouveaux messages ? Rien n’est enregistré."));
runButtons.update.addEventListener("click", () => startOrStop("update", runButtons.update, archives => archives,
  count => "Mettre à jour " + plural(count, "conversation") + " ? Comptez quelques secondes par conversation."));
runButtons.behind.addEventListener("click", () => startOrStop("update", runButtons.behind, archives => archives.filter(item => behind.has(item.key)),
  count => "Mettre à jour " + plural(count, "conversation") + (count > 1 ? " qui ont" : " qui a") + " du nouveau ?"));

function showRefresh(item: HTMLElement): void {
  const line = refreshLines.get(item.dataset.key ?? "");
  const text = item.querySelector<HTMLElement>(".refresh-status")!;
  text.hidden = !line;
  text.textContent = line?.text ?? "";
  text.classList.toggle("failed", Boolean(line?.failed));
  text.classList.toggle("running", Boolean(line?.running));
  text.classList.toggle("behind", Boolean(line?.behind));
  const button = item.querySelector<HTMLButtonElement>(".refresh")!;
  button.disabled = Boolean(session);
  button.classList.toggle("wanted", behind.has(item.dataset.key ?? ""));
}

function showRunButtons(): void {
  const labels = { check: "Vérifier les nouveaux messages", update: "Tout mettre à jour", behind: "Mettre à jour celles qui ont du nouveau (" + behind.size + ")" };
  for (const [name, button] of Object.entries(runButtons) as [keyof typeof runButtons, HTMLButtonElement][]) {
    if (button.dataset.running) continue;
    button.textContent = labels[name];
    button.disabled = Boolean(session);
  }
  runButtons.behind.hidden = !behind.size;
}

async function runSession(kind: Run, archives: ArchiveSummary[], button?: HTMLButtonElement): Promise<void> {
  if (session) return;
  const current = session = new RefreshSession();
  if (button) {
    button.dataset.running = "true";
    button.textContent = kind === "check" ? "Arrêter la vérification" : "Arrêter la mise à jour";
  }
  showRunButtons();
  if (button) button.disabled = false;
  list.querySelectorAll<HTMLElement>(".archive").forEach(showRefresh);
  let done = 0;
  let changed = 0;
  let failed = 0;
  try {
    for (const [position, summary] of archives.entries()) {
      const prefix = archives.length > 1 ? position + 1 + "/" + archives.length + " · " : "";
      const show = (line: Line) => {
        refreshLines.set(summary.key, line);
        const item = list.querySelector<HTMLElement>(`.archive[data-key="${CSS.escape(summary.key)}"]`);
        if (item) showRefresh(item);
        status.textContent = prefix + "« " + summary.title + " » : " + line.text;
      };
      show({ text: "En attente…", running: true });
      const progress = (text: string) => show({ text, running: true });
      if (kind === "check") {
        const outcome = await current.check(summary, progress);
        if (outcome.status === "stopped") { refreshLines.delete(summary.key); break; }
        done++;
        if (outcome.status === "failed") failed++;
        const isBehind = outcome.status === "checked" && outcome.unarchived > 0;
        if (isBehind) { changed++; behind.add(summary.key); } else behind.delete(summary.key);
        show({ text: checkText(outcome), failed: outcome.status === "failed", behind: isBehind });
      } else {
        const outcome = await current.refresh(summary, progress);
        if (outcome.status === "stopped") { refreshLines.delete(summary.key); break; }
        done++;
        if (outcome.status === "failed") failed++;
        else {
          behind.delete(summary.key);
          if (outcome.update.added + outcome.update.edited + outcome.update.superseded) changed++;
        }
        show({ text: refreshText(outcome), failed: outcome.status === "failed" });
      }
    }
  } finally {
    await current.close();
    session = undefined;
    if (button) delete button.dataset.running;
    showRunButtons();
    if (button) {
      status.textContent = (kind === "check" ? "Vérification terminée : " : "Mise à jour terminée : ") +
        plural(done, "conversation") + " sur " + archives.length +
        (changed ? ", " + changed + (kind === "check" ? " à mettre à jour" : " avec du nouveau") : kind === "check" && done ? ", aucune n’a de nouveau message" : "") +
        (failed ? ", " + plural(failed, "échec") : "") + ".";
    }
    await renderList();
  }
}

async function remove(summary: ArchiveSummary): Promise<void> {
  const question = "Supprimer définitivement l’archive « " + summary.title + " » (" + formatBytes(summary.sizeBytes) + ") ?\n\n" +
    "Sa copie dans le dossier de sauvegarde sera retirée aussi. La conversation d’origine n’est pas touchée.";
  if (!confirm(question)) return;
  try {
    await removeArchive(summary.key);
    await backgroundSync();
    confirmation("Archive « " + summary.title + " » supprimée.");
  } catch (error) {
    status.textContent = "Suppression impossible : " + (error instanceof Error ? error.message : String(error));
  }
  await renderList();
}

async function load(key: string): Promise<{ archive: StoredArchive; files: Map<string, StoredFile> }> {
  const [archive, files] = await Promise.all([readArchive(key), readFiles(key)]);
  if (!archive) throw new Error("Cette archive n’existe plus.");
  return { archive, files };
}

/** The archive's stored files, each under the path its attachment records. */
function assets(archive: StoredArchive, files: Map<string, StoredFile>): Asset[] {
  return archive.attachments.flatMap(item => {
    const file = files.get(item.id);
    return file && item.localPath ? [{ path: item.localPath, data: new Uint8Array(file.bytes) }] : [];
  });
}

/** A copy whose attachments point at `url(file)` instead of their path inside the ZIP. */
function relinked(archive: StoredArchive, files: Map<string, StoredFile>, url: (file: StoredFile) => string): StoredArchive {
  const copy = structuredClone(archive);
  for (const item of copy.attachments) {
    const file = files.get(item.id);
    if (file && item.localPath) item.localPath = url(file);
  }
  return copy;
}

async function runExport(key: string, format: Format, button: HTMLButtonElement): Promise<void> {
  button.disabled = true;
  const label = button.textContent;
  button.textContent = "Préparation…";
  try {
    const { archive, files } = await load(key);
    const base = archiveBaseName(new Date(archive.updatedAt), archive.provider, archive.conversation.title);
    if (format === "zip") save(base + ".zip", "application/zip", await exportZip(archive, base, true, assets(archive, files)));
    if (format === "markdown") save(base + ".md", "text/markdown", exportMarkdown(archive));
    if (format === "json") save(base + ".json", "application/json", exportJson(archive));
    if (format === "html") {
      // One self-contained file: images travel inside it as data URLs.
      const page = offlineHtml(relinked(archive, files, file => "data:" + file.mime + ";base64," + bytesToBase64(new Uint8Array(file.bytes))));
      save(base + ".html", "text/html", page);
    }
  } catch (error) {
    status.textContent = "Export impossible : " + (error instanceof Error ? error.message : String(error));
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

async function openReader(key: string, query = "", messageId = ""): Promise<void> {
  closeReader();
  byId("list-view").hidden = true;
  reader.hidden = false;
  const content = byId("reader-content");
  const root = content.shadowRoot ?? content.attachShadow({ mode: "open" });
  root.textContent = "Chargement…";
  try {
    const { archive, files } = await load(key);
    document.title = archive.conversation.title + " · Mes archives";
    byId("reader-title").textContent = providers[archive.provider] + " · " + formatDate(archive.updatedAt);
    const page = offlineHtml(relinked(archive, files, file => {
      const url = URL.createObjectURL(new Blob([file.bytes], { type: file.mime }));
      readerUrls.push(url);
      return url;
    }));
    // The archive's own page, isolated in a shadow root so its styles stay inside it.
    const parsed = new DOMParser().parseFromString(page, "text/html");
    root.replaceChildren(...Array.from(parsed.querySelectorAll("style, main"), node => document.importNode(node, true)));
    activateReader(root);
    const heading = root.querySelector<HTMLElement>(".heading h1");
    if (heading) {
      const text = document.createElement("span");
      text.textContent = heading.textContent;
      const rename = document.createElement("button");
      rename.type = "button";
      rename.className = "rename";
      rename.title = "Renommer";
      rename.setAttribute("aria-label", "Renommer");
      rename.innerHTML = pencil;
      heading.replaceChildren(text, rename);
      rename.addEventListener("click", () => renameInPlace(text, rename, key, text.textContent ?? "", title => {
        text.textContent = title;
        document.title = title + " · Mes archives";
      }));
    }
    reader.scrollIntoView?.();
    if (query) {
      // The reader's own search then highlights the words and steps through them.
      const field = root.querySelector<HTMLInputElement>('main input[type="search"]');
      if (field) {
        field.value = query;
        field.dispatchEvent(new Event("input"));
      }
    }
    const target = messageId ? root.getElementById(messageId) : null;
    if (target) {
      // Its results are listed in its sidebar: select the one the excerpt came from.
      for (const button of root.querySelectorAll<HTMLButtonElement>("main nav button")) {
        if (target.classList.contains("selected")) break;
        button.click();
      }
      if (!target.classList.contains("selected")) target.scrollIntoView?.({ block: "start" });
    }
    const actions = reader.querySelector(".reader-actions")!;
    const exporter = (byId("row") as HTMLTemplateElement).content.querySelector(".export")!.cloneNode(true) as HTMLElement;
    const button = exporter.querySelector("button")!;
    button.addEventListener("click", () => void runExport(key, exporter.querySelector("select")!.value as Format, button));
    actions.replaceChildren(exporter);
  } catch (error) {
    root.textContent = error instanceof Error ? error.message : String(error);
  }
}

function closeReader(): void {
  readerUrls.forEach(url => URL.revokeObjectURL(url));
  readerUrls = [];
  reader.hidden = true;
  byId("list-view").hidden = false;
  document.title = "Mes archives · Conversation Archivist";
}

function save(name: string, type: string, data: string | Uint8Array): void {
  const part = typeof data === "string" ? data : data.slice().buffer;
  const url = URL.createObjectURL(new Blob([part], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Élément manquant : ${id}`);
  return element;
}
