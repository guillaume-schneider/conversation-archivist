import "../../plugins/library-host";
import { isLocalApp, onLibraryChanged, sendExtensionMessage } from "../../platform/bridge";
import { answerName, engineRef, implicitEngines, isLocalUrl, relayEngine, type Engine } from "../../engines/engine";
import { listEngines } from "../../data/engines";
import { canAnswer, openEngine, prepareEngine, type EngineSession } from "./engines";
import { knownChoices } from "./site-models";
import { addEngineLink, drawEngineSearch, knownModels } from "./engine-search";
import { choiceLabel, drawWho, engineGroup, engineIcon, engineTone, recentChoices, rememberRecent, type SiteMenu, type WhoChoice, type WhoPreview } from "./who-answers";
import { costOf, monthOf, usageOf } from "../../data/engine-usage";
import { catchUpMessage, CATCH_UP_LIMIT, conversationLine, HELD, lastEngineId, newHeldConversation, siteThread, storedFilesForMedia, unseen, withExchange } from "../../data/held-conversations";
import { createMediaPicker } from "./media-picker";
import { attachmentsSummary, fileExtension, formatMediaSize, mediaDataUrl, mediaMeta, type MediaAttachment } from "../../shared/media-attachments";
import { CONSULTATIONS_FILE, serializeConsultations } from "../../sync/consultations";
import { readerControls } from "../export/reader-runtime";
import liveMotion from "./live-motion.css?raw";
import "./library.css";
import "./toolbar-menu.css";
import "./list-polish.css";
import "./reader-bar.css";
import "./panel-resize.css";
import { attachPanelResize } from "./panel-resize";
import { renderAgentSettings } from "./agent-settings";
import { renderEngineSettings } from "./engine-settings";
import { renderPluginSettings } from "./plugin-settings";
import { renderReviewSettings } from "./review-settings";
import { hydratePlugins } from "../../data/plugins";
import { mirrorStatusToToasts, showToast } from "./toast";
import { settingRow, settingSwitch } from "./settings-rows";
import { openConsultations, type ConsultationStart } from "./consultation-dialog";
import { consultationRow, openOnRow, groupMatches, libraryItems, type Group } from "./consultation-list";
import { analysisRecords, analysisThreads, listAnalyses, readAnalysis, type Analysis } from "../../data/analyses";
import { serializeAnalyses } from "../../sync/analyses";
import { analystEnabled, closeReaderAnalyst, openReaderAnalyst } from "./reader-analyst";
import { cutQuestion, planSummary, plannedSend, tokenCount as countTokens } from "./memory-send";
import { siteOwnContext, talkContext } from "./talk-context";
import { withBlocks, type ContextView } from "./engine-context";
import { closeMemoryPanel, drawMemory, memoryPanelOpen, openMemoryPanel, type MemoryPanelContext } from "./memory-panel";
import { memoryExtras, reviewAfterAnswer, splitDraft, type MemoryReviewContext } from "./memory-review";
import { analystMemorySection, reviewAnalystAfterAnswer, type AnalystMemoryContext } from "./analyst-memory";
import type { AnalystDialog } from "./analyst-panel";
import { openProposals } from "../../data/memory";
import { ANALYST_BACKUP, analystInBackups, sourceKeys, listConsultations, updateConsultation, type Consultation } from "./consultations";
import { archiveBaseName, safeFilename } from "../export/filename";
import { activateReader, activateContent } from "../export/reader";
import { evaluateDilExpression } from "../../render/chatgpt/dil-expression";
import { exportJson } from "../export/json-exporter";
import { exportMarkdown } from "../export/markdown-exporter";
import { estimateTokens, exportForAi, exportManyForAi, providerNames } from "../export/ai-exporter";
import { excerptFilenameSuffix, excerptLabel, sliceArchive } from "../export/partial-export";
import { attachExportPicker } from "./export-picker";
import { folioForAi, folioMarkdown, folioSections } from "../export/folio-exporter";
import { offlineHtml, type Asset } from "../export/offline-assets";
import { exportZip, textEntry, writeStoredZip, zipEntries, type ZipEntry } from "../export/zip-exporter";
import { formatBytes, formatDate, plural } from "../../shared/format";
import { providerIcon } from "../../shared/provider-icons";
import type { ArchiveSummary, StoredArchive } from "../../data/schema";
import { followTheme, saveTheme, savedTheme, themeLabels, type Theme } from "../../shared/theme";
import { applyTranslations, followLanguage, observeTranslations, saveLanguage, savedLanguage, type LanguagePref } from "../../shared/i18n";
import { bytesToBase64 } from "../../shared/utils";
import {
  chooseFolder, folderState, forgetFolder, importFiles, importFolder, importZip, removeArchive,
  type FolderState, type ImportReport, type SyncReport
} from "../../sync/folder";
import { syncBackup } from "../../sync/backup";
import { CHATGPT_REFERENCE, indexReference, verifyArchive } from "../../data/chatgpt-repair";
import { updateArchive } from "../../data/store";
import { placeKindOf, setPlaceIcon } from "./place-icons";
import { remoteBase, setRemoteBase } from "../../sync/base";
import { driveSignedIn, driveToken, forgetDrive, GOOGLE_CLIENT_ID } from "../../sync/gdrive";
import { lastSync, setSyncPrefs, syncPrefs, type SyncPrefs } from "../../sync/sync-settings";
import { cancelSync, onSyncProgress, type SyncProgress } from "../../sync/sync-progress";
import { browseFolder, centralFailure, centralPaused, centralPlaces, connectCentral, connectHost, HOST_PLACES, moveCentral, pauseCentral, type CentralPlace } from "../../sync/central";
import {
  colorLabels, createFolder, deleteFolder, editFolder, folderColors, folderOf, listFolders, moveArchive, serializeFolders,
  type ArchiveFolder, type FolderColor
} from "../../data/folders";
import { canRefreshArchive, checkText, held, RefreshSession, refreshText } from "./refresh";
import { liveResponse, markArchived } from "./live-writer";
import { sortSummaries, type ListPrefs } from "./list-prefs";
import { initListPrefsUi } from "./list-prefs-ui";
import { freshRelaySession, hasRelayPlugin, isRelaySession, newConversationUrls, openRelaySession, relayProviders, type RelayOutcome, type RelayProgress, type RelaySession } from "./relay";
import type { RelayChoices } from "../../plugins/contracts";
import { readerStyles } from "../export/reader-styles";
import replyBoxStyles from "./reply-box.css?raw";
import relayStyles from "./relay.css?raw";
import whoStyles from "./who-answers.css?raw";
import searchStyles from "./engine-search.css?raw";
import mediaPickerStyles from "./media-picker.css?raw";
import { endBrins, flashBrin, prepareReader, setPassageActions, showBrins, type PassagePart } from "./brin-reader";
import { setUpPicker } from "./brin-picker";
import { openGather } from "./gather-dialog";
import { folioEntry, keepComposed, renderFolios } from "./folio-view";
import { listFolios, type SavedFolio } from "../../data/folios";
import { renderKnowledgeHome } from "./knowledge-home";
import { renderKnowledgeMap } from "./knowledge-map";
import { filsOf, listFils, type Fil } from "../../data/fils";
import { inFolder, isFilFilter, renderFils } from "./fil-view";
import { openFilProposals } from "./fil-proposals-dialog";
import { brinCountText, brinItem, cleanLabel, collectBrins, filterBrins, labelBar, type BrinRow } from "./brin-list";
import { EMPTY_FILTERS, filterListItems, filtersFromParams, hasActiveFilters, renderListFilters, summaryBadge, toggleSourceFilter, writeFiltersToParams, type ListFilters } from "./list-filters";
import { groupListNodes } from "./list-groups";
import { openIntegrityDialog } from "./integrity-dialog";
import { searchArchive, searchTerms, type ArchiveMatch } from "../../data/search";
import { getSetting, getSummary, setSetting, listArchives, putFile, readArchive, readFiles, refreshCache, renameArchive, saveArchive, type StoredFile } from "../../data/store";
import { refreshDerived } from "../../render/derived";
import { RENDER_VERSION } from "../../render/version";
import { cleanTag, deleteTag, hasTag, MAX_TAGS, renameTag, sameTag, setConsultationTags, setTags, tagCounts } from "../../data/tags";


/** The list's renders: one started after another makes the earlier one stop, so that slower reads never show older data over newer. Declared first: the page renders as it loads. */
let listRender = 0;

type Format = "zip" | "markdown" | "ai" | "ai-copy" | "html" | "json";

const providers = providerNames;
const list = byId("archives");
/** What each row of the list shows (« Paramètres », list-prefs-ui.ts). */
const listPrefsUi = initListPrefsUi(byId, list, () => void renderList());
const shownPrefs = (): ListPrefs => listPrefsUi.get();
/** Active filters under the list search bar (list-filters.ts). */
let activeFilters: ListFilters = { ...EMPTY_FILTERS };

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
followLanguage();
const languageSelect = document.getElementById("app-language") as HTMLSelectElement | null;
if (languageSelect) {
  languageSelect.value = savedLanguage();
  languageSelect.addEventListener("change", () => {
    const pref = languageSelect.value as LanguagePref;
    saveLanguage(pref);
    const label = pref === "en" ? "Langue : English." : pref === "auto" ? "Langue : Automatique." : "Langue : Français.";
    showToast(label, { tone: "ok" });
  });
}
themeButton.addEventListener("click", () => {
  const next = themeOrder[(themeOrder.indexOf(savedTheme()) + 1) % themeOrder.length]!;
  saveTheme(next);
  showTheme(next);
});
const status = byId("status");
const analystPreference = byId("consultation-analyst-enabled") as HTMLInputElement;
const analystBackup = byId(ANALYST_BACKUP) as HTMLInputElement;
const settingsView = byId("settings-view");
const settingsStatus = byId("settings-status");
mirrorStatusToToasts(status);
mirrorStatusToToasts(settingsStatus);
const syncAuto = byId("sync-auto") as HTMLInputElement;
const syncEvery = byId("sync-every") as HTMLSelectElement;

/** Shows a confirmation that goes away by itself, unless another message took its place. */
function confirmation(text: string, error = false): void {
  status.dataset.toastTone = error ? "error" : "ok";
  status.textContent = text;
  if (!error) setTimeout(() => { if (status.textContent === text) status.textContent = ""; }, 4000);
}
const reader = byId("reader");
attachPanelResize(reader);
let readerUrls: string[] = [];
/* « Répondre » in the reader: see sendRelay. */
let relay: RelaySession | undefined;
/** The models the site offered to the current session, read from its menu once. */
let modelCache: ({ session: RelaySession } & RelayChoices) | undefined;
/**
 * The engines a new conversation can start with, read again at each page change (« Paramètres →
 * Moteurs » may have changed them), and the model and power the chosen one sets: applied on the
 * site before the first message, unless chosen by hand in the model menu meanwhile.
 */
let engineList: Engine[] = implicitEngines();
let composerSetup: { session: RelaySession; engineId: string; model?: string; power?: string } | undefined;
/** A relay opens its conversation on its site; another engine (a local model) has it held here. */
const composable = () => engineList.filter(engine => engine.kind === "relay" ? !!engine.site && relayProviders.has(engine.site) : canAnswer(engine));
/**
 * The engines that can answer in a conversation held here: all of them. A site answers in a
 * conversation of its own on the site, given back what it has not seen (docs/moteurs.md, step 8).
 */
const talkEngines = composable;
/**
 * « Répondre » in a conversation held in Brinfolio (docs/moteurs.md, step 4): no site, no window.
 * The engine for the next message, chosen in the model menu, and the model it is asked for; the
 * archive's key once the first reply is kept. `session`: the reply under way.
 */
interface Talk {
  key: string | undefined;
  engineId: string;
  model?: string;
  /** A site's power, chosen in the menu: set on the site, and checked, before the message goes. */
  power?: string;
  /** « Pour ce message seulement »: the choice to go back to once the message is answered. */
  back?: WhoChoice;
  session?: EngineSession;
  /** A suite not yet started: the archived conversation it goes on from, and where. */
  origin?: StoredArchive;
  continues?: { key: string; messageId?: string };
  /** The person agreed, in this conversation, to send only its last messages to a moteur that cannot read it whole. */
  cutAgreed?: true;
  /** The blocks joined to the next message (« Contexte »), by id and as sent: gone once it is answered. */
  context?: { ids: string[]; blocks: { label: string; text: string }[] };
  /** Attached media ids excluded for this moteur on the next message. */
  excludedMedia?: string[];
}
let talk: Talk | undefined;
/** In a site's own conversation: the blocks joined to the next message there (« Contexte »). */
let siteJoined: { session: RelaySession; ids: string[]; blocks: { label: string; text: string }[] } | undefined;
/** In a site's own conversation: attached media ids excluded for the next message there (« Contexte »). */
let siteExcludedMedia: { session: RelaySession; ids: string[] } | undefined;
/** The blocks chosen in a « Contexte », as read: kept by id and as sent, or none. */
function chosenBlocks(view: ContextView | undefined, ids: string[] | undefined): { ids: string[]; blocks: { label: string; text: string }[] } | undefined {
  const found = (ids ?? []).flatMap(id => (view?.offers ?? []).filter(offer => offer.id === id));
  return found.length ? { ids: found.map(offer => offer.id), blocks: found.map(({ label, text }) => ({ label, text })) } : undefined;
}
/** The captured conversation « Répondre » answers in: a suite with another engine can go on from it. */
let relayOrigin: StoredArchive | undefined;
/** A site's window left open after a message to it failed, in a conversation held here: to see why. */
let talkWindow: RelaySession | undefined;
function closeTalkWindow(): void {
  void talkWindow?.end();
  talkWindow = undefined;
}
/** Replies of held conversations under way, the reader left or not: leaving the page stops them. */
const talking = new Set<Talk>();
/** In the address: a site's own relay by the site (as before engines), another engine by its id. */
const engineParam = (engine: Engine) => engine.id === "relay:" + engine.site ? engine.site! : engine.id;
const engineFrom = (value: string | null) => value ? composable().find(engine => engineParam(engine) === value || engine.id === value) : undefined;
/** The new conversation's filing choices, on its page until the first message. */
/** The voices of the first question's page; two or more make a consultation (see openComposer). */
let composePicks: Pick[] = [];
/** The moteurs asked together last, for « + Nouvelle consultation » to offer them again. */
const LAST_PICKS = "archivist.compose.picks";
/** A consultation asked from that page, sent as its page opens. */
let pendingConsultation: ConsultationStart | undefined;
let composeControls: { folder: HTMLSelectElement; tag: HTMLInputElement } | undefined;
/** « Répondre » is optional: folded to a button unless the person opened it last time. */
const RELAY_OPEN = "archivist.relay.open";
/** Unfolded or folded in the conversation shown (undefined: as by default). */
let relayExpanded: boolean | undefined;
const relayForm = byId("relay") as HTMLFormElement;
const relayText = byId("relay-text") as HTMLTextAreaElement;
const relayMedia = createMediaPicker({
  box: relayForm.querySelector<HTMLElement>(".relay-box")!,
  textarea: relayText,
  tools: relayForm.querySelector<HTMLElement>(".relay-tools")!,
  insertBefore: relayForm.querySelector("#relay-send"),
  onError: message => showRelayState(message, { failed: true })
});
/** The folder of the archive the relay answers in; for a new conversation, the one chosen on its page. */
let relayFolder = "";
const brinPicker = setUpPicker(byId("relay-brins-open") as HTMLButtonElement, byId("relay-brins"), relayText, {
  folder: () => composeControls?.folder.value ?? relayFolder,
  folderName: id => folders.find(folder => folder.id === id)?.name
});
const relayStatus = byId("relay-status");

/** The list's address (its folder), to come back to from the reader. */
let listAddress = "";
let consultationPage: AbortController | undefined;
function openIntegrityFor(targets: ArchiveSummary[]): void {
  void openIntegrityDialog(byId("integrity-dialog") as HTMLDialogElement, {
    summaries: targets,
    readArchive,
    saveArchive,
    onRepaired: async count => {
      if (!count) return;
      searchCache.clear();
      await renderList();
      void backgroundSync();
      status.textContent = count + (count > 1 ? " archives réparées depuis le site." : " archive réparée depuis le site.");
    }
  });
}

byId("check-integrity").addEventListener("click", () => {
  openIntegrityFor(shownSummaries.length ? shownSummaries : allArchives);
});

byId("back").addEventListener("click", () => {
  history.pushState(null, "", location.pathname + listAddress);
  void route();
});
addEventListener("popstate", () => void route());
const search = byId("search") as HTMLInputElement;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
search.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => void renderList(), 150);
});
const filterWrap = byId("filter-wrap");
const filterToggle = byId("filter-toggle") as HTMLButtonElement;
const filterBadge = byId("filter-badge");
const filterPopover = byId("filter-popover");
const activeFiltersBar = byId("active-filters");
function setFilterPopoverOpen(open: boolean): void {
  filterPopover.hidden = !open;
  filterToggle.setAttribute("aria-expanded", String(open));
}
function setActiveFilters(next: ListFilters): void {
  activeFilters = next;
  if (!byId("list-view").hidden && !shownView()) {
    const params = new URLSearchParams(location.search);
    writeFiltersToParams(params, activeFilters);
    const address = params.size ? "?" + params.toString() : location.pathname;
    history.replaceState(null, "", address);
  }
  void renderList();
}
filterToggle.addEventListener("click", () => setFilterPopoverOpen(filterPopover.hidden));
document.addEventListener("click", event => {
  if (!filterPopover.hidden && !filterWrap.contains(event.target as Node)) setFilterPopoverOpen(false);
});
document.addEventListener("keydown", event => {
  if (event.key !== "Escape" || filterPopover.hidden) return;
  event.stopImmediatePropagation();
  setFilterPopoverOpen(false);
  filterToggle.focus();
});
document.addEventListener("keydown", event => {
  if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
  if (byId("list-view").hidden || !reader.hidden || !settingsView.hidden) return;
  if (document.querySelector("dialog[open]")) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest("input, textarea, select, [contenteditable]")) return;
  if (search.hidden) return;
  event.preventDefault();
  search.focus();
  search.select();
});
let titleBeforeNotice = "";
function notifyReplyInTabTitle(): void {
  if (!document.hidden) return;
  if (!titleBeforeNotice) titleBeforeNotice = document.title;
  if (!document.title.startsWith("● ")) document.title = "● Réponse reçue · " + titleBeforeNotice;
}
function clearTabTitleNotice(): void {
  if (!titleBeforeNotice) return;
  if (document.title.startsWith("● ")) document.title = titleBeforeNotice;
  titleBeforeNotice = "";
}
// Archives change while this page is open whenever a conversation is updated from the popup.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) clearTabTitleNotice();
  if (!document.hidden && reader.hidden) void renderList().then(() => backgroundSync());
});
void route().then(() => backgroundSync()).then(() => refreshAllDerived());

/**
 * Brings the rendering kept with each archive up to date after RENDER_VERSION changed
 * (render/derived.ts), one archive at a time while the page is idle: search and the AI format
 * read it. What is shown does not wait for it: it is rendered again as it is opened.
 */
async function refreshAllDerived(): Promise<void> {
  const idle = () => new Promise<void>(resolve => typeof requestIdleCallback === "function" ? requestIdleCallback(() => resolve(), { timeout: 2000 }) : setTimeout(resolve, 50));
  const stale = (await listArchives().catch(() => [])).filter(summary => summary.render !== RENDER_VERSION);
  for (const summary of stale) {
    await idle();
    await refreshCache(summary.key, refreshDerived).catch(() => undefined);
  }
}
// Archived from a conversation, or received from another browser: the list follows.
let localChangeSyncing = false;
let lastLocalChangeSyncAt = 0;
onLibraryChanged(() => {
  if (!reader.hidden) return;
  if (isLocalApp()) {
    if (localChangeSyncing || Date.now() - lastLocalChangeSyncAt < 3000) return;
    localChangeSyncing = true;
    void syncBackup(false)
      .then(renderList)
      .then(renderBackup)
      .finally(() => {
        localChangeSyncing = false;
        lastLocalChangeSyncAt = Date.now();
      });
  } else {
    void renderList().then(renderBackup);
  }
});

// « Changer de base »: every place the archives can be copied to, in one window.
const baseDialog = byId("base-dialog") as HTMLDialogElement;
byId("change-base").addEventListener("click", () => {
  if (typeof baseDialog.showModal === "function") baseDialog.showModal();
  else baseDialog.open = true;
  void renderCentralPlaces();
  void renderDriveOption();
});
function closeBaseDialog(): void {
  if (typeof baseDialog.close === "function") baseDialog.close();
  else baseDialog.open = false;
}
byId("base-close").addEventListener("click", () => closeBaseDialog());
baseDialog.addEventListener("click", event => {
  if (event.target === baseDialog) closeBaseDialog(); // The backdrop.
});

/** A folder of this browser's own: asked first, while the click still allows the picker. */
byId("backup-choose").addEventListener("click", () => void folderAction(async () => {
  const leaving = shownState?.state === "central";
  const report = await chooseFolder();
  await leaveRemote();
  await pauseCentral(true);
  closeBaseDialog();
  return syncMessage(report) + (leaving ? " La base centrale n’est plus utilisée par ce navigateur." : "") +
    " Si ce dossier contient déjà des sauvegardes, « Importer depuis le dossier » les restaure.";
}));
byId("backup-sync").addEventListener("click", () => void folderAction(async () => syncMessage(await syncBackup(true))));
byId("central-copy").addEventListener("click", () => {
  void navigator.clipboard.writeText(byId("central-command").textContent ?? "").then(() => { byId("central-copy").textContent = "Copiée"; });
});
byId("backup-import").addEventListener("click", () => void folderAction(async () => importMessage(await importFolder())));
// Windows' folder chooser; the folder chosen is used at once.
byId("central-browse").addEventListener("click", () => void (async () => {
  const host = await connectHost();
  let path = "";
  const browse = byId("central-browse") as HTMLButtonElement;
  browse.disabled = true;
  try {
    path = host ? await browseFolder(host) : "";
  } catch (error) {
    settingsStatus.textContent = error instanceof Error ? error.message : String(error);
  } finally {
    browse.disabled = false;
  }
  if (path) await moveCentralTo(path);
})());
byId("central-upgrade-copy").addEventListener("click", () => {
  void navigator.clipboard.writeText(installCommand()).then(() => { byId("central-upgrade-copy").textContent = "Copiée"; });
});
byId("central-other").addEventListener("submit", event => {
  event.preventDefault();
  void moveCentralTo((byId("central-path") as HTMLInputElement).value.trim());
});
const zipInput = byId("import-file") as HTMLInputElement;
const referenceInput = byId("repair-reference") as HTMLInputElement;
byId("repair-chatgpt").addEventListener("click", () => referenceInput.click());
referenceInput.addEventListener("change", () => {
  const file = referenceInput.files?.[0];
  referenceInput.value = "";
  if (!file) return;
  void folderAction(async () => {
    const index = indexReference(JSON.parse(await file.text()));
    await setSetting(CHATGPT_REFERENCE, index);
    const counts = { repaired: 0, unchanged: 0, unverified: 0 };
    const changed: string[] = [];
    for (const summary of await listArchives()) {
      if (summary.provider !== "chatgpt") continue;
      await updateArchive(summary.key, archive => {
        const result = verifyArchive(index, archive);
        counts[result]++;
        if (result === "repaired") changed.push(summary.key);
        return result === "repaired";
      });
    }
    const report = changed.length ? await syncBackup(false, changed) : undefined;
    await renderList();
    return `Vérification automatique activée pour les prochains enregistrements. Archives ChatGPT · Réparées : ${counts.repaired}. Ordre et appartenance vérifiés : ${counts.unchanged}. Non vérifiables : ${counts.unverified}.` +
      (report?.failures.length ? " " + syncMessage(report) : "");
  });
});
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
for (const link of ["open-settings", "sync-indicator", "space-settings"]) {
  byId(link).addEventListener("click", event => {
    event.preventDefault();
    // The indicator: straight to where the archives are copied.
    history.pushState(null, "", "?settings" + (link === "sync-indicator" ? "#sauvegarde" : ""));
    void route();
  });
}
syncAuto.addEventListener("change", () => void changeSyncPrefs({ auto: syncAuto.checked }));
syncEvery.addEventListener("change", () => void changeSyncPrefs({ every: Number(syncEvery.value) }));
// A sync under way, wherever it runs: its progress in the masthead and the settings, and « Annuler ».
let syncRunning = false;
let progressQuiet: ReturnType<typeof setTimeout> | undefined;
onSyncProgress(progress => showSyncProgress(progress));
for (const id of ["sync-cancel", "sync-stop"]) {
  byId(id).addEventListener("click", () => {
    cancelSync();
    for (const other of ["sync-cancel", "sync-stop"]) {
      const button = byId(other) as HTMLButtonElement;
      button.disabled = true;
      button.textContent = "Annulation…";
    }
  });
}

function showSyncProgress(progress: SyncProgress): void {
  syncRunning = !progress.finished;
  clearTimeout(progressQuiet);
  // A pass that stopped without a word (its document closed) does not stay shown.
  if (syncRunning) progressQuiet = setTimeout(() => showSyncProgress({ ...progress, finished: true }), 60_000);
  const text = "Synchronisation · " + progress.done + " / " + plural(progress.total, "conversation");
  byId("sync-running").hidden = !syncRunning;
  byId("sync-running-text").textContent = text;
  byId("sync-indicator").hidden = syncRunning;
  byId("sync-progress").hidden = !syncRunning;
  byId("sync-now").hidden = syncRunning;
  byId("sync-progress-text").textContent = text + " avec « " + progress.label + " »";
  const bar = byId("sync-bar") as HTMLProgressElement;
  bar.max = Math.max(1, progress.total);
  bar.value = progress.done;
  if (!syncRunning) {
    for (const id of ["sync-cancel", "sync-stop"]) {
      const button = byId(id) as HTMLButtonElement;
      button.disabled = false;
      button.textContent = "Annuler";
    }
  }
}

byId("sync-now").addEventListener("click", () => void folderAction(async () => syncMessage(await syncBackup(true)) || "Rien à synchroniser : choisissez d’abord où copier les archives."));

async function changeSyncPrefs(change: Partial<SyncPrefs>): Promise<void> {
  const prefs = await setSyncPrefs(change);
  // The service worker sets the periodic sync to match.
  await sendExtensionMessage({ type: "ARCHIVIST_SYNC_SCHEDULE" });
  settingsStatus.textContent = prefs.auto
    ? "Synchronisation automatique, toutes les " + intervalLabel(prefs.every) + "."
    : "Synchronisation automatique désactivée.";
  await renderBackup();
}

function intervalLabel(minutes: number): string {
  return minutes === 60 ? "heures" : minutes % 60 === 0 ? minutes / 60 + " heures" : minutes + " minutes";
}

/** « il y a 5 min », for the last sync. */
function since(iso: string): string {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "à l’instant";
  if (minutes < 60) return "il y a " + minutes + " min";
  if (minutes < 24 * 60) return "il y a " + Math.round(minutes / 60) + " h";
  return "le " + formatDate(iso);
}

/** The settings page: where the archives are copied, and how they are synced. */
for (const box of [analystPreference, analystBackup]) box.onchange = async () => {
  showAnalystOff();
  try { await setSetting(box.id, box.checked); }
  catch (error) { box.checked = !box.checked; showAnalystOff(); settingsStatus.textContent = String(error); }
};
/** The Analyste off: what depends on it, quieter. */
function showAnalystOff(): void {
  byId("pane-analyste").classList.toggle("analyst-off", !analystPreference.checked);
}

/** The settings' sections, one shown at a time; the address says which (?settings#sauvegarde). */
const SETTINGS_PANES = ["moteurs", "sauvegarde", "analyste", "affichage", "plugins"] as const;
type SettingsPane = typeof SETTINGS_PANES[number];
const LAST_PANE = "archivist.settings.pane";
function paneNamed(name: string | null | undefined): SettingsPane | undefined {
  return SETTINGS_PANES.find(each => each === name);
}
function showPane(name: SettingsPane): void {
  for (const pane of settingsView.querySelectorAll<HTMLElement>(".settings-pane")) pane.hidden = pane.dataset.pane !== name;
  for (const link of settingsView.querySelectorAll<HTMLAnchorElement>(".settings-nav a")) {
    if (link.dataset.pane === name) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  try { localStorage.setItem(LAST_PANE, name); } catch { /* kept for this visit only */ }
}
for (const link of settingsView.querySelectorAll<HTMLAnchorElement>(".settings-nav a")) {
  link.addEventListener("click", event => {
    const name = paneNamed(link.dataset.pane);
    if (!name) return;
    event.preventDefault();
    history.replaceState(history.state, "", "?settings#" + name);
    showPane(name);
  });
}
async function openSettings(): Promise<void> {
  endRelay();
  closeReader();
  byId("list-view").hidden = true;
  settingsView.hidden = false;
  let stored: string | null = null;
  try { stored = localStorage.getItem(LAST_PANE); } catch { /* none kept */ }
  showPane(paneNamed(location.hash.slice(1)) ?? paneNamed(stored) ?? "moteurs");
  analystPreference.checked = await getSetting(analystPreference.id) !== false;
  showAnalystOff();
  analystBackup.checked = await analystInBackups();
  document.title = "Paramètres · Mes archives";
  showSpace("parametres");
  settingsStatus.textContent = "";
  void renderEngineSettings(byId("engine-settings"));
  void renderPluginSettings(byId("plugin-settings"), () => {
    void listEngines().then(list => { engineList = list; }).catch(() => {});
    void renderEngineSettings(byId("engine-settings"));
    showRunButtons();
  });
  void renderReviewSettings(byId("review-settings"));
  void renderAgentSettings({ view: byId("pane-sauvegarde"), installCommand, changed: renderList });
  await renderBackup();
}

async function importMessage(report: ImportReport): Promise<string> {
  await renderList();
  return [
    report.imported ? plural(report.imported, "archive") + " restaurée" + (report.imported > 1 ? "s" : "") + "." : "Aucune archive à restaurer.",
    report.skipped ? plural(report.skipped, "archive") + " déjà à jour dans l’extension." : "",
    ...report.failures.map(item => "Échec : " + item)
  ].filter(Boolean).join(" ");
}
/** Out of Google Drive, if it was the base: signed out here, the files stay in Drive. */
async function leaveRemote(): Promise<void> {
  if (!(await remoteBase())) return;
  await setRemoteBase(undefined);
  await forgetDrive();
}

byId("base-gdrive").addEventListener("click", () => void folderAction(async () => {
  if (!GOOGLE_CLIENT_ID) return "La connexion à Google Drive n’est pas encore disponible dans cette version de l’extension.";
  const again = await remoteBase() === "gdrive";
  if (again && await driveSignedIn()) return "Google Drive est déjà la base de ce navigateur.";
  // Google's window first: nothing changes if it is closed.
  await driveToken("interactive");
  await setRemoteBase("gdrive");
  closeBaseDialog();
  settingsStatus.textContent = "Google Drive connecté : vos archives y sont copiées…";
  const report = await syncBackup(true);
  await renderList();
  return (again ? "Reconnecté à Google Drive. " : "Base : Google Drive. ") + syncMessage(report);
}));
/** The Google Drive option: to sign in to, in use, or to sign in to again. */
async function renderDriveOption(): Promise<void> {
  const [remote, signedIn] = await Promise.all([remoteBase(), driveSignedIn()]);
  const available = Boolean(GOOGLE_CLIENT_ID);
  const button = byId("base-gdrive") as HTMLButtonElement;
  const current = remote === "gdrive";
  setPlaceIcon(button, "gdrive");
  button.setAttribute("aria-pressed", String(current));
  const name = button.querySelector(".place-name")!;
  name.textContent = "Google Drive";
  if (current) {
    const mark = document.createElement("span");
    mark.className = "place-current";
    mark.textContent = "Actuelle";
    name.append(mark);
  }
  button.disabled = !available;
  button.querySelector(".place-path")!.textContent = !available ? "Pas encore disponible dans cette version de l’extension."
    : current && !signedIn ? "Connexion à refaire : cliquez pour vous reconnecter."
    : current ? "Connecté · Mon Drive › Conversation Archivist"
    : "Se connecter avec votre compte Google : un dossier « Conversation Archivist » dans votre Drive.";
}

byId("backup-forget").addEventListener("click", () => void folderAction(async () => {
  const state = await folderState().catch(() => undefined);
  if (!state || state.state === "none" || state.state === "unsupported") {
    closeBaseDialog();
    return "Aucune copie n’est configurée.";
  }
  const central = state.state === "central";
  const drive = central && state.service === "gdrive";
  if (!await askUser({
    title: drive ? "Ne plus utiliser Google Drive dans ce navigateur ?" : central ? "Ne plus utiliser la base centrale dans ce navigateur ?" : "Ne plus copier les archives dans ce dossier ?",
    text: ["Vos archives restent dans l’extension, et les fichiers déjà écrits restent " + (drive ? "dans Drive." : "sur le disque.")],
    ok: drive ? "Ne plus utiliser Drive" : central ? "Ne plus utiliser la base" : "Ne plus copier"
  })) return "";
  await leaveRemote();
  await pauseCentral(true);
  await forgetFolder();
  closeBaseDialog();
  return drive ? "Google Drive quitté : vos archives ne sont plus que dans l’extension. Elles restent dans Drive."
    : central ? "Base centrale quittée : vos archives ne sont plus que dans l’extension. Elle reste sur le disque." : "Dossier oublié. Ses fichiers sont toujours sur le disque.";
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
  const buttons = document.querySelectorAll<HTMLButtonElement>("#settings-view button:not(#sync-cancel), #base-dialog button, .toolbar button");
  buttons.forEach(button => { button.disabled = true; });
  try {
    const message = await action();
    if (message) (settingsView.hidden ? status : settingsStatus).textContent = message;
  } catch (error) {
    // Closing the folder picker is not an error.
    if (!(error instanceof DOMException && error.name === "AbortError")) {
      (settingsView.hidden ? status : settingsStatus).textContent = error instanceof Error ? error.message : String(error);
    }
  } finally {
    buttons.forEach(button => { button.disabled = false; });
    await renderBackup(); // Also disables « Choisir un dossier » again where folders are unavailable.
  }
}

function syncMessage(report: SyncReport): string {
  if (!report.folder) return "";
  if (report.cancelled) {
    const copied = (report.written ?? 0) + (report.pulled ?? 0);
    return "Synchronisation annulée" + (copied ? " après " + plural(copied, "archive") : "") + " : le reste viendra à la prochaine synchronisation.";
  }
  if (!report.done && !report.failures.length) return "Accès au dossier « " + report.folder + " » refusé.";
  const count = (n: number | undefined, one: string, many: string) => n ? n + " " + (n > 1 ? many : one) : "";
  const changes = [
    count(report.written, "archive copiée", "archives copiées"),
    count(report.pulled, "archive reçue d’un autre navigateur", "archives reçues d’autres navigateurs"),
    count(report.removed, "archive retirée", "archives retirées"),
    count(report.deletedHere, "archive supprimée ailleurs", "archives supprimées ailleurs"),
    count(report.restored, "archive manquante remise dans la base", "archives manquantes remises dans la base")
  ].filter(Boolean);
  return [
    "Dossier « " + report.folder + " » " + (changes.length ? ": " + changes.join(", ") + "." : "déjà à jour."),
    ...report.failures.map(item => "Échec : " + item)
  ].join(" ");
}

const stateLabels = {
  central: "Connectée", unsupported: "Indisponible", none: "Non configuré", disconnected: "Accès à redonner", ready: "À jour", pending: "En attente"
};

/** The state the settings show, for a click that cannot wait to ask again. */
let shownState: FolderState | undefined;

async function renderBackup(): Promise<void> {
  const state = await folderState().catch((): FolderState => ({ state: "unsupported" }));
  shownState = state;
  const central = state.state === "central";
  const connected = central || state.state === "ready" || state.state === "disconnected";
  const downloads = "via" in state && state.via === "downloads";
  const pendingCount = "pending" in state ? state.pending : 0;
  const section = byId("backup");
  section.hidden = false;

  // The window's options: the one in use is pressed.
  const choose = byId("backup-choose") as HTMLButtonElement;
  const own = !central && connected;
  choose.disabled = state.state === "unsupported" || (downloads && own);
  choose.setAttribute("aria-pressed", String(own));
  choose.querySelector(".place-name")!.textContent = downloads ? "Téléchargements" : own ? "Dossier de sauvegarde · changer de dossier" : "Dossier de sauvegarde";
  choose.querySelector(".place-path")!.textContent = state.state === "unsupported" ? backupStatus(state)
    : downloads ? "Téléchargements/Conversation Archivist, un sous-dossier par conversation."
    : own && "name" in state ? "« " + state.name + " »"
    : "Un dossier de votre choix sur cet ordinateur, mis à jour à chaque archivage.";
  setPlaceIcon(choose, downloads ? "downloads" : "folder");
  const forget = byId("backup-forget") as HTMLButtonElement;
  setPlaceIcon(forget, "none");
  forget.setAttribute("aria-pressed", String(!connected));
  byId("backup-import").hidden = !own || downloads;
  if (baseDialog.open) {
    void renderCentralPlaces();
    void renderDriveOption();
  }
  // Otherwise « Synchroniser maintenant », below, syncs.
  const drive = central && state.service === "gdrive";
  const signedOut = drive && state.signedIn === false;
  byId("backup-sync").hidden = state.state !== "disconnected" && !signedOut;
  byId("backup-sync").textContent = signedOut ? "Se reconnecter à Google Drive" : "Redonner l’accès et synchroniser";

  const shown = signedOut ? "disconnected" : (state.state === "ready" || central) && pendingCount ? "pending" : state.state;
  section.dataset.state = shown;
  byId("backup-title").firstChild!.textContent = drive ? "Google Drive " : central ? "Base centrale " : "Sauvegarde ";
  byId("backup-state").textContent = stateLabels[shown];
  byId("backup-status").textContent = backupStatus(state);
  renderCentralSetup((central && !drive) || Boolean(await connectHost()));
  await renderSync(state, shown);
}

/** The switch, the interval and the last sync in the settings; the indicator in the masthead. */
async function renderSync(state: FolderState, shown: keyof typeof stateLabels): Promise<void> {
  const [prefs, last] = await Promise.all([syncPrefs(), lastSync()]);
  const target = state.state === "central" || state.state === "ready" || state.state === "disconnected";
  syncAuto.checked = prefs.auto;
  syncEvery.value = String(prefs.every);
  byId("sync-auto-detail").hidden = !prefs.auto;
  byId("sync-manual-detail").hidden = prefs.auto;
  (byId("sync-now") as HTMLButtonElement).disabled = !target;
  const lastText = last ? "Dernière synchronisation " + since(last.at) +
    (last.cancelled ? ", annulée." : last.done ? "." : ", " + plural(last.failures, "échec") + ".") : "";
  byId("sync-last").textContent = !target
    ? "Choisissez d’abord où copier les archives, ci-dessus."
    : lastText || "Pas encore synchronisée.";

  const indicator = byId("sync-indicator");
  const pendingCount = "pending" in state ? state.pending : 0;
  const drive = state.state === "central" && state.service === "gdrive";
  const labels: Record<keyof typeof stateLabels, string> = {
    central: drive ? "Google Drive connecté" : "Base centrale connectée",
    ready: "Sauvegarde à jour",
    pending: (drive ? "Google Drive" : state.state === "central" ? "Base centrale" : "Sauvegarde") + " · " + pendingCount + " en attente",
    disconnected: drive ? "Google Drive : connexion à refaire" : "Sauvegarde : accès à redonner",
    none: "Archives non sauvegardées",
    unsupported: "Sauvegarde indisponible"
  };
  indicator.hidden = syncRunning;
  indicator.dataset.state = shown;
  setPlaceIcon(indicator, baseKind(state));
  indicator.querySelector(".sync-label")!.textContent = labels[shown] + (target && !prefs.auto ? " · manuelle" : "");
  indicator.title = [
    state.state === "central" || "name" in state ? "« " + (state as { name: string }).name + " »" : "",
    lastText,
    "Ouvrir les paramètres"
  ].filter(Boolean).join("\n");
}

function backupStatus(state: FolderState): string {
  const brave = "brave" in navigator;
  const pending = "pending" in state && state.pending ? " " + plural(state.pending, "modification") + " en attente." : "";
  const upToDate = "pending" in state && state.pending ? "copie en cours de mise à jour." + pending : "chaque conversation y a son sous-dossier, à jour.";
  switch (state.state) {
    case "central":
      if (state.service === "gdrive") {
        return state.signedIn === false
          ? "Google ne laisse plus l’extension écrire dans « " + state.name + " » sans une nouvelle connexion." + pending
          : "« " + state.name + " » : partagée par tous vos navigateurs et ordinateurs connectés à ce compte Google, un sous-dossier par conversation." + pending;
      }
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

const samePath = (a: string, b: string) => a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase();

let renderingPlaces: Promise<void> | undefined;

/** The folders the base can move to: Documents, and those of the cloud apps installed here. */
function renderCentralPlaces(): Promise<void> {
  renderingPlaces ??= drawCentralPlaces().finally(() => { renderingPlaces = undefined; });
  return renderingPlaces;
}

async function drawCentralPlaces(): Promise<void> {
  const list = byId("central-place-list");
  const note = byId("central-places-note");
  const other = byId("central-other");
  const upgrade = byId("central-upgrade");
  note.textContent = "";
  const [host, hostPaused, remote] = await Promise.all([connectHost(), centralPaused(), remoteBase()]);
  const paused = hostPaused || remote !== undefined;
  renderCentralSetup(Boolean(host));
  if (!host) {
    // Not installed: the places it would offer, to come once it is.
    list.replaceChildren();
    other.hidden = true;
    upgrade.hidden = true;
    return;
  }
  // Installed before it could move: one more run of the installer.
  upgrade.hidden = host.version >= HOST_PLACES;
  other.hidden = !upgrade.hidden;
  if (!upgrade.hidden) {
    byId("central-upgrade-command").textContent = installCommand();
    const item = document.createElement("li");
    item.append(placeButton({ kind: "folder", label: "Dossier actuel", path: host.root }, !paused, paused));
    list.replaceChildren(item);
    return;
  }
  (byId("central-path") as HTMLInputElement).value = host.root;
  let places: CentralPlace[];
  try {
    places = await centralPlaces(host);
    knownPlaces = places;
  } catch (error) {
    note.textContent = "Emplacements illisibles : " + (error instanceof Error ? error.message : String(error));
    return;
  }
  if (!places.some(place => samePath(place.path, host.root))) places.unshift({ kind: "folder", label: "Dossier actuel", path: host.root });
  list.replaceChildren(...places.map(place => {
    const item = document.createElement("li");
    item.append(placeButton(place, !paused && samePath(place.path, host.root), true));
    return item;
  }));
  if (!places.some(place => place.kind !== "documents" && place.kind !== "folder")) {
    note.textContent = "Aucune application Google Drive, OneDrive ou Dropbox trouvée sur cet ordinateur. Installée, son dossier apparaîtra ici.";
  }
}

/** The places the program found last, to name the base's service in the indicator. */
let knownPlaces: CentralPlace[] = [];

/** The icon of where the archives go: the service, the place on this computer, or none. */
function baseKind(state: FolderState): string {
  if (state.state === "central") {
    if (state.service) return state.service;
    return knownPlaces.find(place => samePath(place.path, state.name))?.kind ?? placeKindOf(state.name);
  }
  if (state.state === "none" || state.state === "unsupported") return "none";
  return state.via === "downloads" ? "downloads" : "folder";
}

/** One place of the base: pressed while in use; otherwise a click moves the base there (or back to it). */
function placeButton(place: CentralPlace, current: boolean, usable: boolean): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "place";
  button.dataset.kind = place.kind;
  button.setAttribute("aria-pressed", String(current));
  const name = document.createElement("span");
  name.className = "place-name";
  name.textContent = place.label;
  if (current) {
    const mark = document.createElement("span");
    mark.className = "place-current";
    mark.textContent = "Actuelle";
    name.append(mark);
  }
  const path = document.createElement("span");
  path.className = "place-path";
  path.textContent = place.path;
  button.title = current ? place.path : "Utiliser la base centrale dans " + place.path;
  button.append(name, path);
  setPlaceIcon(button, place.kind);
  if (!current && !usable) button.disabled = true;
  else if (!current) button.addEventListener("click", () => void moveCentralTo(place.path));
  return button;
}

/**
 * Makes the base in `path` the one this browser uses: moved there for every browser of this
 * computer if it was elsewhere, taken up again if this browser had set it aside. Then the new
 * folder is filled: this browser's archives merged with those already there.
 */
function moveCentralTo(path: string): Promise<void> {
  return folderAction(async () => {
    if (!path) return "Indiquez un dossier.";
    const [host, hostPaused, remote] = await Promise.all([connectHost(), centralPaused(), remoteBase()]);
    const paused = hostPaused || remote !== undefined;
    if (!host) return "La base centrale ne répond pas.";
    const moving = !samePath(path, host.root);
    if (!moving && !paused) return "La base centrale est déjà dans ce dossier.";
    if (!await askUser({
      title: moving ? "Utiliser la base centrale dans ce dossier ?" : "Reprendre la base centrale ?",
      path,
      text: moving
        ? ["Vos archives y seront copiées et fusionnées avec celles qui s’y trouvent déjà.", "Tous les navigateurs de cet ordinateur suivront. L’ancien dossier reste sur le disque."]
        : ["Vos archives y seront copiées et fusionnées avec celles qui s’y trouvent."],
      ok: moving ? "Utiliser ce dossier" : "Reprendre"
    })) return "";
    closeBaseDialog();
    settingsStatus.textContent = "Changement de base… vos archives sont copiées dans « " + path + " ».";
    const root = moving ? await moveCentral(host, path) : host.root;
    // Keep the manually chosen folder consistent with the place picker before its next refresh.
    if (!knownPlaces.some(place => samePath(place.path, root))) {
      knownPlaces = [...knownPlaces, { kind: "folder", label: "Dossier actuel", path: root }];
    }
    await leaveRemote();
    await pauseCentral(false);
    const report = await syncBackup(true);
    await renderList();
    return "Base centrale : « " + root + " ». " + syncMessage(report) + (moving ? " L’ancien dossier est resté sur le disque." : "");
  });
}

function installCommand(): string {
  const id = typeof chrome !== "undefined" ? chrome.runtime?.id ?? "" : "";
  return "powershell -ExecutionPolicy Bypass -File host\\install.ps1 -ExtensionId " + id;
}

/** How to install the central base, while it is not answering in this browser. */
function renderCentralSetup(installed: boolean): void {
  const setup = byId("central-setup");
  setup.hidden = installed;
  if (installed) return;
  byId("central-command").textContent = installCommand();
  const reason = centralFailure();
  byId("central-reason").textContent = !reason || /not found|introuvable/i.test(reason)
    ? "Pas encore installée dans ce navigateur."
    : "La base ne répond pas : " + reason;
}

function navigateConsultation(id = "") {
  history.pushState(null, "", "?consultation=" + encodeURIComponent(id));
  void route();
}

async function route(): Promise<void> {
  const params = new URLSearchParams(location.search);
  consultationPage?.abort();
  consultationPage = undefined;
  // A consultation starts on the page of the first question, with two moteurs or more.
  const start = pendingConsultation;
  pendingConsultation = undefined;
  if (params.get("consultation") === "" && !start) {
    history.replaceState(null, "", "?" + composeParams(lastPicks()).toString());
    return route();
  }
  if (params.has("consultation")) {
    const page = consultationPage = new AbortController();
    ++listRender;
    endRelay();
    closeReader();
    byId("list-view").hidden = true;
    window.scrollTo?.(0, 0);
    try {
      await openConsultations(params.get("consultation") ?? "", id => {
        history.replaceState(null, "", "?consultation=" + encodeURIComponent(id));
      }, page.signal, await getSetting(analystPreference.id) !== false, exportConsultation, start, () => navigateConsultation());
    } catch (error) {
      if (!page.signal.aborted) status.textContent = error instanceof Error ? error.message : String(error);
    }
    if (!page.signal.aborted) {
      history.replaceState(null, "", location.pathname + listAddress);
      await route();
    } else if (!new URLSearchParams(location.search).has("consultation") && !byId("list-view").hidden) await renderList();
    void backgroundSync();
    return;
  }
  const key = params.get("key");
  await hydratePlugins().catch(() => undefined);
  engineList = await listEngines().catch(() => engineList);
  if (params.has("settings")) await openSettings();
  else if (key) {
    await openReader(key, params.get("q") ?? "", params.get("m") ?? "", { analyst: params.has("analyste") });
    // Opened from the « Brins » view: on the brin's passage.
    const brin = params.get("brin");
    if (brin) flashBrin(brin);
  }
  else if (params.has("new")) await openComposer(params.get("new") ?? "", params.get("folder") ?? "", params.get("tag") ?? "");
  else {
    endRelay();
    closeReader();
    await renderList();
  }
}

/* The spaces, in the bar at the far left: « Conversations » (the conversations and consultations
   kept, their folders and tags) and « Connaissances » (the brins, fils and folios drawn from them),
   each with its own actions; « Paramètres » under them. */

type Space = "conversations" | "connaissances" | "parametres";
const KNOWLEDGE_VIEW = "archivist.space.knowledge";

function showSpace(space: Space): void {
  document.body.dataset.space = space;
  const links: [string, Space][] = [["space-conversations", "conversations"], ["space-knowledge", "connaissances"], ["space-settings", "parametres"]];
  for (const [id, value] of links) {
    if (value === space) byId(id).setAttribute("aria-current", "page");
    else byId(id).removeAttribute("aria-current");
  }
  if (space === "parametres") return;
  const knowledge = space === "connaissances";
  byId("space-title").textContent = knowledge ? "Mes connaissances" : "Mes archives";
  if (knowledge) {
    document.title = "Mes connaissances · Brinfolio";
    try { localStorage.setItem(KNOWLEDGE_VIEW, shownView()); } catch { /* not kept: « Brins » next time */ }
  }
}

/** The view « Connaissances » opens on: the one last shown there, « Brins » the first time. */
function knowledgeView(): View {
  let last = "";
  try { last = localStorage.getItem(KNOWLEDGE_VIEW) ?? ""; } catch { /* none */ }
  return views.includes(last as View) && last ? last as View : "apercu";
}

byId("space-conversations").addEventListener("click", event => {
  event.preventDefault();
  showList(shownFolder(), shownTag(), false, "");
});
byId("space-knowledge").addEventListener("click", event => {
  event.preventDefault();
  showList(shownFolder(), shownTag(), false, knowledgeView(), "");
});

async function renderList(): Promise<void> {
  if (new URLSearchParams(location.search).has("consultation")) return;
  showSpace(shownView() ? "connaissances" : "conversations");
  const current = ++listRender;
  let all: ArchiveSummary[];
  let read: ArchiveFolder[];
  let consultations: Consultation[];
  let analyses: Analysis[];
  try {
    [all, read, consultations, analyses] = await Promise.all([listArchives(), listFolders(), listConsultations(), listAnalyses()]);
  } catch (error) {
    status.textContent = "Archives illisibles : " + (error instanceof Error ? error.message : String(error));
    return;
  }
  if (current !== listRender) return;
  folders = read;
  allConsultations = consultations;
  // The Analyste's own conversations are shown with the one they analyse, not on their own.
  dialogues = new Map(analyses.map(row => [row.key, row]));
  const threads = analysisThreads(analyses);
  all = all.filter(summary => !threads.has(summary.key));
  // Refreshed behind the settings, the list keeps the address to come back to.
  if (settingsView.hidden) listAddress = location.search;
  const total = all.reduce((sum, item) => sum + item.sizeBytes, 0);
  const items = libraryItems(all, consultations, true);
  const groups = items.filter((item): item is Group => "consultation" in item);
  byId("total").textContent = items.length
    ? plural(items.length, groups.length ? "archive" : "conversation") + " · " + formatBytes(total)
    : "";
  const pending = startingRows();
  byId("empty").hidden = items.length > 0 || pending.length > 0;
  allArchives = all;
  renderFolders(all, groups);
  renderTags();
  const archives = sortSummaries(all.filter(inScope), shownPrefs().sort, provider => providers[provider as keyof typeof providers] ?? provider);
  const shown = shownFolder();
  const folder = folders.find(item => item.id === shown);
  const tag = shownTag();
  // The conversations of a consultation filed in a folder of its own follow it, unless filed themselves.
  const followers = new Set(consultations.filter(row => folderOf(row, folders)).flatMap(row => [...sourceKeys(row)]));
  const unfollowed = archives.filter(summary => !followers.has(summary.key) || folderOf(summary, folders));
  const scoped = sortSummaries(libraryItems(unfollowed, consultations, !shown && !tag, consultationPlace, all), shownPrefs().sort,
    provider => providers[provider as keyof typeof providers] ?? provider);
  const placeholder = tag ? "Rechercher dans les archives #" + tag
    : folder ? "Rechercher dans « " + folder.name + " »" : shown === "none" ? "Rechercher dans les archives sans dossier" : "Rechercher dans toutes les archives";
  search.placeholder = placeholder;
  search.setAttribute("aria-label", placeholder);
  search.parentElement!.hidden = false;
  search.hidden = scoped.length === 0;
  const folderEmpty = byId("folder-empty");
  folderEmpty.hidden = !items.length || scoped.length > 0 || pending.length > 0;
  folderEmpty.textContent = tag
    ? "Aucune archive " + (folder ? "de « " + folder.name + " » " : shown === "none" ? "sans dossier " : "") + "n’a le tag #" + tag + "."
    : folder
    ? "Aucune archive dans « " + folder.name + " ». Glissez-en une sur le dossier, ou utilisez « Ranger »."
    : "Toutes les archives sont rangées dans un dossier.";
  const view = shownView();
  const [folios, fils] = await Promise.all([listFolios().catch(() => []), listFils().catch(() => [])]);
  if (current !== listRender) return;
  const folioCount = folios.length;
  const filCount = fils.filter(fil => inFolder(fil, shown) && fil.status !== "replaced" && fil.status !== "dropped").length;
  renderTabs(view, scoped.length, archives.reduce((sum, item) => sum + (item.brinCount ?? 0), 0), filCount, folioCount);
  if (items.length) byId("view-tabs").hidden = false;
  list.hidden = view !== "";
  byId("brin-list").hidden = view !== "brins";
  byId("fil-view").hidden = view !== "fils";
  byId("folio-view").hidden = view !== "folios";
  byId("knowledge-home").hidden = view !== "apercu";
  byId("knowledge-map").hidden = view !== "carte";
  const hideFilters = view !== "" || scoped.length === 0;
  filterWrap.hidden = hideFilters;
  if (hideFilters) {
    setFilterPopoverOpen(false);
    activeFiltersBar.hidden = true;
  }
  byId("label-filter").hidden = byId("brins-empty").hidden = true;
  // « Format IA » sits with the exports: in the folder's heading, on the tag's line without one,
  // over the list for all the conversations.
  shownSummaries = archives;
  shownBrins = [];
  showGather();
  showSelection();
  if (view === "apercu") return renderHome(archives, fils.filter(fil => inFolder(fil, shown)), folios, current);
  if (view === "carte") return renderMap(archives, fils.filter(fil => inFolder(fil, shown)), current);
  if (view === "folios") return renderFolioView();
  if (view === "fils") return renderFilView(folder?.name ?? "");
  if (view === "brins") return renderBrinView(archives, folder ? "« " + folder.name + " »" : shown === "none" ? "les archives sans dossier" : "");
  activeFilters = filtersFromParams(new URLSearchParams(location.search));
  renderListFilters(
    { toggle: filterToggle, badge: filterBadge, popover: filterPopover, activeBar: activeFiltersBar },
    scoped, activeFilters, dialogues, setActiveFilters,
    { current: shownPrefs().sort, onChange: sort => listPrefsUi.set({ ...shownPrefs(), sort }) },
    engineList
  );
  const filtering = hasActiveFilters(activeFilters);
  const filtered = filterListItems(scoped, activeFilters, dialogues);
  const filteredSummaries = (): ArchiveSummary[] => {
    const seen = new Set<string>();
    const kept: ArchiveSummary[] = [];
    for (const item of filtered) {
      for (const summary of "consultation" in item ? item.sources : [item]) {
        if (seen.has(summary.key)) continue;
        seen.add(summary.key);
        kept.push(summary);
      }
    }
    return kept;
  };
  const terms = searchTerms(search.value);
  const display = (item: ArchiveSummary | Group, hits?: Map<string, ArchiveMatch>) =>
    "consultation" in item ? wireConsultation(consultationRow(item, () => navigateConsultation(item.consultation.id),
      source => row(source, hits?.get(source.key)), shownPrefs().updated ? formatDate(item.updatedAt) : "", selecting), item)
    : row(item, hits?.get(item.key));
  if (!terms.length) {
    byId("search-count").textContent = filtering
      ? (filtered.length
        ? plural(filtered.length, groups.length ? "archive" : "conversation") + " sur " + scoped.length
        : "Aucune archive ne correspond aux filtres.")
      : "";
    list.replaceChildren(...(filtering ? [] : pending), ...groupListNodes(filtered, shownPrefs().sort, item => display(item)));
    if (filtering) {
      shownSummaries = filteredSummaries();
      showGather();
    }
    showSelection();
    showRunButtons();
    return;
  }
  const query = search.value;
  const searchable = filtering ? filteredSummaries() : archives;
  const matches = await findArchives(searchable, terms);
  if (query !== search.value || current !== listRender) return; // Typed on meanwhile: the next render shows that.
  const hits = new Map(matches.map(m => [m.key, m]));
  const score = (item: ArchiveSummary | Group) => "consultation" in item
    ? item.sources.reduce((n, a) => n + (hits.get(a.key)?.hits ?? 0), 0) : hits.get(item.key)?.hits ?? 0;
  const results = filtered.filter(item => "consultation" in item
    ? item.sources.some(a => hits.has(a.key)) || groupMatches(item, terms) : hits.has(item.key))
    .sort((a, b) => score(b) - score(a));
  const passages = matches.reduce((sum, match) => sum + match.hits, 0);
  byId("search-count").textContent = results.length
    ? plural(results.length, groups.length ? "archive" : "conversation") + (passages ? " · " + plural(passages, "passage") : "")
    : "Aucune archive ne contient « " + query.trim() + " »" + (filtering ? " avec ces filtres." : ".");
  const byKey = new Map(searchable.map(summary => [summary.key, summary]));
  list.replaceChildren(...results.map(item => display(item, hits)));
  shownSummaries = matches.map(match => byKey.get(match.key)!).filter(Boolean);
  showGather();
  showSelection();
  showRunButtons();
}

/* « Format IA » of the conversations shown (with the folder's exports), « Composer un folio » of
   the brins shown (by the search, in the « Brins » view): one text, in one window (see gather-dialog.ts). */

/** The conversations the list shows, in its order: the search's finds, or all those of the folder and tag. */
let shownSummaries: ArchiveSummary[] = [];
/** The brins the « Brins » view shows, in its order. */
let shownBrins: BrinRow[] = [];
const gather = byId("gather") as HTMLButtonElement;

const aiButtons = [byId("folder-ai"), byId("tag-ai"), byId("all-ai")] as HTMLButtonElement[];

function showGather(): void {
  gather.hidden = shownView() !== "brins" || shownBrins.length === 0;
  byId("folder-ai").hidden = shownSummaries.length === 0;
  byId("tag-ai").hidden = shownSummaries.length === 0 || !shownTag() || !!shownFolder();
  // All the conversations: with the buttons over the list, which act on them all too.
  byId("all-ai").hidden = shownSummaries.length === 0 || !!shownTag() || !!shownFolder();
}

/** What the list shows, in words: « Projet X », #tag, … */
function shownScope(): { kind: "dossier" | "tag" | "archives"; name: string } {
  const shown = shownFolder();
  const folder = folders.find(item => item.id === shown);
  const tag = shownTag();
  const place = folder ? folder.name : shown === "none" ? "Archives sans dossier" : "";
  if (tag) return { kind: "tag", name: "#" + tag + (place ? " · " + place : "") };
  return place ? { kind: folder ? "dossier" : "archives", name: place } : { kind: "archives", name: "Toutes les archives" };
}

gather.addEventListener("click", () => openFolioDialog());
for (const button of aiButtons) button.addEventListener("click", () => void openAiDialog(button));

const saveText = (name: string, text: string) => save(name, "text/markdown", text);
const copyText = (text: string) => navigator.clipboard.writeText(text);

function openFolioDialog(): void {
  const dialog = byId("gather-dialog") as HTMLDialogElement;
  const scope = shownScope();
  const query = search.value.trim();
  const rows = shownBrins;
  const label = shownLabel();
  const entry = folioEntry;
  const rowsById = new Map(rows.map(row => [row.brin.id, row]));
  const title = label ? label.charAt(0).toLocaleUpperCase("fr") + label.slice(1) : scope.kind === "archives" && !shownFolder() ? "Folio" : scope.name;
  openGather(dialog, {
    heading: "Composer un folio",
    intro: "Les brins affichés" + (label ? " « " + label + " »" : "") + (query ? " qui contiennent « " + query + " »" : "")
      + ", groupés par étiquette, avec la source de chacun. Décochez ceux à laisser de côté.",
    items: rows.map(row => ({
      id: row.brin.id,
      label: shorten(row.brin.quote.exact, 140),
      detail: providers[row.summary.provider] + " · " + row.summary.title + (row.brin.labels?.length ? " · " + row.brin.labels.map(each => "#" + each).join(" ") : "")
    })),
    folio: { title },
    text: choice => {
      const folio = { title: choice.title, entries: choice.ids.map(id => entry(rowsById.get(id)!)) };
      return choice.format === "ai" ? folioForAi(folio) : folioMarkdown(folio);
    },
    fileName: choice => safeFilename(choice.title, "folio") + (choice.format === "ai" ? ".folio.ia.md" : ".folio.md"),
    keep: choice => {
      const sections = folioSections(choice.ids.map(id => entry(rowsById.get(id)!)))
        .map(section => ({ label: section.label, rows: section.entries.map(each => rowsById.get(each.brin.id)!) }));
      void keepComposed(choice.title, sections).then(folio => showFolio(folio.id), error => {
        status.textContent = "Folio non gardé : " + (error instanceof Error ? error.message : String(error));
      });
    },
    copy: copyText, save: saveText,
    start: startConversation
  });
}

async function openAiDialog(button: HTMLButtonElement, chosen?: ArchiveSummary[]): Promise<void> {
  const dialog = byId("gather-dialog") as HTMLDialogElement;
  const scope = chosen ? { kind: "archives" as const, name: phrase(chosen.length, "conversation sélectionnée", "conversations sélectionnées") } : shownScope();
  // The search narrows the conversations only where it looks in them.
  const query = chosen || shownView() === "brins" ? "" : search.value.trim();
  const summaries = chosen ?? shownSummaries;
  button.disabled = true;
  const label = button.textContent;
  button.textContent = "Préparation…";
  let archives: StoredArchive[];
  try {
    archives = (await Promise.all(summaries.map(summary => readArchive(summary.key)))).filter((archive): archive is StoredArchive => !!archive);
  } catch (error) {
    status.textContent = "Archives illisibles : " + (error instanceof Error ? error.message : String(error));
    return;
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
  const byKey = new Map(archives.map(archive => [archive.key, archive]));
  openGather(dialog, {
    heading: "Format IA · " + scope.name,
    intro: (chosen ? "Les conversations sélectionnées" : "Les conversations affichées") + (query ? " qui contiennent « " + query + " »" : "")
      + ", en un seul texte qu’une IA lit bien : chacune entre ses balises, avec son titre et ses dates. Décochez celles à laisser de côté.",
    items: summaries.filter(summary => byKey.has(summary.key)).map(summary => ({
      id: summary.key,
      label: summary.title,
      detail: providers[summary.provider] + " · " + plural(summary.messageCount, "message") + " · " + formatDate(summary.updatedAt)
    })),
    text: choice => exportManyForAi(scope, choice.ids.map(key => byKey.get(key)!)),
    fileName: () => safeFilename(scope.name, "archives") + ".ia.md",
    copy: copyText, save: saveText,
    start: startConversation
  });
}

function shorten(text: string, length: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > length ? flat.slice(0, length - 1).trimEnd() + "…" : flat;
}

/* The « Brins » view: the brins of the archives shown, filtered by a label. See brin-list.ts. */

type View = "apercu" | "brins" | "fils" | "folios" | "carte" | "";
const views: View[] = ["", "apercu", "brins", "fils", "folios", "carte"];

/** The view shown: "brins", "fils", "folios", or "" for the conversations. */
function shownView(): View {
  const view = new URLSearchParams(location.search).get("view") as View | null;
  return view && views.includes(view) ? view : "";
}

/** The label the « Brins » view is filtered by, "" for none. */
function shownLabel(): string {
  return cleanLabel(new URLSearchParams(location.search).get("label") ?? "");
}

function showView(view: View, label = ""): void {
  showList(shownFolder(), shownTag(), false, view, label);
}

byId("view-archives").addEventListener("click", () => showView(""));
byId("view-overview").addEventListener("click", () => showView("apercu"));
byId("view-map").addEventListener("click", () => showView("carte"));
byId("view-brins").addEventListener("click", () => showView("brins"));
byId("view-fils").addEventListener("click", () => showView("fils"));
byId("view-folios").addEventListener("click", () => showView("folios"));
byId("view-tabs").addEventListener("keydown", event => {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  // Within the space: the conversations alone, or « Aperçu », « Brins », « Fils », « Folios ».
  const tabs = ["view-overview", "view-brins", "view-fils", "view-folios", "view-map"];
  const at = Math.max(0, views.indexOf(shownView()) - 1);
  if (!shownView()) return;
  const other = tabs[(at + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length]!;
  byId(other).click();
  byId(other).focus();
});

/** The tabs, with their counts, once something is archived. */
function renderTabs(view: View, archives: number, brins: number, fils: number, folios: number): void {
  // Always there once something is archived: the « Brins » tab says what brins are, even empty.
  byId("view-tabs").hidden = !allArchives.length && view === "";
  for (const [id, value, count] of [["view-archives", "", archives], ["view-overview", "apercu", -1], ["view-brins", "brins", brins], ["view-fils", "fils", fils], ["view-folios", "folios", folios], ["view-map", "carte", -1]] as const) {
    const tab = byId(id);
    tab.setAttribute("aria-selected", String(view === value));
    tab.tabIndex = view === value ? 0 : -1;
    const shown = tab.querySelector(".count");
    if (shown) shown.textContent = String(count);
  }
}

/* « Carte », the map of the fils, their brins and their conversations (see knowledge-map.ts). */

async function renderMap(archives: ArchiveSummary[], fils: Fil[], current: number): Promise<void> {
  byId("folder-empty").hidden = true;
  search.parentElement!.hidden = true;
  byId("search-count").textContent = "";
  let brins: BrinRow[];
  try {
    brins = await collectBrins(archives);
  } catch (error) {
    status.textContent = "Brins illisibles : " + (error instanceof Error ? error.message : String(error));
    brins = [];
  }
  if (current !== listRender || shownView() !== "carte") return;
  renderKnowledgeMap(byId("knowledge-map"), {
    brins, fils,
    openFil: id => void openFil(id),
    openBrin,
    openArchive: key => openArchive(key)
  });
}

/* « Aperçu », the home of « Connaissances » (see knowledge-home.ts). */

async function renderHome(archives: ArchiveSummary[], fils: Fil[], folios: SavedFolio[], current: number): Promise<void> {
  byId("folder-empty").hidden = true;
  search.parentElement!.hidden = true;
  byId("search-count").textContent = "";
  let brins: BrinRow[];
  try {
    brins = await collectBrins(archives);
  } catch (error) {
    status.textContent = "Brins illisibles : " + (error instanceof Error ? error.message : String(error));
    brins = [];
  }
  if (current !== listRender || shownView() !== "apercu") return;
  renderKnowledgeHome(byId("knowledge-home"), {
    brins, fils, folios,
    folderNames: new Map(folders.map(folder => [folder.id, folder.name])),
    openFil: id => void openFil(id),
    openBrin,
    showLabel: label => showView("brins", label),
    openFolio: showFolio,
    showView: view => showView(view)
  });
}

/* The « Folios » view: the folios kept, and the page of one (see folio-view.ts). They come from
   every folder: the folder and tag shown do not narrow them. */

function renderFolioView(): Promise<void> {
  byId("folder-empty").hidden = true;
  search.parentElement!.hidden = true;
  byId("search-count").textContent = "";
  return renderFolios(byId("folio-view"), new URLSearchParams(location.search).get("folio") ?? "", {
    summaries: () => allArchives,
    show: showFolio,
    openBrin,
    filterLabel: label => showView("brins", label),
    copy: copyText,
    save: saveText,
    start: text => startConversation(text),
    ask: (title, text, ok) => askUser({ title, text: [text], ok, danger: ok === "Supprimer" })
  }).catch(error => {
    status.textContent = "Folios illisibles : " + (error instanceof Error ? error.message : String(error));
  });
}

/* The « Fils » view: the fils of the folder shown (see fil-view.ts). */

function renderFilView(folderName: string): Promise<void> {
  byId("folder-empty").hidden = true;
  search.parentElement!.hidden = false;
  const placeholder = "Rechercher dans les fils" + (folderName ? " de « " + folderName + " »" : "");
  search.placeholder = placeholder;
  search.setAttribute("aria-label", placeholder);
  byId("search-count").textContent = "";
  const params = new URLSearchParams(location.search);
  const chosen = params.get("status");
  return renderFils(byId("fil-view"), {
    summaries: () => allArchives,
    folder: shownFolder(),
    folderName,
    folderNames: new Map(folders.map(folder => [folder.id, folder.name])),
    query: search.value,
    status: isFilFilter(chosen) ? chosen : "",
    focus: params.get("fil") ?? "",
    chooseStatus: next => showFils(next),
    openFil: id => void openFil(id),
    refresh: () => void renderList(),
    openBrin,
    dialog: byId("gather-dialog") as HTMLDialogElement,
    copy: copyText,
    save: saveText,
    start: text => startConversation(text),
    ask: (title, text, ok) => askUser({ title, text: [text], ok, danger: ok === "Supprimer" })
  }).catch(error => {
    status.textContent = "Fils illisibles : " + (error instanceof Error ? error.message : String(error));
  });
}

/** The « Fils » view, filtered by a status, or showing a fil. */
function showFils(status: string, fil = ""): void {
  const params = new URLSearchParams();
  if (shownFolder()) params.set("folder", shownFolder());
  if (shownTag()) params.set("tag", shownTag());
  params.set("view", "fils");
  if (status) params.set("status", status);
  if (fil) params.set("fil", fil);
  history.pushState(null, "", "?" + params.toString());
  void route();
}

/** Opens a fil in its folder's « Fils » view, whatever its status. */
async function openFil(id: string): Promise<void> {
  const fil = (await listFils()).find(each => each.id === id);
  if (!fil) return;
  const params = new URLSearchParams({ view: "fils", status: fil.status, fil: id });
  if (fil.folderId) params.set("folder", fil.folderId);
  else params.set("folder", "none");
  history.pushState(null, "", "?" + params.toString());
  void route();
}

/** The list of folios (""), or the page of one. */
function showFolio(id: string): void {
  const params = new URLSearchParams();
  if (shownFolder()) params.set("folder", shownFolder());
  if (shownTag()) params.set("tag", shownTag());
  params.set("view", "folios");
  if (id) params.set("folio", id);
  history.pushState(null, "", "?" + params.toString());
  void route();
}

let brinRender = 0;

async function renderBrinView(archives: ArchiveSummary[], scope: string): Promise<void> {
  const current = ++brinRender;
  byId("folder-empty").hidden = true;
  const label = shownLabel();
  const placeholder = "Rechercher dans les brins" + (scope ? " de " + scope : "");
  search.placeholder = placeholder;
  search.setAttribute("aria-label", placeholder);
  const query = search.value;
  let rows: BrinRow[];
  try {
    rows = await collectBrins(archives);
  } catch (error) {
    status.textContent = "Brins illisibles : " + (error instanceof Error ? error.message : String(error));
    return;
  }
  if (current !== brinRender || query !== search.value || shownView() !== "brins") return;
  search.parentElement!.hidden = rows.length === 0;
  const filter = byId("label-filter");
  const choose = (chosen: string) => showView("brins", chosen);
  const chips = labelBar(rows, label, choose);
  filter.replaceChildren(...chips);
  filter.hidden = chips.length === 0;
  const terms = searchTerms(query);
  const shownRows = filterBrins(rows, label, terms);
  const fils = await listFils().catch(() => []);
  if (current !== brinRender) return;
  byId("brin-list").replaceChildren(...shownRows.map(row => brinItem(row, {
    open: openBrin, filter: choose,
    fils: filsOf(fils, { archiveKey: row.summary.key, brinId: row.brin.id }),
    openFil: id => void openFil(id)
  })));
  shownBrins = shownRows;
  showGather();
  byId("search-count").textContent = !terms.length ? ""
    : shownRows.length ? brinCountText(shownRows.length, label) : "Aucun brin ne contient « " + query.trim() + " ».";
  const empty = byId("brins-empty");
  empty.hidden = shownRows.length > 0 || terms.length > 0;
  empty.textContent = rows.length
    ? "Aucun brin « " + label + " » ici."
    : "Aucun brin ici. Dans la lecture d’une conversation, sélectionnez un passage et choisissez « Retenir ».";
}

function openBrin(row: BrinRow): void {
  history.pushState(null, "", "?" + new URLSearchParams({ key: row.summary.key, brin: row.brin.id }).toString());
  void route();
}

/** A conversation started from here, not archived yet: at the top of the list meanwhile. */
interface Starting {
  provider: ArchiveSummary["provider"];
  title: string;
  place: { folder: string; tag: string };
  state: string;
  /** Its line in the list, when shown: told how the reply goes. */
  line?: HTMLElement;
}

const starting = new Map<RelaySession, Starting>();

/** The conversations under way that the list shows: those of its folder and tag, none during a search. */
function startingRows(): HTMLElement[] {
  if (searchTerms(search.value).length) return [];
  const shown = shownFolder();
  const tag = shownTag();
  return [...starting.values()].reverse()
    .filter(each => (!tag || each.place.tag === tag) && (!shown || (shown === "none" ? !each.place.folder : each.place.folder === shown)))
    .map(each => {
      const item = document.createElement("li");
      item.className = "archive starting";
      item.innerHTML = '<div class="archive-main"><span class="provider"></span><h2><span class="title"></span></h2><p class="refresh-status running" role="status"></p></div>';
      const provider = item.querySelector(".provider")!;
      provider.innerHTML = providerIcon(each.provider);
      provider.append(providers[each.provider]);
      provider.setAttribute("data-provider", each.provider);
      item.querySelector(".title")!.textContent = each.title;
      each.line = item.querySelector<HTMLElement>(".refresh-status")!;
      each.line.textContent = each.state + " Elle s’ouvrira ici une fois archivée.";
      return item;
    });
}

function tellStarting(session: RelaySession, state: string): void {
  const entry = starting.get(session);
  if (!entry) return;
  entry.state = state;
  if (entry.line) entry.line.textContent = state + " Elle s’ouvrira ici une fois archivée.";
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
function openArchive(key: string, messageId?: string, { analyst = false } = {}): void {
  const params = new URLSearchParams({ key });
  if (analyst) params.set("analyste", "1");
  if (messageId) {
    params.set("q", search.value.trim());
    params.set("m", messageId);
  }
  history.pushState(null, "", "?" + params.toString());
  void route();
}

// A row's « ⋯ » and the toolbar's menus close on outside click, item click, or Échap.
document.addEventListener("click", event => {
  const target = event.target as Node;
  for (const menu of document.querySelectorAll<HTMLDetailsElement>("details.more[open], details.toolbar-menu[open]")) {
    if (!menu.contains(target) || (menu.classList.contains("toolbar-menu") && (target as Element).closest?.(".toolbar-dropdown button"))) {
      menu.open = false;
    }
  }
});
document.addEventListener("toggle", event => {
  const opened = event.target as HTMLElement;
  if (!opened.matches?.("details.toolbar-menu[open]")) return;
  for (const other of document.querySelectorAll<HTMLDetailsElement>("details.toolbar-menu[open]")) {
    if (other !== opened) other.open = false;
  }
  setFilterPopoverOpen(false);
}, true);
document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  const more = document.querySelector<HTMLDetailsElement>("details.more[open], details.toolbar-menu[open]");
  if (!more) return;
  more.open = false;
  more.querySelector("summary")?.focus();
});

function row(summary: ArchiveSummary, match?: ArchiveMatch): HTMLElement {
  const template = byId("row") as HTMLTemplateElement;
  const item = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
  const find = <T extends Element>(selector: string) => item.querySelector(selector) as T;
  const providerBadge = find<HTMLElement>(".provider");
  const badge = summaryBadge(summary);
  providerBadge.innerHTML = badge.icon;
  providerBadge.append(badge.label);
  providerBadge.title = "Filtrer sur " + badge.label;
  providerBadge.addEventListener("click", event => {
    if (selecting) return;
    event.stopPropagation();
    setActiveFilters(toggleSourceFilter(activeFilters, badge.filter));
  });
  const folder = folderOf(summary, folders);
  const prefs = shownPrefs();
  const chip = find<HTMLElement>(".folder-chip");
  showChip(chip, shownFolder() === folder?.id || !prefs.folder ? undefined : folder);
  if (folder) {
    item.dataset.color = folder.color;
    chip.title = "Ouvrir le dossier « " + folder.name + " »";
    chip.addEventListener("click", event => {
      if (selecting) return;
      event.stopPropagation();
      showFolder(folder.id);
    });
  }
  find<HTMLElement>(".provider").hidden = !prefs.provider;
  find<HTMLElement>(".tags").hidden = !prefs.tags;
  find<HTMLElement>(".source").hidden = !prefs.source;
  const move = find<HTMLButtonElement>(".move");
  move.addEventListener("click", () => openMoveMenu(move, summary, () => void renderList()));
  item.draggable = true;
  item.addEventListener("dragstart", event => {
    event.dataTransfer?.setData(DRAG_TYPE, summary.key);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    item.classList.add("dragging");
  });
  item.addEventListener("dragend", () => item.classList.remove("dragging"));
  find(".provider").setAttribute("data-provider", summary.provider);
  find(".title").textContent = summary.title;
  tagEditor(find(".tags"), summary, item);
  const resources = [
    prefs.messages ? plural(summary.messageCount, "message") : "",
    prefs.media && summary.imageCount ? plural(summary.imageCount, "image") : "",
    prefs.media && summary.fileCount ? plural(summary.fileCount, "fichier") : "",
    prefs.size ? formatBytes(summary.sizeBytes) : ""
  ].filter(Boolean);
  find(".figures").textContent = resources.join(" · ");
  // Read as one phrase, « Mise à jour le … · créée le … »; in the list's columns, the dates alone.
  const dates = find(".dates");
  dates.replaceChildren();
  const part = (className: string, text: string) => Object.assign(document.createElement("span"), { className, textContent: text });
  if (prefs.updated) dates.append(part("date-label", "Mise à jour le "), part("updated", formatDate(summary.updatedAt)));
  // The day it was first archived, when it is not that of the update shown beside it.
  if (prefs.created && (summary.createdAt !== summary.updatedAt || !prefs.updated)) {
    if (prefs.updated) dates.append(part("date-sep", " · "));
    const created = part("created", formatDate(summary.createdAt));
    created.prepend(prefs.updated ? "créée le " : "Créée le ");
    dates.append(created);
  }
  find<HTMLAnchorElement>(".source").href = summary.url;
  if (match) {
    find(".figures").textContent = [plural(match.hits, "passage"), ...resources].join(" · ");
    const excerpts = find<HTMLElement>(".excerpts");
    excerpts.replaceChildren(...excerptList(match));
    excerpts.hidden = match.excerpts.length === 0 || !prefs.excerpts;
  }
  const open = () => openArchive(summary.key, match?.excerpts[0]?.messageId);
  find(".title").addEventListener("click", open);
  openOnRow(item, open);
  find(".rename").addEventListener("click", () => renameInPlace(find(".title"), find(".rename"), summary.key, summary.title, () => void renderList()));
  find(".open").addEventListener("click", open);
  wireExporter(find(".export"), summary.key);
  find(".delete").addEventListener("click", () => void remove(summary));
  find<HTMLElement>(".figures").hidden = !find(".figures").textContent;
  find<HTMLElement>(".dates").hidden = !find(".dates").textContent;
  item.dataset.key = summary.key;
  wirePick(item, find<HTMLInputElement>(".pick input"), summary);
  const refreshBtn = find<HTMLButtonElement>(".refresh");
  refreshBtn.addEventListener("click", event => {
    if (event.detail > 0) refreshBtn.blur();
    if (session && refreshLines.get(summary.key)?.running) {
      session.stop();
      const label = item.querySelector<HTMLElement>(".refresh-label");
      if (label) label.textContent = "Arrêt…";
      return;
    }
    void runSession("update", [summary]);
  });
  find(".check-integrity").addEventListener("click", () => {
    const more = item.querySelector<HTMLDetailsElement>("details.more");
    if (more) more.open = false;
    openIntegrityFor([summary]);
  });
  // Only show « Mettre à jour » when this archive has a native refresher or an active refresh plugin.
  if (!canRefreshArchive(summary)) find<HTMLElement>(".refresh").hidden = true;
  showRefresh(item);
  return item;
}

/*
 * Several conversations at once, once « Sélectionner » is pressed: each row has a box to tick
 * (Shift + click ticks those between), and a bar over the list acts on those ticked. « Terminer »
 * (or Escape) leaves it, nothing ticked. The selection holds the keys, and keeps those still
 * shown as the list is drawn again (a search, a folder, an action done).
 */
/** A count and its words, one or many (« 1 archive supprimée », « 2 archives supprimées »). */
function phrase(count: number, one: string, many: string): string {
  return count + " " + (count > 1 ? many : one);
}

let selecting = false;
const expandedBeforeSelection = new Set<string>();
const selectMode = byId("select-mode") as HTMLButtonElement;
const picked = new Set<string>();
let lastPicked: string | undefined;
const selectionBar = byId("selection-bar");

function wirePick(item: HTMLElement, box: HTMLInputElement, summary: ArchiveSummary): void {
  box.checked = picked.has(summary.key);
  item.classList.toggle("picked", box.checked);
  box.setAttribute("aria-label", "Sélectionner « " + summary.title + " »");
  box.addEventListener("click", event => {
    const keys = Array.from(list.querySelectorAll<HTMLElement>(".archive[data-key]"), row => row.dataset.key!);
    const from = lastPicked ? keys.indexOf(lastPicked) : -1;
    const to = keys.indexOf(summary.key);
    // Shift + click: every one between the last ticked and this one takes this one's state.
    const range = event.shiftKey && from >= 0 && to >= 0 ? keys.slice(Math.min(from, to), Math.max(from, to) + 1) : [summary.key];
    for (const key of range) box.checked ? picked.add(key) : picked.delete(key);
    lastPicked = summary.key;
    showSelection();
  });
}

/** The selection: kept to the conversations shown, ticked in their rows, said in the bar. */
function showSelection(): void {
  const listed = shownView() === "" ? shownSummaries : [];
  const shown = new Set(listed.map(summary => summary.key));
  for (const key of picked) if (!shown.has(key)) picked.delete(key);
  for (const row of list.querySelectorAll<HTMLElement>(".archive[data-key]")) {
    const on = picked.has(row.dataset.key!);
    row.classList.toggle("picked", on);
    const box = row.querySelector<HTMLInputElement>(".pick input");
    if (box) box.checked = on;
  }
  if (!listed.length && selecting) return setSelecting(false);
  const count = picked.size;
  list.classList.toggle("selecting", selecting);
  selectMode.textContent = selecting ? "Terminer" : "Sélectionner";
  selectMode.setAttribute("aria-pressed", String(selecting));
  selectionBar.hidden = !selecting;
  selectionBar.querySelector(".selection-count")!.textContent = count
    ? phrase(count, "conversation sélectionnée", "conversations sélectionnées") : "Cochez des conversations";
  const all = byId("select-all") as HTMLButtonElement;
  all.textContent = "Tout sélectionner (" + listed.length + ")";
  all.hidden = count >= listed.length;
  byId("select-none").hidden = count === 0;
  for (const button of selectionBar.querySelectorAll<HTMLButtonElement>(".selection-actions button")) button.disabled = count === 0;
  const pickedRefresh = byId("picked-refresh") as HTMLButtonElement;
  pickedRefresh.hidden = !listed.some(canRefreshArchive);
  pickedRefresh.disabled ||= Boolean(session);
}

/** Into the selection, or out of it, nothing ticked then. */
function setSelecting(on: boolean): void {
  selecting = on;
  for (const button of list.querySelectorAll<HTMLButtonElement>(".show-sources:not([hidden])")) {
    const id = button.closest<HTMLElement>(".consultation-row")!.dataset.consultation!;
    const expanded = button.getAttribute("aria-expanded") === "true";
    if (on && expanded) expandedBeforeSelection.add(id);
    const show = on || expandedBeforeSelection.has(id);
    if (expanded !== show) button.click();
  }
  if (!on) {
    expandedBeforeSelection.clear();
    picked.clear();
    lastPicked = undefined;
  }
  showSelection();
}

selectMode.addEventListener("click", () => setSelecting(!selecting));

function pickedSummaries(): ArchiveSummary[] {
  return shownSummaries.filter(summary => picked.has(summary.key));
}

function clearSelection(): void {
  picked.clear();
  lastPicked = undefined;
  showSelection();
}

byId("select-all").addEventListener("click", () => {
  for (const summary of shownSummaries) picked.add(summary.key);
  showSelection();
});
byId("select-none").addEventListener("click", clearSelection);
addEventListener("keydown", event => {
  if (event.key !== "Escape" || !selecting || event.defaultPrevented) return;
  if (closeMoveMenu || document.querySelector("dialog[open]")) return;
  if ((event.target as Element | null)?.closest?.("input:not([type=checkbox]), textarea, [contenteditable='true']")) return;
  setSelecting(false);
});

byId("picked-move").addEventListener("click", event => {
  openMoveMenu(event.currentTarget as HTMLButtonElement, pickedSummaries(), () => void renderList());
});
byId("picked-tags").addEventListener("click", event => openTagMenu(event.currentTarget as HTMLButtonElement, pickedSummaries()));
byId("picked-refresh").addEventListener("click", () => {
  const chosen = pickedSummaries().filter(summary => !held(summary));
  if (chosen.length) void runSession("update", chosen);
});
byId("picked-ai").addEventListener("click", event => void openAiDialog(event.currentTarget as HTMLButtonElement, pickedSummaries()));
byId("picked-export").addEventListener("click", event => {
  const chosen = pickedSummaries();
  const filedIn = folders.filter(folder => chosen.some(summary => folderOf(summary, folders)?.id === folder.id));
  void exportArchives(chosen, filedIn, "selection-" + new Date().toISOString().slice(0, 10), event.currentTarget as HTMLButtonElement,
    phrase(chosen.length, "conversation exportée", "conversations exportées") + ".");
});
byId("picked-delete").addEventListener("click", () => void removeMany(pickedSummaries()));

/** Files several archives in a folder (none: out of any), said once. */
async function fileMany(keys: string[], folderId: string | undefined): Promise<void> {
  let moved = 0;
  try {
    for (const key of keys) if (await moveArchive(key, folderId)) moved++;
    const folder = folders.find(item => item.id === folderId);
    const count = plural(moved, "conversation");
    confirmation(folder ? count + " rangée" + (moved > 1 ? "s" : "") + " dans « " + folder.name + " »." : count + " retirée" + (moved > 1 ? "s" : "") + " de leur dossier.");
  } catch (error) {
    status.textContent = "Rangement impossible : " + (error instanceof Error ? error.message : String(error));
  }
  void backgroundSync();
}

/**
 * The tags of the conversations selected: each known tag, ticked when they all have it (mixed
 * when some do); a click gives it to all, or takes it off all that have it. A new one is typed.
 */
function openTagMenu(button: HTMLButtonElement, chosen: ArchiveSummary[]): void {
  const apply = async (tag: string, add: boolean) => {
    closeMoveMenu?.();
    let changed = 0;
    try {
      for (const summary of chosen) {
        const tags = summary.tags ?? [];
        const has = tags.some(each => sameTag(each, tag));
        if (has === add) continue;
        if (add && tags.length >= MAX_TAGS) continue;
        if (await setTags(summary.key, add ? [...tags, tag] : tags.filter(each => !sameTag(each, tag)), knownTags())) changed++;
      }
      confirmation("#" + tag + (add ? " ajouté à " : " retiré de ") + plural(changed, "conversation") + ".");
      void backgroundSync();
    } catch (error) {
      status.textContent = "Tags impossibles à enregistrer : " + (error instanceof Error ? error.message : String(error));
    }
    await renderList();
  };
  const choices: HTMLElement[] = knownTags().map(tag => {
    const count = chosen.filter(summary => hasTag(summary, tag)).length;
    const state = count === chosen.length ? true : count ? "mixed" : false;
    const item = menuItem("#" + tag, state, () => void apply(tag, state !== true));
    item.setAttribute("role", "menuitemcheckbox");
    item.title = state === true ? "Retirer de toutes" : "Ajouter à toutes";
    return item;
  });
  const field = document.createElement("input");
  field.className = "menu-field";
  field.placeholder = "Nouveau tag…";
  field.setAttribute("aria-label", "Ajouter un nouveau tag aux conversations sélectionnées");
  field.addEventListener("keydown", event => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const tag = cleanTag(field.value);
    if (tag) void apply(tag, true);
  });
  popMenu(button, chosen.map(summary => summary.key).join("\n"), [...choices, field]);
}

/** Deletes several archives, after one question. */
async function removeMany(chosen: ArchiveSummary[]): Promise<void> {
  if (!chosen.length) return;
  if (chosen.length === 1) return remove(chosen[0]!);
  const size = chosen.reduce((sum, summary) => sum + summary.sizeBytes, 0);
  if (!await askUser({
    title: "Supprimer définitivement " + plural(chosen.length, "archive") + " ?",
    text: [
      chosen.slice(0, 5).map(summary => "« " + summary.title + " »").join(", ") + (chosen.length > 5 ? " et " + plural(chosen.length - 5, "autre") : "") + ".",
      formatBytes(size) + ". Leurs copies de sauvegarde seront retirées aussi. Les conversations d’origine ne sont pas touchées."
    ],
    ok: "Supprimer " + plural(chosen.length, "archive"),
    danger: true
  })) return;
  let removed = 0;
  try {
    for (const summary of chosen) {
      await removeArchive(summary.key);
      picked.delete(summary.key);
      removed++;
    }
    await backgroundSync();
    confirmation(phrase(removed, "archive supprimée", "archives supprimées") + ".");
  } catch (error) {
    status.textContent = "Suppression impossible" + (removed ? " après " + plural(removed, "archive") : "") + " : " + (error instanceof Error ? error.message : String(error));
  }
  await renderList();
}

const pencil = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-4-4L4 16z"/><path d="m14 6 4 4"/></svg>';

/**
 * Swaps `title` for a field holding `current`: Enter or leaving it saves, Escape cancels, and an
 * empty field gives the archive back the site's own title. `saved` receives the new title.
 */
function renameInPlace(title: HTMLElement, button: HTMLElement, key: string, current: string, saved: (title: string) => void,
  rename: (value: string) => Promise<{ title: string } | undefined> = value => renameArchive(key, value),
  { placeholder = "Laisser vide pour le titre d’origine", label = "Titre de la conversation", restored = "Titre d’origine rétabli" } = {}): void {
  const field = title.ownerDocument.createElement("input");
  field.className = "title-field";
  field.value = current;
  field.maxLength = 300;
  field.placeholder = placeholder;
  field.setAttribute("aria-label", label);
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
      const summary = await rename(value);
      if (!summary) throw new Error("Cette archive n’existe plus.");
      confirmation(value.trim() ? "Archive renommée « " + summary.title + " »." : restored + " : « " + summary.title + " ».");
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

/* Folders: the sidebar, the editor, the « Ranger » menu, drag and drop. See folders.ts. */
let folders: ArchiveFolder[] = [];
const DRAG_TYPE = "application/x-archivist-key";

/** The folder shown: a folder id, "none" for the archives in no folder, "" for all of them. */
function shownFolder(): string {
  const value = new URLSearchParams(location.search).get("folder") ?? "";
  return value === "none" || folders.some(folder => folder.id === value) ? value : "";
}

function inScope(summary: ArchiveSummary): boolean {
  const tag = shownTag();
  if (tag && !hasTag(summary, tag)) return false;
  const shown = shownFolder();
  if (!shown) return true;
  const folder = folderOf(summary, folders);
  return shown === "none" ? !folder : folder?.id === shown;
}

function showFolder(scope: string): void {
  showList(scope, shownTag());
}

/**
 * Lists the archives of a folder scope (see shownFolder) carrying a tag ("" for any), as
 * conversations or as brins (the view stays as it is unless given).
 */
function showList(scope: string, tag: string, replace = false, view = shownView(), label = view ? shownLabel() : ""): void {
  const params = new URLSearchParams();
  if (scope) params.set("folder", scope);
  if (tag) params.set("tag", tag);
  if (view) params.set("view", view);
  if (view && label) params.set("label", label);
  if (!view) writeFiltersToParams(params, activeFilters);
  const address = params.size ? "?" + params.toString() : location.pathname;
  if (replace) history.replaceState(null, "", address);
  else history.pushState(null, "", address);
  void route();
}

function showChip(chip: HTMLElement, folder: ArchiveFolder | undefined): void {
  chip.hidden = !folder;
  if (!folder) return;
  chip.dataset.color = folder.color;
  chip.querySelector(".name")!.textContent = folder.name;
}

function renderFolders(archives: ArchiveSummary[], groups: Group[]): void {
  const counts = new Map<string, number>();
  let unfiled = 0;
  const parent = new Map(groups.flatMap(g => g.sources.map(s => [s.key, g.consultation.id] as const)));
  const counted = new Set<string>();
  // A consultation in a folder of its own counts there once, not where its conversations are.
  const own = new Map(groups.flatMap(g => {
    const folder = folderOf(g.consultation, folders);
    return folder ? [[g.consultation.id, folder.id] as const] : [];
  }));
  for (const id of own.values()) counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const summary of archives) {
    const folder = folderOf(summary, folders);
    const group = parent.get(summary.key);
    // With a consultation filed on its own: counted there, unless filed itself.
    if (group && own.has(group)) {
      if (folder) counts.set(folder.id, (counts.get(folder.id) ?? 0) + 1);
      continue;
    }
    if (group) {
      const marker = JSON.stringify([folder?.id, group]);
      if (counted.has(marker)) continue;
      counted.add(marker);
    }
    if (folder) counts.set(folder.id, (counts.get(folder.id) ?? 0) + 1);
    else unfiled++;
  }
  const shown = shownFolder();
  const entry = (scope: string, label: string, count: number, folder?: ArchiveFolder) => {
    const item = document.createElement("li");
    item.className = "folder-item" + (scope === "" ? " all" : scope === "none" ? " none" : "");
    if (folder) item.dataset.color = folder.color;
    const link = document.createElement("button");
    link.type = "button";
    link.className = "folder-link";
    link.dataset.folder = scope;
    if (scope === shown) link.setAttribute("aria-current", "true");
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.setAttribute("aria-hidden", "true");
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = label;
    const number = document.createElement("span");
    number.className = "count";
    number.textContent = String(count);
    link.append(dot, name, number);
    link.addEventListener("click", () => showFolder(scope));
    if (scope) dropTarget(link, scope === "none" ? undefined : scope);
    item.append(link);
    if (folder) {
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "folder-more";
      edit.textContent = "⋯";
      edit.title = "Renommer, changer la couleur ou supprimer";
      edit.setAttribute("aria-label", "Modifier le dossier « " + folder.name + " »");
      edit.addEventListener("click", () => openEditor(folder));
      item.append(edit);
    }
    return item;
  };
  byId("folder-list").replaceChildren(
    entry("", "Toutes les archives", archives.length - parent.size + groups.length),
    entry("none", "Sans dossier", unfiled),
    ...folders.map(folder => entry(folder.id, folder.name, counts.get(folder.id) ?? 0, folder))
  );
  const folder = folders.find(item => item.id === shown);
  const head = byId("folder-head");
  head.hidden = !shown;
  head.dataset.color = folder?.color ?? "";
  byId("folder-title").textContent = folder ? folder.name : "Sans dossier";
  byId("folder-edit").hidden = byId("folder-export").hidden = !folder;
}

function dropTarget(element: HTMLElement, folderId: string | undefined): void {
  element.addEventListener("dragover", event => {
    if (!event.dataTransfer?.types.includes(DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    element.classList.add("drop-target");
  });
  element.addEventListener("dragleave", () => element.classList.remove("drop-target"));
  element.addEventListener("drop", event => {
    element.classList.remove("drop-target");
    const key = event.dataTransfer?.getData(DRAG_TYPE);
    if (!key) return;
    event.preventDefault();
    const consultation = key.startsWith(CONSULTATION_DRAG) ? key.slice(CONSULTATION_DRAG.length) : undefined;
    void (consultation ? fileConsultation(consultation, folderId) : fileArchive(key, folderId)).then(() => renderList());
  });
}

/** What a dragged consultation's row carries, before its id. */
const CONSULTATION_DRAG = "consultation:";

/**
 * Whether the list shows a consultation by its own folder or tags (true, false), or as its
 * conversations are (undefined): its own folder, when it has one, decides where it is.
 */
function consultationPlace(consultation: Consultation): boolean | undefined {
  const shown = shownFolder();
  const tag = shownTag();
  const folder = folderOf(consultation, folders);
  if (folder) {
    // Its folder decides; it always has all its conversations, which follow it.
    if (shown && shown !== folder.id) return false;
    if (!tag || hasTag(consultation, tag)) return true;
    const keys = sourceKeys(consultation);
    return allArchives.some(summary => keys.has(summary.key) && hasTag(summary, tag));
  }
  return tag && hasTag(consultation, tag) && (shown === "" || shown === "none") ? true : undefined;
}

/** A consultation's row: renamed, filed, tagged and dragged as a conversation's. */
function wireConsultation(item: HTMLElement, group: Group): HTMLElement {
  const { consultation } = group;
  const find = <T extends Element>(selector: string) => item.querySelector(selector) as T;
  const folder = folderOf(consultation, folders);
  const chip = find<HTMLElement>(":scope > .archive-main > .row-labels > .folder-chip");
  showChip(chip, shownFolder() === folder?.id || !shownPrefs().folder ? undefined : folder);
  if (folder) {
    item.dataset.color = folder.color;
    chip.title = "Ouvrir le dossier « " + folder.name + " »";
    chip.addEventListener("click", event => {
      if (selecting) return;
      event.stopPropagation();
      showFolder(folder.id);
    });
  }
  const providerBadge = find<HTMLElement>(":scope > .archive-main > .row-labels > .provider");
  if (providerBadge) {
    providerBadge.title = "Filtrer sur les consultations";
    providerBadge.addEventListener("click", event => {
      if (selecting) return;
      event.stopPropagation();
      setActiveFilters({ ...activeFilters, type: activeFilters.type === "consultations" ? "" : "consultations" });
    });
  }
  const title = find<HTMLElement>(".title");
  const rename = find<HTMLElement>(".rename");
  rename.addEventListener("click", () => renameInPlace(title, rename, consultation.id, group.title, () => void renderList(),
    async value => {
      const row = await updateConsultation(consultation.id, each => {
        const next = value.trim().slice(0, 300);
        if ((each.title ?? "") === next) return false;
        if (next) each.title = next;
        else delete each.title;
        return true;
      });
      void backgroundSync();
      return row && { title: row.title || row.turns[0]?.question.slice(0, 110) || "" };
    }, { placeholder: "Laisser vide pour la première question", label: "Nom de la consultation", restored: "Première question rétablie" }));
  find<HTMLElement>(".tags").hidden = !shownPrefs().tags;
  tagEditor(find(".tags"), { key: consultation.id, ...(consultation.tags ? { tags: consultation.tags } : {}) }, item, async next => {
    const row = await setConsultationTags(consultation.id, next, knownTags());
    if (row) allConsultations = allConsultations.map(each => each.id === row.id ? row : each);
    void backgroundSync();
    return row && (row.tags ?? []);
  });
  const move = find<HTMLButtonElement>(".move");
  move.addEventListener("click", () => {
    const current = folderOf(consultation, folders)?.id;
    const choose = async (folderId: string | undefined) => {
      closeMoveMenu?.();
      await fileConsultation(consultation.id, folderId);
      void renderList();
    };
    const create = document.createElement("button");
    create.type = "button";
    create.className = "create";
    create.setAttribute("role", "menuitem");
    create.textContent = "+ Nouveau dossier…";
    create.addEventListener("click", () => {
      closeMoveMenu?.();
      openEditor(undefined, made => choose(made.id));
    });
    popMenu(move, CONSULTATION_DRAG + consultation.id, [
      menuItem("Avec ses conversations", current === undefined, () => void choose(undefined)),
      ...folders.map(each => menuItem(each.name, each.id === current, () => void choose(each.id), each.color)),
      create
    ]);
  });
  item.draggable = true;
  item.addEventListener("dragstart", event => {
    if (event.target !== item) return;
    event.dataTransfer?.setData(DRAG_TYPE, CONSULTATION_DRAG + consultation.id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    item.classList.add("dragging");
  });
  item.addEventListener("dragend", () => item.classList.remove("dragging"));
  return item;
}

/** Files a consultation in a folder of its own, or back with its conversations; says so. */
async function fileConsultation(id: string, folderId: string | undefined): Promise<void> {
  try {
    const row = await updateConsultation(id, each => {
      if ((each.folderId ?? undefined) === folderId) return false;
      if (folderId) each.folderId = folderId;
      else delete each.folderId;
      return true;
    });
    if (!row) throw new Error("Cette consultation n’existe plus.");
    const folder = folderOf(row, folders);
    const name = row.title || row.turns[0]?.question.slice(0, 110) || "";
    confirmation(folder ? "« " + name + " » rangée dans « " + folder.name + " »." : "« " + name + " » va avec ses conversations.");
    void backgroundSync();
  } catch (error) {
    status.textContent = "Rangement impossible : " + (error instanceof Error ? error.message : String(error));
  }
}

/** Files an archive, says so, and sends the change on to the backup. */
async function fileArchive(key: string, folderId: string | undefined): Promise<ArchiveSummary | undefined> {
  try {
    const summary = await moveArchive(key, folderId);
    if (!summary) throw new Error("Cette archive n’existe plus.");
    const folder = folderOf(summary, folders);
    confirmation(folder ? "« " + summary.title + " » rangée dans « " + folder.name + " »." : "« " + summary.title + " » n’est plus dans un dossier.");
    void backgroundSync();
    return summary;
  } catch (error) {
    status.textContent = "Rangement impossible : " + (error instanceof Error ? error.message : String(error));
    return undefined;
  }
}

/* Tags: on each archive (row and reader), and listed in the sidebar to filter by. See tags.ts. */
let allArchives: ArchiveSummary[] = [];
/** The consultations, for their tags and folders. */
let allConsultations: Consultation[] = [];
/** Each conversation’s dialogue with the Analyste, by the conversation’s key. */
let dialogues = new Map<string, Analysis>();

/** The tag the list is filtered by, "" for none. */
function shownTag(): string {
  return cleanTag(new URLSearchParams(location.search).get("tag") ?? "");
}

function showTag(tag: string): void {
  showList(shownFolder(), tag);
}

function knownTags(): string[] {
  return tagCounts([...allArchives, ...allConsultations]).map(tag => tag.name);
}

/** The sidebar's tags with their counts, and the names offered while typing a tag. */
function renderTags(): void {
  const tags = tagCounts([...allArchives, ...allConsultations]);
  const shown = shownTag();
  byId("tag-section").hidden = tags.length === 0;
  byId("tag-list").replaceChildren(...tags.map(({ name, count }) => {
    const item = document.createElement("li");
    item.className = "tag-item";
    const link = document.createElement("button");
    link.type = "button";
    link.className = "tag-link";
    if (sameTag(name, shown)) link.setAttribute("aria-current", "true");
    const label = document.createElement("span");
    label.className = "name";
    label.textContent = "#" + name;
    const number = document.createElement("span");
    number.className = "count";
    number.textContent = String(count);
    link.append(label, number);
    link.addEventListener("click", () => showTag(sameTag(name, shown) ? "" : name));
    const rename = document.createElement("button");
    rename.type = "button";
    rename.className = "tag-rename";
    rename.innerHTML = pencil;
    rename.title = "Renommer ce tag sur toutes les archives";
    rename.setAttribute("aria-label", "Renommer le tag #" + name);
    rename.addEventListener("click", () => renameTagInPlace(item, link, name));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "tag-delete";
    remove.textContent = "×";
    remove.title = "Retirer ce tag de toutes les archives";
    remove.setAttribute("aria-label", "Supprimer le tag #" + name);
    remove.addEventListener("click", () => void removeTag(name, count));
    item.append(link, rename, remove);
    return item;
  }));
  const options = tags.map(({ name }) => {
    const option = document.createElement("option");
    option.value = name;
    return option;
  });
  byId("known-tags").replaceChildren(...options);
  const filter = byId("tag-filter");
  filter.hidden = !shown;
  filter.querySelector(".tag-filter-name")!.textContent = "#" + shown;
}

function renameTagInPlace(item: HTMLElement, link: HTMLElement, name: string): void {
  const field = document.createElement("input");
  field.className = "tag-field";
  field.value = name;
  field.maxLength = 40;
  field.setAttribute("aria-label", "Nouveau nom du tag #" + name);
  item.classList.add("editing");
  link.hidden = true;
  link.after(field);
  field.focus();
  field.select();
  let settled = false;
  const finish = async (save: boolean) => {
    if (settled) return;
    settled = true;
    const to = cleanTag(field.value);
    field.remove();
    item.classList.remove("editing");
    link.hidden = false;
    if (!save || to === name) return;
    try {
      const changed = await renameTag(name, to);
      confirmation("Tag #" + name + " renommé #" + to + " sur " + plural(changed, "archive") + ".");
      if (sameTag(shownTag(), name)) showList(shownFolder(), to, true);
      else await renderList();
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

async function removeTag(name: string, count: number): Promise<void> {
  if (!await askUser({
    title: "Retirer le tag #" + name + " ?",
    text: ["Il est retiré de " + plural(count, "archive") + ". Les archives restent."],
    ok: "Retirer le tag",
    danger: true
  })) return;
  try {
    const changed = await deleteTag(name);
    confirmation("Tag #" + name + " retiré de " + plural(changed, "archive") + ".");
    if (sameTag(shownTag(), name)) showList(shownFolder(), "", true);
    else await renderList();
    void backgroundSync();
  } catch (error) {
    status.textContent = "Suppression impossible : " + (error instanceof Error ? error.message : String(error));
  }
}

/**
 * The tags of an archive in `box`: each one filters the list, × takes it off, « + Tag » opens a
 * field where Enter or a comma adds what was typed. `row`, when given, stops being draggable
 * while the field is open, so text can be selected in it.
 */
function tagEditor(box: HTMLElement, archive: { key: string; tags?: string[] }, row?: HTMLElement,
  store: (tags: string[]) => Promise<string[] | undefined> = async next => {
    const summary = await setTags(archive.key, next, knownTags());
    if (summary) allArchives = allArchives.map(item => item.key === summary.key ? summary : item);
    return summary && (summary.tags ?? []);
  }): void {
  let tags = archive.tags ?? [];
  const save = async (next: string[]): Promise<boolean> => {
    try {
      const saved = await store(next);
      if (!saved) throw new Error("Cette archive n’existe plus.");
      tags = saved;
      renderTags();
      void backgroundSync();
      return true;
    } catch (error) {
      status.textContent = "Tags impossibles à enregistrer : " + (error instanceof Error ? error.message : String(error));
      return false;
    }
  };
  // In a row without tags, « + Tag » sits by the title, shown as the row is pointed at: no empty line.
  const heading = row?.querySelector(":scope > .archive-main h2");
  const draw = (editingAt?: Element) => {
    heading?.querySelector(":scope > :is(.tag-add, .tag-input)")?.remove();
    box.replaceChildren(...tags.map(tag => {
      const pill = document.createElement("span");
      pill.className = "tag";
      const name = document.createElement("button");
      name.type = "button";
      name.className = "tag-name";
      name.textContent = "#" + tag;
      name.title = "Voir les archives avec ce tag";
      name.addEventListener("click", () => showTag(tag));
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "tag-remove";
      remove.textContent = "×";
      remove.setAttribute("aria-label", "Retirer le tag #" + tag);
      remove.addEventListener("click", () => void save(tags.filter(each => each !== tag)).then(() => draw()));
      pill.append(name, remove);
      return pill;
    }));
    if (tags.length >= MAX_TAGS) {
      if (row) row.draggable = true;
      return;
    }
    const holder = editingAt ?? (heading && !tags.length ? heading : box);
    const add = document.createElement("button");
    add.type = "button";
    add.className = "tag-add";
    add.textContent = "+ Tag";
    add.title = "Ajouter un tag à cette archive";
    add.addEventListener("click", event => {
      event.stopPropagation();
      type(add, holder);
    });
    holder.append(add);
    if (editingAt) type(add, holder);
  };
  const type = (button: HTMLButtonElement, holder: Element) => {
    const field = document.createElement("input");
    field.className = "tag-input";
    field.maxLength = 40;
    field.placeholder = "nouveau tag";
    field.setAttribute("list", "known-tags");
    field.setAttribute("aria-label", "Ajouter un tag");
    button.replaceWith(field);
    if (row) row.draggable = false;
    field.focus();
    let busy = false;
    const close = () => {
      if (row) row.draggable = true;
      draw();
    };
    const add = async (keepTyping: boolean) => {
      const tag = cleanTag(field.value);
      if (busy) return;
      if (!tag || hasTag({ tags }, tag)) {
        if (keepTyping) field.value = "";
        else close();
        return;
      }
      busy = true;
      const saved = await save([...tags, tag]);
      if (row) row.draggable = !(keepTyping && saved);
      draw(keepTyping && saved ? holder : undefined);
    };
    field.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === ",") {
        event.preventDefault();
        void add(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        busy = true;
        close();
      } else if (event.key === "Backspace" && !field.value && tags.length) {
        event.preventDefault();
        busy = true;
        void save(tags.slice(0, -1)).then(() => draw(holder));
      }
    });
    field.addEventListener("input", () => {
      if (!field.value.includes(",")) return;
      field.value = field.value.replace(/,/g, "");
      void add(true);
    });
    field.addEventListener("blur", () => {
      if (!busy) void add(false);
    });
  };
  draw();
}

/* The « Ranger » menu: one for the page, opened under the button that asked for it. */
const moveMenu = byId("move-menu");
let closeMoveMenu: (() => void) | undefined;

/**
 * The « Ranger » menu of one archive (a row, the reader) or of those selected in the list: their
 * folder checked when they share one. `moved` gets the archive filed when there is one.
 */
function openMoveMenu(button: HTMLButtonElement, filed: { key: string; folderId?: string } | { key: string; folderId?: string }[], moved: (summary?: ArchiveSummary) => void): void {
  const archives = Array.isArray(filed) ? filed : [filed];
  const ids = new Set(archives.map(archive => folderOf(archive, folders)?.id ?? ""));
  const current = ids.size === 1 ? [...ids][0] || undefined : null;
  const choose = async (folderId: string | undefined) => {
    closeMoveMenu?.();
    if (archives.length === 1) {
      const summary = await fileArchive(archives[0]!.key, folderId);
      if (summary) moved(summary);
      return;
    }
    await fileMany(archives.map(archive => archive.key), folderId);
    moved();
  };
  const create = document.createElement("button");
  create.type = "button";
  create.className = "create";
  create.setAttribute("role", "menuitem");
  create.textContent = "+ Nouveau dossier…";
  create.addEventListener("click", () => {
    closeMoveMenu?.();
    openEditor(undefined, folder => choose(folder.id));
  });
  popMenu(button, archives.map(archive => archive.key).join("\n"), [
    menuItem("Sans dossier", current === undefined, () => void choose(undefined)),
    ...folders.map(folder => menuItem(folder.name, folder.id === current, () => void choose(folder.id), folder.color)),
    create
  ]);
}

/** A choice of the menus: a dot (a folder's color), a name, checked or not (or « mixed », some of those selected). */
function menuItem(label: string, checked: boolean | "mixed", act: () => void, color?: FolderColor): HTMLButtonElement {
  const option = document.createElement("button");
  option.type = "button";
  option.setAttribute("role", "menuitemradio");
  option.setAttribute("aria-checked", String(checked));
  if (color) option.dataset.color = color;
  const dot = document.createElement("span");
  dot.className = "dot";
  dot.setAttribute("aria-hidden", "true");
  option.append(dot, label);
  option.addEventListener("click", act);
  return option;
}

/**
 * Shows the menu under `button` with `choices` (the « Ranger » and « Tags » menus share it):
 * arrows move in it, Escape, a click outside, a scroll or a resize close it. Pressed again for the
 * same thing (`id`), it closes.
 */
function popMenu(button: HTMLButtonElement, id: string, choices: HTMLElement[]): void {
  const reopen = closeMoveMenu && moveMenu.dataset.key === id && moveMenu.dataset.button === button.id;
  closeMoveMenu?.();
  if (reopen) return;
  moveMenu.replaceChildren(...choices);
  moveMenu.dataset.key = id;
  moveMenu.dataset.button = button.id;
  moveMenu.hidden = false;
  button.setAttribute("aria-expanded", "true");
  const box = button.getBoundingClientRect();
  const width = moveMenu.offsetWidth || 220;
  moveMenu.style.top = Math.round(box.bottom + 4) + "px";
  moveMenu.style.left = Math.round(Math.max(8, Math.min(box.left, innerWidth - width - 8))) + "px";
  const options = () => Array.from(moveMenu.querySelectorAll<HTMLElement>("button, input"));
  (options().find(option => option.getAttribute("aria-checked") === "true") ?? options()[0])?.focus();

  const outside = (event: Event) => {
    if (!moveMenu.contains(event.target as Node) && !event.composedPath().includes(button)) closeMoveMenu?.();
  };
  const keys = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      closeMoveMenu?.();
      button.focus();
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const list = options();
    const at = list.indexOf(document.activeElement as HTMLElement);
    list[(at + step + list.length) % list.length]?.focus();
  };
  const away = () => closeMoveMenu?.();
  document.addEventListener("pointerdown", outside, true);
  moveMenu.addEventListener("keydown", keys);
  addEventListener("scroll", away, { capture: true, once: true });
  addEventListener("resize", away, { once: true });
  closeMoveMenu = () => {
    moveMenu.hidden = true;
    delete moveMenu.dataset.key;
    delete moveMenu.dataset.button;
    button.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", outside, true);
    moveMenu.removeEventListener("keydown", keys);
    removeEventListener("scroll", away, { capture: true });
    removeEventListener("resize", away);
    closeMoveMenu = undefined;
  };
}

/* The folder editor: a name and a color, for a new folder or one to change. */
const editor = byId("folder-editor") as HTMLDialogElement;
const nameField = byId("folder-name") as HTMLInputElement;
let editing: ArchiveFolder | undefined;
let created: ((folder: ArchiveFolder) => void) | undefined;

byId("swatches").replaceChildren(...folderColors.map(color => {
  const label = document.createElement("label");
  label.className = "swatch";
  label.dataset.color = color;
  label.title = colorLabels[color];
  const input = document.createElement("input");
  input.type = "radio";
  input.name = "folder-color";
  input.value = color;
  input.setAttribute("aria-label", colorLabels[color]);
  const dot = document.createElement("span");
  dot.className = "dot";
  dot.setAttribute("aria-hidden", "true");
  label.append(input, dot);
  return label;
}));

// The color's name beside the swatches: colors alone are not enough to tell them apart.
const swatchName = document.createElement("span");
swatchName.id = "swatch-name";
editor.querySelector(".swatches legend")!.append(swatchName);
const showSwatchName = () => { swatchName.textContent = "· " + colorLabels[chosenColor()]; };
byId("swatches").addEventListener("change", showSwatchName);

function chosenColor(): FolderColor {
  return (editor.querySelector<HTMLInputElement>('input[name="folder-color"]:checked')?.value ?? folderColors[0]) as FolderColor;
}

function openEditor(folder?: ArchiveFolder, then?: (folder: ArchiveFolder) => void): void {
  editing = folder;
  created = then;
  byId("folder-editor-title").textContent = folder ? "Modifier le dossier" : "Nouveau dossier";
  byId("folder-save").textContent = folder ? "Enregistrer" : "Créer";
  byId("folder-delete").hidden = !folder;
  byId("folder-error").textContent = "";
  nameField.value = folder?.name ?? "";
  // A new folder takes the first color no folder has yet.
  const used = new Set(folders.map(item => item.color));
  const color = folder?.color ?? folderColors.find(item => !used.has(item)) ?? folderColors[0];
  editor.querySelector<HTMLInputElement>(`input[value="${color}"]`)!.checked = true;
  showSwatchName();
  editor.showModal();
  nameField.focus();
  nameField.select();
}

byId("new-folder").addEventListener("click", () => openEditor());
byId("folder-edit").addEventListener("click", () => {
  const folder = folders.find(item => item.id === shownFolder());
  if (folder) openEditor(folder);
});
byId("folder-cancel").addEventListener("click", () => editor.close());
byId("folder-form").addEventListener("submit", event => {
  event.preventDefault();
  void (async () => {
    try {
      const folder = editing
        ? await editFolder(editing.id, { name: nameField.value, color: chosenColor() })
        : await createFolder(nameField.value, chosenColor());
      editor.close();
      folders = await listFolders();
      confirmation(editing ? "Dossier « " + folder.name + " » modifié." : "Dossier « " + folder.name + " » créé.");
      if (created) await created(folder);
      void backgroundSync();
      await renderList();
    } catch (error) {
      byId("folder-error").textContent = error instanceof Error ? error.message : String(error);
    }
  })();
});
byId("folder-delete").addEventListener("click", () => {
  const folder = editing;
  if (!folder) return;
  void listArchives().then(async archives => {
    const count = archives.filter(item => folderOf(item, folders)?.id === folder.id).length;
    if (!await askUser({
      title: "Supprimer le dossier « " + folder.name + " » ?",
      text: [count ? (count > 1 ? "Ses " + count + " archives restent, dans" : "Son archive reste, dans") + " « Sans dossier »." : "Il est vide."],
      ok: "Supprimer le dossier",
      danger: true
    })) return;
    await deleteFolder(folder.id);
    editor.close();
    confirmation("Dossier « " + folder.name + " » supprimé.");
    void backgroundSync();
    if (shownFolder() === folder.id) showFolder("");
    else await renderList();
  });
});

byId("tag-clear").addEventListener("click", () => showTag(""));
byId("folder-export").addEventListener("click", () => {
  const folder = folders.find(item => item.id === shownFolder());
  if (folder) void exportFolder(folder, byId("folder-export") as HTMLButtonElement);
});

/** Every archive of the folder in one ZIP, with folders.json: « Importer une archive » files them back. */
async function exportFolder(folder: ArchiveFolder, button: HTMLButtonElement): Promise<void> {
  const archives = (await listArchives()).filter(item => folderOf(item, folders)?.id === folder.id);
  if (!archives.length) {
    status.textContent = "Le dossier « " + folder.name + " » est vide.";
    return;
  }
  await exportArchives(archives, [folder], safeFilename(folder.name, "dossier"), button,
    "Dossier « " + folder.name + " » exporté : " + plural(archives.length, "archive") + ".");
}

/** Archives in one ZIP under `root`, with the folders they are in: « Importer une archive » files them back. */
async function exportConsultation(row: Consultation, button: HTMLButtonElement) {
  const keys = sourceKeys(row);
  const archives = (await listArchives()).filter(a => keys.has(a.key));
  if (archives.length < keys.size && !confirm("Certaines conversations sont indisponibles. Exporter les réponses conservées et les conversations disponibles ?")) return;
  const folders = (await listFolders()).filter(folder => archives.some(a => folderOf(a, [folder])));
  await exportArchives(archives, folders, "consultation-" + new Date().toISOString().slice(0, 10), button, "Consultation exportée", row);
}

async function exportArchives(archives: ArchiveSummary[], filedIn: ArchiveFolder[], root: string, button: HTMLButtonElement, done: string, consultation?: Consultation): Promise<void> {
  const label = button.textContent;
  button.disabled = true;
  try {
    const entries: ZipEntry[] = [];
    const used = new Set<string>();
    for (const [index, summary] of archives.entries()) {
      button.textContent = "Préparation… " + (index + 1) + "/" + archives.length;
      const { archive, files } = await load(summary.key);
      const base = archiveBaseName(new Date(archive.updatedAt), archive.provider, archive.conversation.title);
      let name = base;
      for (let n = 2; used.has(name); n++) name = base + "-" + n;
      used.add(name);
      entries.push(...await zipEntries(archive, root + "/" + name, true, assets(archive, files)));
    }
    if (consultation) entries.push(textEntry(root + "/" + CONSULTATIONS_FILE,
      serializeConsultations([{ ...consultation, updatedAt: consultation.updatedAt ?? new Date().toISOString() }])));
    if (filedIn.length) entries.push(textEntry(root + "/folders.json", serializeFolders(filedIn)));
    save(root + ".zip", "application/zip", writeStoredZip(entries));
    confirmation(done);
  } catch (error) {
    if (consultation) alert("Export impossible — " + String(error));
    status.textContent = "Export impossible : " + (error instanceof Error ? error.message : String(error));
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

/* Checking and updating archives from here: see refresh.ts. */
type Line = { text: string; failed?: boolean; running?: boolean; behind?: boolean; startedAt?: number };
type Run = "check" | "update";
let session: RefreshSession | undefined;
/** Each archive's last check or update line; kept across renders of the list, which saves trigger. */
const refreshLines = new Map<string, Line>();
const refreshDismissTimers = new Map<string, ReturnType<typeof setTimeout>>();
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
  void listArchives().then(async archives => {
    const chosen = pick(archives.filter(inScope).filter(canRefreshArchive));
    if (!chosen.length || !await askUser({ title: ask(chosen.length), text: [WINDOW_NOTE], ok: kind === "check" ? "Vérifier" : "Mettre à jour" })) return;
    if (!session) void runSession(kind, chosen, button);
  });
}

runButtons.check.addEventListener("click", () => startOrStop("check", runButtons.check, archives => archives,
  count => "Vérifier si " + (count > 1 ? count + " conversations ont" : "la conversation a") + " de nouveaux messages ? Rien n’est enregistré."));
runButtons.update.addEventListener("click", () => startOrStop("update", runButtons.update, archives => archives,
  count => "Mettre à jour " + plural(count, "conversation") + " ? Comptez quelques secondes par conversation."));
runButtons.behind.addEventListener("click", () => startOrStop("update", runButtons.behind, archives => archives.filter(item => behind.has(item.key)),
  count => "Mettre à jour " + plural(count, "conversation") + (count > 1 ? " qui ont" : " qui a") + " du nouveau ?"));

function showRefresh(item: HTMLElement): void {
  const text = item.querySelector<HTMLElement>(":scope > .archive-main > .refresh-status");
  const button = item.querySelector<HTMLButtonElement>(":scope > .actions > .refresh");
  if (!text || !button) return;
  const line = refreshLines.get(item.dataset.key ?? "");
  const isRunning = Boolean(line?.running);
  text.hidden = !line;
  text.classList.toggle("failed", Boolean(line?.failed));
  text.classList.toggle("running", isRunning);
  text.classList.toggle("behind", Boolean(line?.behind));
  item.classList.toggle("refreshing", isRunning);
  if (isRunning && line) {
    const label = Object.assign(document.createElement("span"), { className: "refresh-label", textContent: line.text });
    const secs = line.startedAt ? Math.floor((Date.now() - line.startedAt) / 1000) : 0;
    const elapsed = Object.assign(document.createElement("span"), { className: "refresh-elapsed", textContent: secs >= 2 ? "· " + secs + " s" : "" });
    text.replaceChildren(label, elapsed);
    button.textContent = "Arrêter";
    button.disabled = false;
    button.classList.add("stopping");
  } else {
    text.textContent = line?.text ?? "";
    button.textContent = "Mettre à jour";
    button.disabled = Boolean(session);
    button.classList.remove("stopping");
  }
  button.classList.toggle("wanted", !isRunning && behind.has(item.dataset.key ?? ""));
}

function showRunButtons(): void {
  const relayActive = hasRelayPlugin();
  const anyRefreshable = relayActive || shownSummaries.some(canRefreshArchive);
  const menu = byId("refresh-menu");
  menu.hidden = !anyRefreshable;
  runButtons.check.hidden = !relayActive;
  runButtons.update.hidden = !anyRefreshable;
  const labels = { check: "Vérifier les nouveaux messages", update: "Tout mettre à jour", behind: "Mettre à jour celles qui ont du nouveau (" + behind.size + ")" };
  for (const [name, button] of Object.entries(runButtons) as [keyof typeof runButtons, HTMLButtonElement][]) {
    if (button.dataset.running) continue;
    button.textContent = labels[name];
    button.disabled = Boolean(session);
  }
  runButtons.behind.hidden = !relayActive || !behind.size;
}

async function runSession(kind: Run, archives: ArchiveSummary[], button?: HTMLButtonElement): Promise<void> {
  if (session) return;
  const current = session = new RefreshSession();
  let activeKey = "";
  const ticker = setInterval(() => {
    if (!activeKey) return;
    const line = refreshLines.get(activeKey);
    if (!line?.running || !line.startedAt) return;
    const elapsed = list.querySelector<HTMLElement>(`.archive[data-key="${CSS.escape(activeKey)}"] .refresh-elapsed`);
    const secs = Math.floor((Date.now() - line.startedAt) / 1000);
    if (elapsed && secs >= 2) elapsed.textContent = "· " + secs + " s";
  }, 1000);
  let done = 0;
  let changed = 0;
  let failed = 0;
  try {
    if (button) {
      button.dataset.running = "true";
      button.textContent = kind === "check" ? "Arrêter la vérification" : "Arrêter la mise à jour";
    }
    showRunButtons();
    if (button) button.disabled = false;
    list.querySelectorAll<HTMLElement>(".archive[data-key]").forEach(showRefresh);
    for (const [position, summary] of archives.entries()) {
      const prefix = archives.length > 1 ? position + 1 + "/" + archives.length + " · " : "";
      const rowStartedAt = Date.now();
      activeKey = summary.key;
      const show = (line: Line) => {
        const prevTimer = refreshDismissTimers.get(summary.key);
        if (prevTimer) {
          clearTimeout(prevTimer);
          refreshDismissTimers.delete(summary.key);
        }
        const next: Line = line.running ? { ...line, startedAt: rowStartedAt } : line;
        refreshLines.set(summary.key, next);
        const item = list.querySelector<HTMLElement>(`.archive[data-key="${CSS.escape(summary.key)}"]`);
        if (item) showRefresh(item);
        if (!line.running && !line.failed && !line.behind && (line.text === "Déjà à jour." || line.text === "Aucun nouveau message.")) {
          refreshDismissTimers.set(summary.key, setTimeout(() => {
            refreshDismissTimers.delete(summary.key);
            if (refreshLines.get(summary.key) !== next) return;
            refreshLines.delete(summary.key);
            const rowEl = list.querySelector<HTMLElement>(`.archive[data-key="${CSS.escape(summary.key)}"]`);
            if (rowEl) showRefresh(rowEl);
          }, 5000));
        }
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
          if (outcome.update.added + outcome.update.edited + outcome.update.superseded + (outcome.update.refreshed ?? 0) + (outcome.update.restored ?? 0)) changed++;
        }
        show({ text: refreshText(outcome), failed: outcome.status === "failed" });
      }
    }
  } finally {
    clearInterval(ticker);
    activeKey = "";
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
  if (!await askUser({
    title: "Supprimer définitivement l’archive « " + summary.title + " » ?",
    text: [formatBytes(summary.sizeBytes) + ". Sa copie de sauvegarde sera retirée aussi. La conversation d’origine n’est pas touchée."],
    ok: "Supprimer",
    danger: true
  })) return;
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

/** The format list and its button: « Copier » when the format goes to the clipboard. */
function wireExporter(exporter: HTMLElement, key: string): void {
  const select = exporter.querySelector("select")!;
  const button = exporter.querySelector("button")!;
  // « avec l’Analyste », where the conversation has a dialogue with it: unticked, the export is raw.
  const choice = document.createElement("label");
  choice.className = "export-analyst";
  choice.title = "Joint le dialogue avec l’Analyste : au ZIP (restaurable), en annexe du Markdown et du Format IA";
  const box = document.createElement("input");
  box.type = "checkbox";
  choice.append(box, " avec l’Analyste");
  choice.hidden = true;
  const known = dialogues.get(key);
  const show = (dialogue?: Analysis) => { choice.hidden = !dialogue?.turns.length && !dialogue?.decisions?.length; };
  if (known) show(known);
  else void readAnalysis(key).then(show).catch(() => {});
  exporter.append(choice);
  const formats = () => {
    button.textContent = select.value === "ai-copy" ? "Copier" : "Exporter";
    box.disabled = select.value === "json" || select.value === "html";
  };
  select.addEventListener("change", formats);
  formats();
  button.addEventListener("click", () => void runExport(key, select.value as Format, button, box.checked && !box.disabled && !choice.hidden));
}

/** The dialogue with the Analyste, after the conversation: its questions, its answers, the decisions. */
function analystAppendix(dialogue: Analysis): string {
  const turns = dialogue.turns.map(turn => {
    const answer = turn.answers[0];
    return "### " + turn.question.split("\n")[0]!.slice(0, 120) + "\n\n" + turn.question + "\n\n" +
      (answer ? "**Réponse de l’Analyste (" + answerName(answer) + ")**\n\n" + (answer.markdown.trim() || "_(sans réponse)_") : "");
  });
  const decisions = dialogue.decisions?.length ? ["### Décisions confirmées", "", ...dialogue.decisions.map(text => "- " + text)].join("\n") : "";
  return "\n\n---\n\n## Dialogue avec l’Analyste\n\n" + [...turns, decisions].filter(Boolean).join("\n\n") + "\n";
}

const tokenCount = (text: string) => "≈ " + estimateTokens(text).toLocaleString("fr-FR") + " tokens";

async function runExport(key: string, format: Format, button: HTMLButtonElement, withAnalyst = false, numbers?: number[]): Promise<void> {
  button.disabled = true;
  const label = button.textContent;
  button.textContent = "Préparation…";
  try {
    const { archive: full, files } = await load(key);
    const { archive, excerpt, partial } = numbers?.length ? sliceArchive(full, numbers) : { archive: full, excerpt: undefined, partial: false };
    const base = archiveBaseName(new Date(archive.updatedAt), archive.provider, archive.conversation.title) + (excerpt ? excerptFilenameSuffix(excerpt) : "");
    const dialogue = withAnalyst ? (await analysisRecords()).find(row => row.key === key && !row.deleted) : undefined;
    const appendix = dialogue ? analystAppendix(dialogue) : "";
    const scopeText = excerpt ? " (" + excerptLabel(excerpt).replace(/^Extrait : /, "") + ")" : "";
    if (format === "zip") {
      // Its folder goes with it, so that importing it elsewhere files it in the same one.
      const folder = folderOf(archive, await listFolders());
      const extra = folder ? [textEntry(base + "/folders.json", serializeFolders([folder]))] : [];
      if (dialogue) {
        // The dialogue, and the conversation held with the Analyste beside it: restored together.
        extra.push(textEntry(base + "/analyses.json", serializeAnalyses([dialogue])));
        for (const [n, thread] of [...analysisThreads([dialogue])].entries()) {
          const held = await load(thread).catch(() => undefined);
          if (held) extra.push(...await zipEntries(held.archive, base + "-analyste" + (n ? "-" + (n + 1) : ""), true, assets(held.archive, held.files)));
        }
      }
      save(base + ".zip", "application/zip", await exportZip(archive, base, true, assets(archive, files), false, extra, excerpt));
      confirmation((partial ? "Extrait ZIP enregistré" : "ZIP complet enregistré") + scopeText + ".");
    }
    if (format === "markdown") {
      save(base + ".md", "text/markdown", exportMarkdown(archive, excerpt) + appendix);
      confirmation((partial ? "Extrait Markdown enregistré" : "Markdown enregistré") + scopeText + ".");
    }
    if (format === "ai") {
      const text = exportForAi(full, excerpt ? { numbers: excerpt.numbers } : undefined) + appendix;
      save(base + ".ia.md", "text/markdown", text);
      confirmation((partial ? "Extrait au format IA enregistré" : "Format IA enregistré") + scopeText + " · " + tokenCount(text) + ".");
    }
    if (format === "ai-copy") {
      const text = exportForAi(full, excerpt ? { numbers: excerpt.numbers } : undefined) + appendix;
      await navigator.clipboard.writeText(text);
      confirmation((partial ? "Extrait copié au format IA" : "Conversation copiée au format IA") + scopeText + " · " + tokenCount(text) + ". Collez-la dans une conversation avec une IA.");
    }
    if (format === "json") {
      save(base + ".json", "application/json", exportJson(archive, excerpt));
      confirmation((partial ? "Extrait JSON enregistré" : "JSON enregistré") + scopeText + ".");
    }
    if (format === "html") {
      // One self-contained file: images travel inside it as data URLs.
      const page = offlineHtml(relinked(archive, files, file => "data:" + file.mime + ";base64," + bytesToBase64(new Uint8Array(file.bytes))), excerpt);
      save(base + ".html", "text/html", page);
      confirmation((partial ? "Extrait HTML enregistré" : "HTML autonome enregistré") + scopeText + ".");
    }
  } catch (error) {
    const prefix = format === "ai-copy" ? "Copie impossible : " : "Export impossible : ";
    confirmation(prefix + (error instanceof Error ? error.message : String(error)), true);
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

/* « Répondre »: messages sent into the real conversation, from the reader. See relay.ts. */

/** Where a new conversation goes once archived: the folder and tag shown when it was started. */
let composePlace = { folder: "", tag: "" };

/** The reader's shadow root: the archive's page, the « Répondre » field at the end of its column. */
function readerRoot(): ShadowRoot {
  const content = byId("reader-content");
  if (content.shadowRoot) return content.shadowRoot;
  const shadow = content.attachShadow({ mode: "open" });
  applyTranslations(shadow);
  observeTranslations(shadow);
  return shadow;
}

/**
 * The reader without an archive: a new conversation. The site to ask, the question in the
 * middle of the page, the model, and where to file it; the first message makes it a thread.
 */
/**
 * Who the first question goes to, on its page: a moteur each, with the model and power asked of it.
 * One makes a conversation; two or more, a consultation (the same moteur may come twice, set otherwise).
 */
interface Pick { engineId: string; model?: string; power?: string; excludedMedia?: string[] }

/** « Claude · Opus · Haute » when set, else « Claude »; « Claude (2) » for a second one set alike. */
function pickLabel(pick: Pick): string {
  const label = (each: Pick) => {
    const engine = composable().find(item => item.id === each.engineId);
    return engine ? choiceLabel(engine, { ...(each.model ? { model: each.model } : {}), ...(each.power ? { power: each.power } : {}) }) : each.engineId;
  };
  const own = label(pick);
  const index = composePicks.indexOf(pick);
  const before = composePicks.slice(0, Math.max(0, index)).filter(each => label(each) === own).length;
  return before ? own + " (" + (before + 1) + ")" : own;
}

/** « A, B et C ». */
function listed(names: string[]): string {
  return names.length > 1 ? names.slice(0, -1).join(", ") + " et " + names.at(-1) : names[0] ?? "";
}


/**
 * A moteur added: with the settings it was used with last. Already asked: the same settings would
 * make no sense, so another model is offered, and its panel opens at once.
 */
function addPick(choice: WhoChoice, replacing?: number): { pick: Pick; settle: boolean } {
  const others = composePicks.filter((_, index) => index !== replacing);
  const twice = others.some(each => each.engineId === choice.engineId);
  const last = recentChoices().find(each => each.engineId === choice.engineId);
  const pick: Pick = choice.model || choice.power ? { ...choice } : { engineId: choice.engineId, ...(last?.model ? { model: last.model } : {}), ...(last?.power ? { power: last.power } : {}) };
  if (twice && !choice.model) {
    const engine = composable().find(each => each.id === choice.engineId);
    const taken = others.filter(each => each.engineId === choice.engineId).map(each => each.model ?? engine?.model);
    const other = engine && knownModels(engine).find(model => !taken.includes(model));
    if (other) pick.model = other;
    else delete pick.model;
  }
  return { pick, settle: twice };
}

/** The panel to open as the page is drawn again: a voice to settle, or the search. */
let composeOpen: number | "search" | undefined;

async function openComposer(wanted: string, folder: string, tag: string): Promise<void> {
  const asked = wanted.split(",").map(each => engineFrom(each)).filter((each): each is Engine => !!each);
  // The same moteurs as on the page shown: their settings stay; otherwise each with its last ones.
  if (composePicks.map(each => each.engineId).join() !== asked.map(each => each.id).join()) {
    composePicks = [];
    for (const each of asked) composePicks.push(addPick({ engineId: each.id }).pick);
  }
  const multi = composePicks.length > 1;
  const engine = asked[0];
  const provider = (engine ? engine.site ?? HELD : wanted) as ArchiveSummary["provider"];
  const draft = relayText.value;
  // Read first, then switch in one go: closing the reader shows the list, which must not flash by.
  [folders, allArchives] = await Promise.all([listFolders().catch(() => folders), listArchives().catch(() => allArchives)]);
  // The panels beside a conversation go with it.
  closeReaderAnalyst();
  closeMemoryPanel();
  closeReader();
  byId("list-view").hidden = true;
  reader.hidden = false;
  const kind = multi ? "Nouvelle consultation" : "Nouvelle conversation";
  document.title = kind + " · Mes archives";
  byId("reader-title").textContent = kind;
  reader.querySelector(".reader-actions")!.replaceChildren();
  const names = composePicks.map(each => composable().find(item => item.id === each.engineId)?.name ?? each.engineId);
  const name = multi ? composePicks.length > 3 ? composePicks.length + " moteurs" : listed(new Set(names).size < names.length ? composePicks.map(pickLabel) : names)
    : engine?.name ?? providers[provider] ?? provider;
  const style = document.createElement("style");
  style.textContent = readerStyles;
  const main = document.createElement("main");
  main.className = "composing";
  main.innerHTML = '<div class="thread"><div class="heading"><div class="compose-eyebrow compose-only"></div><h1></h1><p class="compose-only"></p></div></div>';
  main.querySelector(".compose-eyebrow")!.textContent = kind;
  const thread = main.querySelector(".thread")!;
  main.querySelector("h1")!.textContent = "Que voulez-vous demander à " + name + " ?";
  const root = readerRoot();
  endBrins();
  root.replaceChildren(style, main);
  const local = !multi && engine && engine.kind !== "relay";
  if (relay && (multi || local || relay.archive.key || relay.archive.provider !== provider || composerSetup?.session !== relay || composerSetup.engineId !== engine?.id)) endRelay();
  if (talk && (multi || !local || talk.key || talk.session)) endRelay();
  const intro = main.querySelector(".heading p")!;
  if (!engine) {
    intro.textContent = composable().length ? "Ce site ne permet pas encore d’ouvrir une conversation d’ici." : "Aucun moteur ne peut répondre ici : déclarez un modèle local ou une API dans Paramètres → Moteurs.";
    return;
  }
  const only = composePicks[0];
  const model = only?.model ?? engine.model, power = only?.power ?? engine.power;
  if (multi) {
    intro.textContent = "Une consultation : chacun répond dans sa propre conversation, et les réponses s’affichent côte à côte dans une seule archive.";
    localStorage.setItem(LAST_PICKS, JSON.stringify(composePicks));
  } else if (local) {
    const where = isLocalUrl(engine.url) ? "sur cette machine" : "depuis " + (URL.parse(engine.url ?? "")?.host ?? engine.url);
    intro.textContent = "La conversation est tenue ici, dans Brinfolio : " + name + " répond " + where +
      (model ? " avec " + model : "") + ", et chaque réponse est gardée telle qu’il l’a écrite.";
    if (talk) talk.engineId = engine.id;
    else talk = { key: undefined, engineId: engine.id };
    if (only?.model) talk.model = only.model;
    else delete talk.model;
    if (only?.power) talk.power = only.power;
    else delete talk.power;
  } else {
    const fixed = [model, power].filter(Boolean).join(" · ");
    intro.textContent = "La conversation s’ouvre sur " + new URL(newConversationUrls[provider]!).host +
      (fixed ? " avec " + fixed : "") + " dans une fenêtre en arrière-plan, et s’archive à chaque réponse.";
  }
  if (!multi) {
    localStorage.setItem(LAST_SITE, engineParam(engine));
    localStorage.removeItem(LAST_PICKS);
  }
  if (!multi && !local) {
    relay ??= freshRelaySession(provider);
    composerSetup = { session: relay, engineId: engine.id, ...(model ? { model } : {}), ...(power ? { power } : {}) };
  }
  mountRelay(root, multi ? "Écrire à tous…" : "Écrire à " + name + "…", "", "Écrire à " + name, true);
  relayForm.classList.toggle("multi", multi);
  relayForm.classList.add("picks");
  const chosenPlace = () => ({ folder: composeControls?.folder.value ?? folder, tag: cleanTag(composeControls?.tag.value ?? tag) });
  /** The page again, for other voices: the draft, the folder and the tag stay. */
  const recompose = (picks: Pick[], open?: number | "search") => {
    if (relay?.sending || talk?.session || !picks.length) return;
    composePicks = picks;
    composeOpen = open;
    const chosen = chosenPlace();
    const next = picks.map(each => engineParam(composable().find(item => item.id === each.engineId)!)).join(",");
    const params = new URLSearchParams({ new: next });
    if (chosen.folder) params.set("folder", chosen.folder);
    if (chosen.tag) params.set("tag", chosen.tag);
    history.replaceState(null, "", "?" + params.toString());
    void openComposer(next, chosen.folder, chosen.tag);
  };
  relayForm.querySelector(".compose-voices")?.remove();
  relayForm.querySelector(".compose-place")?.remove();
  relayForm.querySelector(".relay-model-wrap")!.before(voicesRow(recompose));
  relayForm.querySelector(".relay-box")!.append(composePlaceRow(folder, tag));
  relayText.value = draft;
  relayText.focus();
  // A gathered text (a folio, …) waits under its first line: the question goes there.
  if (composeCaret !== undefined && draft) relayText.setSelectionRange(composeCaret, composeCaret);
  composeCaret = undefined;
  const open = composeOpen;
  composeOpen = undefined;
  if (open === "search") relayForm.querySelector<HTMLElement>(".compose-add")?.click();
  else if (open !== undefined) relayForm.querySelectorAll<HTMLElement>(".compose-voice")[open]?.click();
}

/** The voices, in the composer's tools: each opens « Qui répond » for it; « ＋ Ajouter » finds another. */
function voicesRow(recompose: (picks: Pick[], open?: number | "search") => void): HTMLElement {
  const row = document.createElement("span");
  row.className = "compose-voices";
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", "Destinataires");
  composePicks.forEach((pick, index) => {
    const engine = composable().find(each => each.id === pick.engineId);
    if (!engine) return;
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "compose-voice";
    chip.dataset.engine = engine.id;
    chip.dataset.tone = engineTone(engine);
    chip.setAttribute("aria-haspopup", "dialog");
    chip.setAttribute("aria-expanded", "false");
    const label = pickLabel(pick);
    const meta = label.slice(engine.name.length).replace(/^ · /, "");
    chip.append(engineIcon(engine, 15), engine.name);
    if (meta) {
      const small = document.createElement("span");
      small.className = "compose-voice-meta";
      small.textContent = meta;
      chip.append(small);
    }
    chip.title = "Modèle et puissance de " + label;
    chip.addEventListener("click", () => openPickWho(index, chip, recompose));
    row.append(chip);
  });
  const add = document.createElement("button");
  add.type = "button";
  add.className = "compose-add";
  add.textContent = "＋ Ajouter";
  add.title = "Poser aussi la question à un autre moteur, ou au même réglé autrement";
  add.setAttribute("aria-haspopup", "dialog");
  add.setAttribute("aria-expanded", "false");
  add.addEventListener("click", () => openEngineSearch(add, undefined, recompose));
  row.append(add);
  return row;
}

/** « ＋ Ajouter », or « Changer de moteur… » for a voice: the search, above the composer. */
function openEngineSearch(anchor: HTMLElement, replacing: number | undefined, recompose: (picks: Pick[], open?: number | "search") => void): void {
  let box = relayForm.querySelector<HTMLElement>("#engine-search");
  if (box && !box.hidden && anchor.getAttribute("aria-expanded") === "true") return closeEngineSearch();
  closeModels();
  if (!box) {
    box = document.createElement("div");
    box.id = "engine-search";
    box.className = "engine-search";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Ajouter un moteur");
    relayForm.querySelector(".relay-box")!.prepend(box);
  }
  box.hidden = false;
  placeWho(box);
  anchor.setAttribute("aria-expanded", "true");
  const add = addEngineLink();
  add.addEventListener("click", event => {
    event.preventDefault();
    history.pushState(null, "", add.getAttribute("href")!);
    void route();
  });
  drawEngineSearch(box, {
    engines: composable(),
    known: knownModels,
    add,
    title: replacing === undefined ? "Ajouter un moteur" : "Changer de moteur",
    choose: choice => {
      closeEngineSearch();
      const { pick, settle } = addPick(choice, replacing);
      const picks = [...composePicks];
      if (replacing === undefined) picks.push(pick);
      else picks[replacing] = pick;
      recompose(picks, settle ? (replacing ?? picks.length - 1) : undefined);
    },
    cancel: () => {
      closeEngineSearch();
      anchor.focus();
    }
  });
}

function closeEngineSearch(): void {
  const box = relayForm.querySelector<HTMLElement>("#engine-search");
  if (box) box.hidden = true;
  relayForm.querySelectorAll(".compose-add, .compose-voice").forEach(each => each.setAttribute("aria-expanded", "false"));
}

/** « Qui répond » for one voice: its model and power only; « Changer de moteur… », « Retirer ». */
function openPickWho(index: number, chip: HTMLElement, recompose: (picks: Pick[], open?: number | "search") => void): void {
  const box = relayForm.querySelector<HTMLElement>("#relay-who")!;
  const again = !box.hidden && chip.getAttribute("aria-expanded") === "true";
  closeModels();
  closeEngineSearch();
  if (again) return;
  const pick = composePicks[index];
  const engine = composable().find(each => each.id === pick?.engineId);
  if (!pick || !engine) return;
  box.hidden = false;
  placeWho(box);
  chip.setAttribute("aria-expanded", "true");
  const link = (text: string, act: () => void, className = "who-link") => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = text;
    button.addEventListener("click", act);
    return button;
  };
  const links = [link("Changer de moteur…", () => {
    closeModels();
    openEngineSearch(chip, index, recompose);
  })];
  if (composePicks.length > 1) links.push(link("Retirer", () => {
    closeModels();
    recompose(composePicks.filter((_, at) => at !== index));
  }, "who-link danger"));
  drawWho(box, {
    engines: [engine],
    choice: { engineId: pick.engineId, ...(pick.model ? { model: pick.model } : {}), ...(pick.power ? { power: pick.power } : {}) },
    once: false,
    noOnce: true,
    footLinks: links,
    // A first question: nothing received yet, nothing of a conversation to join (media may be toggled per voice).
    context: {
      chosen: [],
      excludedMedia: pick.excludedMedia ?? [],
      load: async each => {
        const base = await (each.kind === "relay" ? siteOwnContext(undefined) : talkContext(each, undefined, undefined));
        const media = relayMedia.getAttachments().map(mediaMeta);
        return { ...base, ...(media.length ? { media } : {}) };
      }
    },
    models: async each => (await openEngine(each).models()).models.map(({ label, detail }) => ({ label, ...(detail ? { detail } : {}) })),
    siteMenu: knownMenu,
    reread: rereadSiteModels,
    preview: async each => composePicks.length > 1
      ? { title: "Une voix de la consultation.", text: each.name + " répond dans sa propre conversation, avec le modèle et la puissance choisis ici." }
      : each.kind === "relay"
        ? { title: "Une nouvelle conversation.", text: "Sur " + (providers[each.site!] ?? each.name) + ", avec le modèle et la puissance choisis ici, réglés sur le site avant l’envoi." }
        : { title: "Une conversation tenue ici.", text: each.name + " répond avec le modèle et la puissance choisis ici." },
    diagnose: each => void diagnoseSite(freshRelaySession(each.site!)),
    use: choice => {
      closeModels();
      const picks = [...composePicks];
      picks[index] = {
        engineId: choice.engineId,
        ...(choice.model ? { model: choice.model } : {}),
        ...(choice.power ? { power: choice.power } : {}),
        ...(choice.excludedMedia?.length ? { excludedMedia: choice.excludedMedia } : {})
      };
      recompose(picks);
    },
    cancel: () => {
      closeModels();
      chip.focus();
    }
  });
}

/** The first question to several voices: the consultation's page, where it is sent at once. */
function startConsultation(): void {
  const question = relayText.value.trim();
  const attachments = relayMedia.getAttachments();
  if ((!question && !attachments.length) || composePicks.length < 2) return;
  const place = { folder: composeControls?.folder.value ?? "", tag: cleanTag(composeControls?.tag.value ?? "") };
  pendingConsultation = { question, ...(attachments.length ? { attachments } : {}), recipients: composePicks.map(each => ({ ...each })),
    ...(place.folder ? { folder: place.folder } : {}), ...(place.tag ? { tag: place.tag } : {}) };
  localStorage.setItem(LAST_PICKS, JSON.stringify(composePicks));
  for (const each of composePicks) if (each.model || each.power) rememberRecent(each);
  relayText.value = "";
  relayMedia.clear();
  composeControls = undefined;
  navigateConsultation();
}

/** Where the caret goes in the draft of the next first question's page, when one was given. */
let composeCaret: number | undefined;

/** Where the new conversation will be filed: a folder and a tag, as the list showed them. */
function composePlaceRow(folder: string, tag: string): HTMLElement {
  const row = document.createElement("div");
  row.className = "compose-place compose-only";

  const select = document.createElement("select");
  select.hidden = true;
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");
  const rebuildOptions = () => {
    const current = select.value;
    select.replaceChildren(new Option("Sans dossier", ""), ...folders.map(item => new Option(item.name, item.id)));
    select.value = folders.some(item => item.id === current) ? current : "";
  };
  rebuildOptions();
  select.value = folders.some(item => item.id === folder) ? folder : "";

  const folderBtn = document.createElement("button");
  folderBtn.type = "button";
  folderBtn.id = "compose-folder-btn";
  folderBtn.className = "compose-place-pill compose-place-folder";
  folderBtn.title = "Dossier de rangement";
  folderBtn.setAttribute("aria-haspopup", "menu");
  folderBtn.setAttribute("aria-expanded", "false");
  const folderIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  folderIcon.setAttribute("viewBox", "0 0 24 24");
  folderIcon.setAttribute("width", "14");
  folderIcon.setAttribute("height", "14");
  folderIcon.setAttribute("aria-hidden", "true");
  folderIcon.classList.add("compose-place-icon");
  const folderPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
  folderPath.setAttribute("d", "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z");
  folderIcon.append(folderPath);
  const folderText = document.createElement("span");
  folderText.className = "compose-place-label";
  const folderChevron = document.createElement("span");
  folderChevron.className = "compose-place-chevron";
  folderChevron.setAttribute("aria-hidden", "true");
  folderChevron.textContent = "▾";
  folderBtn.append(folderIcon, folderText, folderChevron);

  const syncFolderState = () => {
    const chosen = folders.find(item => item.id === select.value);
    folderText.textContent = chosen ? chosen.name : "Sans dossier";
    folderBtn.classList.toggle("is-set", Boolean(chosen));
    if (chosen) folderBtn.dataset.color = chosen.color;
    else delete folderBtn.dataset.color;
  };
  select.addEventListener("change", syncFolderState);
  syncFolderState();

  const pickFolder = (id: string) => {
    closeMoveMenu?.();
    if (select.value !== id) {
      select.value = id;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    syncFolderState();
    folderBtn.focus();
  };

  folderBtn.addEventListener("click", () => {
    const create = document.createElement("button");
    create.type = "button";
    create.className = "create";
    create.textContent = "+ Nouveau dossier…";
    create.addEventListener("click", () => {
      closeMoveMenu?.();
      openEditor(undefined, created => {
        rebuildOptions();
        pickFolder(created.id);
      });
    });
    popMenu(folderBtn, "compose-folder", [
      menuItem("Sans dossier", !select.value, () => pickFolder("")),
      ...folders.map(item => menuItem(item.name, item.id === select.value, () => pickFolder(item.id), item.color)),
      create
    ]);
  });

  const tagLabel = document.createElement("label");
  tagLabel.className = "compose-place-pill compose-place-tag";
  tagLabel.title = "Tag à associer";
  const hash = document.createElement("span");
  hash.className = "compose-place-hash";
  hash.setAttribute("aria-hidden", "true");
  hash.textContent = "#";
  const input = document.createElement("input");
  input.setAttribute("aria-label", "Tag");
  input.value = cleanTag(tag);
  input.placeholder = "Ajouter un tag…";
  input.maxLength = 40;
  input.setAttribute("list", "compose-tags");
  const syncTagState = () => tagLabel.classList.toggle("is-set", Boolean(input.value.trim()));
  input.addEventListener("input", syncTagState);
  syncTagState();
  const known = document.createElement("datalist");
  known.id = "compose-tags";
  known.append(...knownTags().map(name => new Option(name)));
  tagLabel.append(hash, input, known);

  row.append(select, folderBtn, tagLabel);
  composeControls = { folder: select, tag: input };
  return row;
}

/** The first message sent: the choices are kept, and the page becomes a thread. */
function startThread(question: string): { folder: string; tag: string } {
  const place = composePlace = { folder: composeControls?.folder.value ?? "", tag: cleanTag(composeControls?.tag.value ?? "") };
  composeControls = undefined;
  const pick = composePicks[0];
  if (pick && (pick.model || pick.power)) rememberRecent(pick);
  leaveComposer();
  showModelLabel();
  const main = readerRoot().querySelector("main.composing");
  if (!main) return place;
  main.classList.remove("composing");
  const title = question.split("\n").find(line => line.trim())?.trim() ?? question;
  main.querySelector(".heading h1")!.textContent = title.length > 90 ? title.slice(0, 89) + "…" : title;
  return place;
}

/** Files a conversation just started from here where its list was. */
async function placeNew(key: string, { folder, tag }: { folder: string; tag: string }): Promise<void> {
  composePlace = { folder: "", tag: "" };
  try {
    if (folder) await moveArchive(key, folder);
    if (tag) await setTags(key, [tag], knownTags());
  } catch (error) {
    status.textContent = "Rangement impossible : " + (error instanceof Error ? error.message : String(error));
  }
}

function setUpRelay(archive: StoredArchive): void {
  if (archive.provider === HELD) return setUpTalk(archive);
  if (talk || (relay && relay.archive.key !== archive.key)) endRelay();
  if (!relayProviders.has(archive.provider)) {
    relayForm.hidden = true;
    return;
  }
  relay ??= openRelaySession({ key: archive.key, url: archive.conversation.url, provider: archive.provider });
  relayOrigin = archive;
  relayFolder = archive.folderId ?? "";
  const name = providers[archive.provider];
  mountRelay(readerRoot(), "Répondre à " + name + "…", "Envoyé dans la vraie conversation, ouverte dans une fenêtre en arrière-plan.", "Répondre à " + name);
}

/**
 * « Répondre » in a conversation held here: the engine that wrote the last reply answers again,
 * if it still can; otherwise the one used last, or the first. Another is chosen in the model menu.
 */
function setUpTalk(archive: StoredArchive): void {
  if (relay || (talk && talk.key !== archive.key)) endRelay();
  const engines = talkEngines();
  if (!talk) {
    const last = lastEngineId(archive);
    const used = engineFrom(localStorage.getItem(LAST_SITE));
    // Unless a site answered last, one without a window: the conversation is held here for that.
    const engine = engines.find(each => each.id === last) ?? (used && used.kind !== "relay" ? used : undefined) ??
      engines.find(each => each.kind !== "relay") ?? engines[0];
    talk = { key: archive.key, engineId: engine?.id ?? "" };
  }
  relayFolder = archive.folderId ?? "";
  mountRelay(readerRoot(), "Continuer la conversation…", engines.length ? "Gardée ici, dans Brinfolio."
    : "Aucun moteur ne peut répondre ici : déclarez un modèle local ou une API dans Paramètres → Moteurs.", "Continuer la conversation");
}

/** Puts the field at the end of the conversation's column, with its styles (the page's do not reach in). */
function mountRelay(root: ShadowRoot, placeholder: string, hint: string, label: string, open?: boolean): void {
  const thread = root.querySelector(".thread");
  if (!thread) return;
  if (!root.querySelector("style.relay")) {
    const style = document.createElement("style");
    style.className = "relay";
    style.textContent = replyBoxStyles + "\n" + liveMotion + "\n" + whoStyles + "\n" + searchStyles + "\n" + relayStyles + "\n" + mediaPickerStyles;
    root.append(style);
  }
  thread.append(relayForm);
  relayForm.hidden = false;
  relayText.placeholder = placeholder;
  relayForm.dataset.label = label;
  relayForm.dataset.hint = hint;
  showModelLabel();
  closeModels();
  brinPicker.close();
  void brinPicker.refresh();
  // Unfolded if asked, or as left in this conversation, or else as the person last chose.
  expandRelay(open ?? relayExpanded ?? relayOpenByDefault(), { remember: false });
  if (!relay?.sending && !talk?.session) showRelayState(hint);
  else showRelayLabel();
}


function relayOpenByDefault(): boolean {
  try {
    return localStorage.getItem(RELAY_OPEN) === "true";
  } catch {
    return false;
  }
}

function expandRelay(open: boolean, { remember = true, focus = false } = {}): void {
  relayForm.classList.toggle("collapsed", !open);
  relayForm.querySelector("#relay-open")!.setAttribute("aria-expanded", String(open));
  if (remember) {
    relayExpanded = open;
    try { localStorage.setItem(RELAY_OPEN, String(open)); } catch {}
  }
  showRelayLabel();
  if (focus) (open ? relayText : relayForm.querySelector<HTMLElement>("#relay-open")!).focus();
}

/**
 * « Reprendre dans la conversation », from the Analyste: a question prepared in the reply field,
 * quoting the remark; its last words selected, to be replaced. Nothing is sent, and what was
 * already written there stays, above.
 */
function resumeInReply(remark: string): void {
  const quote = remark.trim().split("\n").map(line => line.trim() ? "> " + line : ">").join("\n");
  const ask = "Qu’en penses-tu ?";
  const draft = "Une remarque sur notre échange, venue d’une relecture à part :\n\n" + quote + "\n\n" + ask;
  const before = relayText.value.trim();
  relayText.value = before ? before + "\n\n" + draft : draft;
  expandRelay(true);
  relayText.dispatchEvent(new Event("input"));
  relayText.focus();
  relayText.setSelectionRange(relayText.value.length - ask.length, relayText.value.length);
  relayText.scrollIntoView?.({ block: "nearest" });
}

/** The folded button's text: how a reply is going, or what it does. */
function showRelayLabel(): void {
  const busy = relayForm.classList.contains("busy");
  relayForm.querySelector(".relay-open-label")!.textContent = busy ? relayStatus.textContent : relayForm.dataset.label ?? "Répondre";
}

/**
 * Replies still under way when their reader was left: followed to their end all the same, saved,
 * and their window closed then. Only closing the archives page itself stops them (it warns first).
 */
const leftReplies = new Set<RelaySession>();

function endRelay(): void {
  if (relay?.sending) leftReplies.add(relay);
  else void relay?.end();
  relay = undefined;
  relayExpanded = undefined;
  modelCache = undefined;
  composerSetup = undefined;
  talk = undefined; // A reply under way goes on, and is kept: see sendTalk.
  closeTalkWindow();
  relayOrigin = undefined;
  relayFolder = "";
  brinPicker.close();
  relayForm.hidden = true;
  leaveComposer();
}

/** The first question's page left, or its question sent: the chips go, the model's chip comes back. */
function leaveComposer(): void {
  relayForm.classList.remove("multi", "picks");
  relayForm.querySelector(".compose-voices")?.remove();
  relayForm.querySelector(".compose-place")?.remove();
  const search = relayForm.querySelector<HTMLElement>("#engine-search");
  if (search) search.hidden = true;
}

function showRelayState(text: string, { busy = false, failed = false } = {}): void {
  relayStatus.textContent = text;
  relayStatus.classList.toggle("failed", failed);
  relayForm.classList.toggle("busy", busy);
  relayForm.querySelector<HTMLButtonElement>("#relay-send")!.disabled = busy;
  relayForm.querySelector<HTMLButtonElement>("#relay-model")!.disabled = busy;
  relayMedia.setDisabled(busy);
  relayForm.querySelector<HTMLElement>("#relay-stop")!.hidden = !busy;
  // Neither a window to show nor a site to diagnose for a conversation held here, unless a site failed in it.
  relayForm.querySelector<HTMLElement>("#relay-show")!.hidden = !failed || (!!talk && !talkWindow);
  relayForm.querySelector<HTMLElement>("#relay-diagnose")!.hidden = !failed || (!!talk && !talkWindow);
  showRelayLabel();
}

/**
 * The turn under way, written into the thread like the archived ones: the question as typed,
 * then the reply as the site writes it. The archive replaces both once saved.
 */
function liveTurn(root: ShadowRoot, question: string, name: string, attachments?: readonly MediaAttachment[]) {
  const thread = root.querySelector(".thread")!;
  const archived = thread.querySelectorAll("article.message");
  const article = (role: string, label: string, number: number) => {
    const element = document.createElement("article");
    element.className = "message live " + role;
    const header = document.createElement("header");
    const who = document.createElement("strong");
    who.textContent = label;
    const index = document.createElement("span");
    index.textContent = "№ " + number;
    const state = document.createElement("span");
    state.className = "live-state";
    header.append(who, index, state);
    const section = document.createElement("section");
    element.append(header, section);
    return { element, section, state };
  };
  const asked = article("user", "Vous", archived.length + 1);
  if (attachments?.length) {
    const tray = document.createElement("div");
    tray.className = "bf-attachments";
    for (const att of attachments) {
      if (att.kind === "image") {
        const fig = document.createElement("figure");
        fig.className = "bf-attachment-image";
        const img = document.createElement("img");
        img.src = mediaDataUrl(att);
        img.alt = att.name;
        fig.append(img);
        tray.append(fig);
      } else {
        const docChip = document.createElement("span");
        docChip.className = "bf-attachment-doc";
        const badge = document.createElement("span");
        badge.className = "bf-attachment-badge";
        badge.textContent = fileExtension(att.name).replace(/^\./, "").toUpperCase() || (att.kind === "pdf" ? "PDF" : "DOC");
        const docName = document.createElement("span");
        docName.className = "bf-attachment-name";
        docName.textContent = att.name;
        const size = document.createElement("span");
        size.className = "bf-attachment-size";
        size.textContent = formatMediaSize(att.sizeBytes);
        docChip.append(badge, docName, size);
        tray.append(docChip);
      }
    }
    asked.section.append(tray);
  }
  if (question.trim()) {
    const paragraph = document.createElement("p");
    paragraph.textContent = question;
    asked.section.append(paragraph);
  }
  const answer = article("assistant", name, archived.length + 2);
  (archived[archived.length - 1] ?? thread.querySelector(".heading")!).after(asked.element, answer.element);
  // The reply at a steady pace, its end kept above the composer.
  const writer = liveResponse(answer.section, {
    limit: () => (relayForm.hidden ? innerHeight : relayForm.getBoundingClientRect().top) - 20
  });
  return {
    asked,
    answer,
    state(text: string, failed = false) {
      answer.state.textContent = text;
      answer.element.classList.toggle("failed", failed);
    },
    write: writer.write,
    finish: writer.finish,
    remove() {
      writer.stop();
      asked.element.remove();
      answer.element.remove();
    }
  };
}

async function sendRelay(): Promise<void> {
  if (relayForm.classList.contains("multi")) return startConsultation();
  if (talk) return sendTalk();
  const session = relay;
  const text = relayText.value.trim();
  const allAttachments = relayMedia.getAttachments();
  const excludedIds = new Set(
    (siteExcludedMedia && siteExcludedMedia.session === session ? siteExcludedMedia.ids : undefined)
    ?? (composePicks.length === 1 ? composePicks[0]?.excludedMedia : undefined)
    ?? []
  );
  const attachments = allAttachments.filter(att => !excludedIds.has(att.id));
  if (!session || (!text && !attachments.length) || session.sending) return;
  relayExpanded ??= true; // Talking: it stays open for this conversation, whatever the default.
  const name = providers[session.archive.provider];
  const started = !session.archive.key;
  const displayTitle = text || attachmentsSummary(attachments);
  const place = started ? startThread(displayTitle) : undefined;
  if (place) {
    const title = displayTitle.split("\n").find(line => line.trim())?.trim() ?? displayTitle;
    starting.set(session, { provider: session.archive.provider, title: title.length > 90 ? title.slice(0, 89) + "…" : title, place, state: "Ouverture de la conversation…" });
  }
  closeModels();
  // The blocks joined in « Contexte », before the question: the site keeps them in its conversation.
  const joinedNow = siteJoined?.session === session ? siteJoined : undefined;
  const turn = liveTurn(readerRoot(), text, name, attachments);
  turn.answer.element.scrollIntoView?.({ block: "end" });
  relayText.value = "";
  relayMedia.clear();
  const steps: Record<Exclude<RelayProgress["phase"], "writing">, string> = {
    opening: "Ouverture de la conversation…",
    sending: "Envoi…",
    waiting: name + " réfléchit…",
    saving: "Enregistrement dans l’archive…"
  };
  showRelayState(steps.opening, { busy: true });
  let written = false;
  const setup = composerSetup?.session === session ? composerSetup : undefined;
  if (setup && (setup.model || setup.power)) {
    try {
      await prepareEngine(session, setup.model, setup.power);
      composerSetup = { session, engineId: setup.engineId };
    } catch (error) {
      starting.delete(session);
      if (relay !== session) return;
      turn.remove();
      relayText.value ||= text;
      if (attachments.length && !relayMedia.hasAttachments()) relayMedia.setAttachments(attachments);
      showRelayState("Échec : " + (error instanceof Error ? error.message : String(error)).replace(/\.$/, "") + ".", { failed: true });
      return;
    }
  }
  const outcome = await session.reply(withBlocks(joinedNow?.blocks ?? [], text), step => {
    tellStarting(session, step.phase === "writing" ? name + " écrit…" : steps[step.phase]);
    if (relay !== session) return;
    if (step.phase === "writing") {
      written = true;
      turn.write(step.html, step.markdown);
      turn.state("écrit…");
      showRelayState(name + " écrit…", { busy: true });
      return;
    }
    if (step.phase === "waiting") turn.state("réfléchit…");
    if (step.phase === "saving") {
      turn.state("");
      turn.finish();
    }
    showRelayState(steps[step.phase], { busy: true });
  }, undefined, attachments);
  starting.delete(session);
  // Gone with the message: the next one starts with none.
  if (joinedNow && siteJoined === joinedNow && (outcome.status === "done" || written)) {
    siteJoined = undefined;
    if (relay === session) showModelLabel();
  }
  if (siteExcludedMedia?.session === session && (outcome.status === "done" || written)) {
    siteExcludedMedia = undefined;
  }
  if (relay !== session) return finishLeft(session, outcome, place); // Reader left meanwhile.
  if (outcome.status === "done") {
    if (outcome.update.status !== "updated") {
      turn.state("pas encore archivée", true);
      showRelayState("Réponse reçue, mais l’archive n’a pas été mise à jour : " + refreshText(outcome.update), { failed: true });
      return;
    }
    const key = outcome.update.update.summary.key;
    if (place) {
      await placeNew(key, place);
      void backgroundSync();
      history.replaceState(null, "", location.pathname + "?key=" + encodeURIComponent(key));
    }
    // The saved archive takes the place of the turn under way, where the page stands.
    await openReader(key, "", "", { keepPlace: !started });
    markKept();
    showRelayState(started ? "Conversation archivée. Continuez-la ici." : "Réponse ajoutée à l’archive.");
    relayText.focus();
    return;
  }
  if (!written) {
    // Nothing came back: the message is put back to be sent again.
    turn.remove();
    relayText.value ||= text;
    if (attachments.length && !relayMedia.hasAttachments()) relayMedia.setAttachments(attachments);
  } else {
    turn.finish();
    turn.state(outcome.status === "stopped" ? "suivi arrêté" : "interrompue", outcome.status === "failed");
  }
  if (outcome.status === "stopped") {
    showRelayState("Suivi arrêté. La réponse continue sur le site ; « Mettre à jour » la récupérera.");
    return;
  }
  showRelayState("Échec : " + outcome.reason + ".", { failed: true });
}

/**
 * A message in a conversation held here: the engine chosen is given the whole conversation, its
 * reply written as it comes, then kept in the archive (made with the first one). Kept even if the
 * reader was left meanwhile; the archive is read again just before, so that nothing done to it
 * since (folder, tags, brins) is lost.
 */
async function sendTalk(): Promise<void> {
  const state = talk;
  const text = relayText.value.trim();
  const allAttachments = relayMedia.getAttachments();
  const excludedIds = new Set(
    state?.excludedMedia
    ?? (composePicks.length === 1 ? composePicks[0]?.excludedMedia : undefined)
    ?? []
  );
  const attachments = allAttachments.filter(att => !excludedIds.has(att.id));
  if (!state || (!text && !attachments.length) || state.session) return;
  const engine = talkEngines().find(each => each.id === state.engineId);
  if (!engine) {
    showRelayState("Choisissez d’abord un moteur, dans le menu à côté d’« Envoyer ».", { failed: true });
    return;
  }
  relayExpanded ??= true;
  const started = !state.key;
  const origin = state.origin;
  const displayTitle = text || attachmentsSummary(attachments);
  const place = !started ? undefined : origin ? { folder: origin.folderId ?? "", tag: "" } : startThread(displayTitle);
  closeModels();
  const here = () => talk === state;
  const show = (line: string, options?: { busy?: boolean; failed?: boolean }) => { if (here()) showRelayState(line, options); };
  const restoreDraft = () => {
    relayText.value ||= text;
    if (attachments.length && !relayMedia.hasAttachments()) relayMedia.setAttachments(attachments);
  };
  // The blocks joined in « Contexte », before the question; the archive keeps the question alone.
  const joinedNow = state.context;
  const blocks = joinedNow?.blocks ?? [];
  const withJoined = withBlocks(blocks, text);
  const turn = liveTurn(readerRoot(), text, engine.name, attachments);
  turn.answer.element.scrollIntoView?.({ block: "end" });
  relayText.value = "";
  relayMedia.clear();
  const askedAt = new Date().toISOString();
  closeTalkWindow();
  const session = openEngine(engine);
  state.session = session;
  // A site that did not take the message: its window stays, for « Montrer la conversation ».
  let keepWindow = false;
  talking.add(state);
  show("Envoi à " + engine.name + "…", { busy: true });
  let written = false;
  try {
    const known = state.key ? await readArchive(state.key)
      : newHeldConversation(origin ? "Suite : " + origin.conversation.title : displayTitle, askedAt, state.continues);
    if (!known) throw new Error("cette conversation n’est plus dans les archives");
    // A suite: the archived conversation it goes on from, as it stands now.
    const from = known.conversation.continues;
    const before = from ? await readArchive(from.key) : undefined;
    // A site: in its own conversation, given back first what it has not seen of this one.
    const site = engine.kind === "relay" ? engine.site! : undefined;
    const thread = site ? siteThread(known, engine.id, site, before) : undefined;
    let sent = withJoined;
    let sendHistory: { role: "system" | "user" | "assistant"; content: string }[] | undefined;
    if (site && isRelaySession(session)) {
      if (thread) Object.assign(session.archive, { url: thread.url, ...(thread.key ? { key: thread.key } : {}) });
      sent = catchUpMessage(unseen(conversationLine(known, before), thread), withJoined, !thread);
      if (sent.length > CATCH_UP_LIMIT && !await askUser({ title: "Un long contexte pour " + engine.name,
        text: ["Ce que " + engine.name + " n’a pas vu de cette conversation fait " + Math.round(sent.length / 1000) + " 000 caractères : le champ du site peut le refuser ou le couper.",
          "Il part en un seul message, avant votre question."], ok: "Envoyer quand même" })) {
        if (here()) {
          turn.remove();
          restoreDraft();
          showRelayState("Envoi annulé.");
        }
        return;
      }
      // The model and power chosen in the menu, else the moteur's own: set on the site, and checked.
      const model = state.model ?? engine.model;
      const power = state.power ?? engine.power;
      if (model || power) await prepareEngine(session, model, power);
    } else {
      // A local model or an API: what fits of the conversation, its memory before it (docs/memoire.md).
      const plan = await plannedSend(engine, known, before, withJoined);
      const giveUp = (line: string) => {
        if (!here()) return;
        turn.remove();
        restoreDraft();
        showRelayState(line, { failed: true });
      };
      if (!plan.fits) {
        giveUp("Trop long pour « " + engine.name + " » : votre question" + (plan.memoryText ? " et la mémoire de la conversation" : "") +
          " font environ " + countTokens(plan.tokens) + " tokens, il en lit " + countTokens(plan.budget) + ". Raccourcissez-la, ou choisissez un moteur plus grand.");
        return;
      }
      const asked = state.cutAgreed ? undefined : cutQuestion(engine, plan);
      if (asked) {
        if (!await askUser(asked)) {
          giveUp("Envoi annulé : rien n’est parti.");
          return;
        }
        state.cutAgreed = true;
      }
      sendHistory = plan.history;
      if (plan.cut) show("Envoi à " + engine.name + " : " + planSummary(plan) + "…", { busy: true });
      // A local model or an API: its model and power go with the request itself.
      if (state.model) await session.chooseModel(state.model);
      if (state.power) await session.choosePower(state.power, 0);
    }
    const outcome = await session.reply(sent, step => {
      if (!here()) return;
      if (step.phase === "writing") {
        written = true;
        turn.write(step.html, step.markdown);
        turn.state("écrit…");
        showRelayState(engine.name + " écrit…", { busy: true });
      } else if (step.phase === "waiting") {
        turn.state("réfléchit…");
        showRelayState(engine.name + " réfléchit…", { busy: true });
      }
    }, sendHistory, attachments);
    if (outcome.status === "done") {
      if (here()) {
        turn.state("");
        turn.finish();
        showRelayState("Enregistrement…", { busy: true });
      }
      const model = ("model" in outcome ? outcome.model : undefined) ?? state.model ?? engine.model;
      // The site's conversation, archived as its own (in this one's folder, the first time), and how far it has read.
      const saved = "update" in outcome && outcome.update.status === "updated" ? outcome.update.update.summary : undefined;
      const siteKey = saved?.key ?? (isRelaySession(session) ? session.archive.key : undefined);
      const siteUrl = saved?.url ?? (isRelaySession(session) ? session.archive.url : "");
      const power = state.power ?? (site ? engine.power : undefined);
      const exchange = {
        question: text,
        ...(attachments.length ? { attachments } : {}),
        askedAt,
        answer: { markdown: outcome.markdown, engine: engineRef(engine), ...(model ? { model } : {}), ...(power ? { power } : {}),
          ...("usage" in outcome && outcome.usage ? { usage: outcome.usage } : {}),
          ...(blocks.length ? { context: blocks.map(block => ({ label: block.label, chars: block.text.length })) } : {}), answeredAt: new Date().toISOString() }
      };
      // Read again: the folder, tags or brins may have changed while the engine wrote.
      const current = state.key ? await readArchive(state.key) : known;
      if (!current) throw new Error("cette conversation n’est plus dans les archives");
      const { key, title } = await saveArchive(withExchange(current, exchange, document,
        site && siteKey ? { engineId: engine.id, key: siteKey, url: siteUrl } : undefined));
      if (attachments.length) {
        await Promise.all(storedFilesForMedia(key, attachments).map(file => putFile(file)));
      }
      state.key = key;
      // The blocks went with this message: the next one starts with none.
      if (joinedNow && state.context === joinedNow) {
        delete state.context;
        if (here()) showModelLabel();
      }
      delete state.excludedMedia;
      rememberRecent({ engineId: engine.id, ...(state.model ? { model: state.model } : {}), ...(state.power ? { power: state.power } : {}) });
      // « Pour ce message seulement »: back to the moteur chosen before.
      if (state.back) {
        const { engineId, model: backModel, power: backPower } = state.back;
        state.engineId = engineId;
        if (backModel) state.model = backModel;
        else delete state.model;
        if (backPower) state.power = backPower;
        else delete state.power;
        delete state.back;
        if (here()) showModelLabel();
      }
      if (site && saved && !thread) await placeNew(saved.key, { folder: current.folderId ?? "", tag: "" }).catch(() => undefined);
      if (place) await placeNew(key, place);
      if (place && origin?.tags?.length) await setTags(key, origin.tags, knownTags()).catch(() => undefined);
      void backgroundSync();
      // The memory's moteur reads what is new, in the background: its proposals wait in « Mémoire ».
      void analystEnabled().then(on => on ? reviewAfterAnswer(memoryReview(key)) : undefined).catch(() => undefined);
      if (!here()) {
        status.textContent = "Réponse de " + engine.name + " gardée : « " + title + " ».";
        if (!byId("list-view").hidden) await renderList();
        return;
      }
      if (place) history.replaceState(null, "", location.pathname + "?key=" + encodeURIComponent(key));
      await openReader(key, "", "", { keepPlace: !started });
      markKept();
      showRelayState(site && !saved ? "Réponse ajoutée à la conversation ; la conversation sur " + engine.name + " n’a pas été archivée." :
        !started ? "Réponse ajoutée à la conversation." : (origin ? "Suite gardée ici, l’original n’a pas changé." : "Conversation gardée ici.") +
        " Continuez-la avec le moteur de votre choix.");
      relayText.focus();
      return;
    }
    const reason = outcome.status === "failed" ? outcome.reason : "";
    keepWindow = outcome.status === "failed" && isRelaySession(session) && here();
    if (keepWindow && isRelaySession(session)) talkWindow = session;
    if (!here()) {
      if (reason) status.textContent = "La réponse de " + engine.name + " n’a pas pu être gardée : " + reason + ".";
      return;
    }
    if (!written) {
      turn.remove();
      restoreDraft();
    } else {
      turn.finish();
      turn.state(outcome.status === "stopped" ? "arrêtée" : "interrompue", outcome.status !== "stopped");
    }
    showRelayState(outcome.status === "stopped" ? "Réponse arrêtée : elle n’est pas gardée." : "Échec : " + reason.replace(/\.$/, "") + ".",
      { failed: outcome.status !== "stopped" });
  } catch (error) {
    const reason = (error instanceof Error ? error.message : String(error)).replace(/\.$/, "");
    if (!here()) {
      status.textContent = "La réponse de " + engine.name + " n’a pas pu être gardée : " + reason + ".";
      return;
    }
    if (!written) {
      turn.remove();
      restoreDraft();
    } else turn.state("pas gardée", true);
    showRelayState("Échec : " + reason + ".", { failed: true });
  } finally {
    delete state.session;
    talking.delete(state);
    if (!keepWindow) void session.close();
  }
}

/**
 * « Qui répond » (who-answers.ts), in a conversation held here: the moteurs by where they answer,
 * the chosen one's model and power, and what will leave with the next question. Nothing changes
 * until « Utiliser »; « Pour ce message seulement » goes back to the previous choice once sent.
 */
function openWho(state: Talk): void {
  const box = relayForm.querySelector<HTMLElement>("#relay-who")!;
  if (!box.hidden) return closeModels();
  box.hidden = false;
  placeWho(box);
  relayForm.querySelector("#relay-model")!.setAttribute("aria-expanded", "true");
  // A suite not started yet goes back to its site by « Répondre plutôt sur … », below the moteurs.
  const unstarted = !!state.origin && !state.key;
  // Each moteur's « Contexte » as last read: the blocks chosen are taken from it.
  const views = new Map<string, ContextView>();
  drawWho(box, {
    engines: talkEngines(),
    choice: { engineId: state.engineId, ...(state.model ? { model: state.model } : {}), ...(state.power ? { power: state.power } : {}) },
    once: !!state.back,
    context: {
      chosen: state.context?.ids ?? [],
      excludedMedia: state.excludedMedia ?? [],
      load: async engine => {
        const known = state.key ? await readArchive(state.key) : undefined;
        const from = known?.conversation.continues ?? state.continues;
        const origin = from ? (state.origin?.key === from.key ? state.origin : await readArchive(from.key)) : undefined;
        const base = await talkContext(engine, known, origin, state.continues ? { continues: state.continues } : {});
        const media = relayMedia.getAttachments().map(mediaMeta);
        const view: ContextView = { ...base, ...(media.length ? { media } : {}) };
        views.set(engine.id, view);
        return view;
      }
    },
    models: async engine => (await openEngine(engine).models()).models.map(({ label, detail }) => ({ label, ...(detail ? { detail } : {}) })),
    siteMenu: knownMenu,
    reread: rereadSiteModels,
    preview: (engine, choice) => talkPreview(state, engine, choice),
    diagnose: engine => void diagnoseSite(freshRelaySession(engine.site!)),
    use: (choice, once) => {
      if (talk !== state) return closeModels();
      const before = { engineId: state.engineId, ...(state.model ? { model: state.model } : {}), ...(state.power ? { power: state.power } : {}) };
      if (once) state.back ??= before;
      else delete state.back;
      state.engineId = choice.engineId;
      if (choice.model) state.model = choice.model;
      else delete state.model;
      if (choice.power) state.power = choice.power;
      else delete state.power;
      // The blocks chosen, as read for this moteur: none read (the tab not opened), those kept before.
      const view = views.get(choice.engineId);
      if (view) {
        const chosen = chosenBlocks(view, choice.context);
        if (chosen) state.context = chosen;
        else delete state.context;
        if (choice.excludedMedia?.length) state.excludedMedia = choice.excludedMedia;
        else delete state.excludedMedia;
      } else if (choice.engineId !== before.engineId) {
        delete state.context;
        delete state.excludedMedia;
      }
      const engine = talkEngines().find(each => each.id === choice.engineId);
      if (engine && !once) localStorage.setItem(LAST_SITE, engineParam(engine));
      if (unstarted && state.origin && engine) mountSuite(state.origin, engine);
      else {
        closeModels();
        showModelLabel();
      }
      relayText.focus();
    },
    cancel: () => {
      closeModels();
      relayForm.querySelector<HTMLElement>("#relay-model")!.focus();
    },
    ...(unstarted && state.origin ? { extra: backEntry(state.origin) } : {})
  });
}

/** A site's menu as last read on this device, wherever it was. */
function knownMenu(engine: Engine): SiteMenu | undefined {
  const known = knownChoices(engine.site!);
  return known && { ...(known.current ? { current: known.current } : {}), models: known.models,
    ...(known.power ? { power: known.power } : {}), ...(known.readAt ? { readAt: known.readAt } : {}) };
}

async function rereadSiteModels(engine: Engine): Promise<void> {
  const session = freshRelaySession(engine.site!);
  try { await session.models(); }
  finally { void session.end(); }
}

/**
 * The panel sits on the composer while there is room above it (within #reader-content). When the
 * composer sits near the top of the scroll area with more room below, it flips downward; a tall
 * draft instead opens over the text above the tools, never past the scroll ceiling.
 */
function placeWho(box: HTMLElement): void {
  const composer = box.parentElement!.getBoundingClientRect();
  const host = byId("reader-content").getBoundingClientRect();
  const ceiling = host.height > 0 ? host.top : 0;
  const floor = host.height > 0 ? host.bottom : innerHeight;
  const above = composer.top - ceiling - 12;
  const below = floor - composer.bottom - 12;
  const tools = relayForm.querySelector<HTMLElement>(".relay-tools")?.getBoundingClientRect();
  const flipBelow = above < 260 && below > above + 40;
  const inside = !flipBelow && above < 540 && !!tools && (tools.top - ceiling - 20) > above;
  box.classList.toggle("below", flipBelow);
  box.classList.toggle("inside", inside);
  box.style.bottom = inside && tools ? Math.max(8, composer.bottom - tools.top + 8) + "px" : "";
  const room = flipBelow ? below : inside && tools ? tools.top - ceiling - 20 : above;
  box.style.setProperty("--who-room", Math.max(180, Math.floor(room)) + "px");
}

addEventListener("resize", () => {
  for (const selector of ["#relay-who", "#engine-search"]) {
    const box = relayForm.querySelector<HTMLElement>(selector);
    if (box && !box.hidden) placeWho(box);
  }
});

/** The moteur a site's conversation answers with: the one chosen for it, else the site's own. */
function siteEngine(session: RelaySession): Engine {
  const chosen = composerSetup?.session === session ? talkEngines().find(each => each.id === composerSetup!.engineId) : undefined;
  return chosen ?? talkEngines().find(each => each.kind === "relay" && each.site === session.archive.provider) ?? relayEngine(session.archive.provider as NonNullable<Engine["site"]>);
}

/**
 * « Qui répond » on a site's own conversation: the site, its models and power read there as the
 * panel opens, set there on « Utiliser »; or, for one archived, a suite held here with another moteur.
 */
function openSiteWho(session: RelaySession): void {
  const box = relayForm.querySelector<HTMLElement>("#relay-who")!;
  if (!box.hidden) return closeModels();
  box.hidden = false;
  placeWho(box);
  relayForm.querySelector("#relay-model")!.setAttribute("aria-expanded", "true");
  const site = siteEngine(session);
  const origin = relayOrigin;
  const suites = origin && session.archive.key && !session.sending ? talkEngines().filter(engine => engine.id !== site.id) : [];
  const fresh = () => modelCache?.session === session ? modelCache : undefined;
  const now = fresh();
  const views = new Map<string, ContextView>();
  drawWho(box, {
    engines: [site, ...suites],
    context: {
      chosen: siteJoined?.session === session ? siteJoined.ids : [],
      excludedMedia: siteExcludedMedia?.session === session ? siteExcludedMedia.ids : [],
      load: async engine => {
        // The site has its own conversation; another moteur would begin a suite of it, held here.
        const known = session.archive.key ? origin ?? await readArchive(session.archive.key) : undefined;
        const last = known?.messages.at(-1);
        const base = engine.id === site.id ? await siteOwnContext(known)
          : await talkContext(engine, undefined, known, known ? { continues: { key: known.key, ...(last ? { messageId: last.id } : {}) } } : {});
        const media = relayMedia.getAttachments().map(mediaMeta);
        const view: ContextView = { ...base, ...(media.length ? { media } : {}) };
        views.set(engine.id, view);
        return view;
      }
    },
    choice: { engineId: site.id, ...(now?.current ? { model: now.current } : {}), ...(now?.power?.current ? { power: now.power.current } : {}) },
    once: false,
    live: site.id,
    ...(now ? {} : { readNow: site.id }),
    models: async engine => (await openEngine(engine).models()).models.map(({ label, detail }) => ({ label, ...(detail ? { detail } : {}) })),
    siteMenu: engine => {
      const read = engine.id === site.id ? fresh() : undefined;
      if (!read) return knownMenu(engine);
      return { ...(read.current ? { current: read.current } : {}), models: read.models, ...(read.power ? { power: read.power } : {}), readAt: new Date().toISOString() };
    },
    reread: async engine => {
      if (engine.id !== site.id) return rereadSiteModels(engine);
      showRelayState("Lecture des modèles…", { busy: true });
      try {
        const choices = await session.models(step => {
          if (step.phase === "opening" && relay === session) showRelayState("Ouverture de la conversation…", { busy: true });
        });
        if (relay !== session) return;
        modelCache = { session, ...choices };
        showModelLabel();
        showRelayState(relayForm.dataset.hint ?? "");
        if (!choices.models.length && !choices.power && !choices.defaultOnly) throw new Error(choices.seen?.length ? "aucun modèle dans les menus du site ; boutons essayés : " + choices.seen.join(", ") : "aucun modèle dans le menu du site");
      } catch (error) {
        if (relay === session) showRelayState("Modèles illisibles : " + (error instanceof Error ? error.message : String(error)).replace(/\.$/, "") + ".", { failed: true });
        throw error;
      }
    },
    preview: async engine => engine.id === site.id
      ? { title: "Répond dans cette conversation.", text: "Sur " + providers[session.archive.provider] + ", avec le modèle et la puissance choisis ici, réglés sur le site avant l’envoi." + (session.archive.key ? " Sa réponse est archivée avec la conversation." : "") }
      : engine.kind === "relay" && engine.site === site.site
        ? { title: "Répond dans cette conversation.", text: engine.name + " reprend le fil sur le site avec ses propres réglages." }
        : { title: "Une suite tenue ici.", text: engine.name + " reçoit cette conversation (" + (origin?.messages.length ?? 0) + " messages) avec votre question." },
    use: choice => {
      closeModels();
      if (relay !== session) return;
      if (choice.engineId !== site.id) {
        const engine = suites.find(each => each.id === choice.engineId);
        if (!engine || !origin) return;
        startSuite(origin, engine);
        if (talk) {
          if (choice.model) talk.model = choice.model;
          if (choice.power) talk.power = choice.power;
          const chosen = chosenBlocks(views.get(engine.id), choice.context);
          if (chosen) talk.context = chosen;
          showModelLabel();
        }
        return;
      }
      if (views.has(site.id)) {
        const chosen = chosenBlocks(views.get(site.id), choice.context);
        siteJoined = chosen ? { session, ...chosen } : undefined;
        siteExcludedMedia = choice.excludedMedia?.length ? { session, ids: choice.excludedMedia } : undefined;
        showModelLabel();
      }
      void (async () => {
        const read = fresh();
        if (choice.model && choice.model !== read?.current) await chooseModel(session, choice.model);
        const index = read?.power?.levels.findIndex(level => level.label === choice.power) ?? -1;
        if (choice.power && choice.power !== fresh()?.power?.current && index >= 0) await choosePower(session, choice.power, index);
        relayText.focus();
      })();
    },
    cancel: () => {
      closeModels();
      relayForm.querySelector<HTMLElement>("#relay-model")!.focus();
    },
    diagnose: engine => void diagnoseSite(engine.id === site.id ? undefined : freshRelaySession(engine.site!))
  });
}

/**
 * What leaves with the next question to this moteur, read from the conversation as it stands: a
 * site is given back what it has not seen; a moteur without a dialogue, the whole conversation.
 */
async function talkPreview(state: Talk, engine: Engine, choice: WhoChoice): Promise<WhoPreview | undefined> {
  const known = state.key ? await readArchive(state.key) : undefined;
  const from = known?.conversation.continues ?? state.continues;
  const origin = from ? (state.origin?.key === from.key ? state.origin : await readArchive(from.key)) : undefined;
  const held = known ?? ({ conversation: { ...(from ? { continues: from } : {}) }, messages: [] } as unknown as StoredArchive);
  const line = conversationLine(held, origin);
  const chars = (count: number) => "environ " + (Math.round(count / 1000) * 1000 || count).toLocaleString("fr-FR") + " caractères";
  const messages = (count: number) => count === 1 ? "1 message" : count + " messages";
  if (engine.kind === "relay") {
    const thread = siteThread(held, engine.id, engine.site!, origin);
    const missing = unseen(line, thread);
    if (!missing.length) return { title: "A tout vu de cette conversation.", text: "Seule votre question partira." };
    const detail = catchUpMessage(missing, "", !thread).trim();
    const warn = detail.length > CATCH_UP_LIMIT;
    const over = warn ? " C’est au-delà de ce que le champ d’un site accepte sans risque : Brinfolio demandera avant d’envoyer." : "";
    if (!thread) return { title: "N’a encore rien vu de cette conversation.", warn, detail,
      text: "Une nouvelle conversation s’ouvre sur le site avec tout l’historique : " + messages(missing.length) + ", " + chars(detail.length) + "." + over,
      note: engine.name + " n’a encore rien vu : toute la conversation partira avant votre question (" + chars(detail.length) + ")." + over };
    const seenAt = line.findIndex(each => each.id === thread.seen) + 1;
    return { title: seenAt > 0 ? "Déjà vu jusqu’au message " + seenAt + "." : "A déjà répondu ici.", warn, detail,
      text: "Les " + messages(missing.length) + " suivants partiront avant votre question, repliés dans son archive : " + chars(detail.length) + "." + over,
      note: engine.name + " n’a pas vu " + messages(missing.length) + " : " + (missing.length > 1 ? "ils partiront" : "il partira") + " avant votre question." + over };
  }
  const size = line.reduce((sum, each) => sum + each.content.length, 0);
  const local = engineGroup(engine) === "local";
  let cost = "";
  if (engine.prices || engine.monthlyTokens) {
    const tokens = Math.round(size / 4) + 500;
    const price = costOf({ input: tokens, output: 0 }, engine.prices);
    const month = (await usageOf(engine.id)).find(([name]) => name === monthOf())?.[1];
    const used = month ? month.input + month.output : 0;
    cost = [price !== undefined ? "Environ " + price.toLocaleString("fr-FR", { maximumFractionDigits: price < 0.1 ? 3 : 2 }) + " en entrée pour ce message" : "",
      engine.monthlyTokens ? Math.round(used / engine.monthlyTokens * 100) + " % du plafond du mois utilisés" : ""].filter(Boolean).join(" · ");
  }
  void choice;
  // Too long for it: the last messages, the memory before them (docs/memoire.md).
  const plan = known ? await plannedSend(engine, known, origin, "") : undefined;
  if (plan?.cut) {
    const text = "Les " + messages(plan.kept) + " les plus récents partiront tels quels, la mémoire de la conversation avant eux ; les " + plan.cut + " premiers ne partiront pas." +
      (plan.uncovered ? " On vous le demandera à l’envoi : la mémoire n’en couvre pas " + plan.uncovered + " (voir « Mémoire »)." : "") + (cost ? " " + cost + "." : "");
    return { title: "La conversation dépasse ce qu’il lit :", text, note: "Trop long pour " + engine.name + " en entier : " + planSummary(plan) + " partiront. Voir « Mémoire »." };
  }
  return {
    title: "Reçoit toute la conversation à chaque message :",
    text: (line.length ? messages(line.length + 1) + ", " + chars(size) : "votre question") + "." + (local ? " Un modèle local n’a pas de mémoire." : "") + (cost ? " " + cost + "." : ""),
    ...(cost ? { note: cost + "." } : {})
  };
}

/** The line under the field: only when there is something to know before sending (who-answers.ts). */
let noteTurn = 0;
function refreshNote(): void {
  const note = relayForm.querySelector<HTMLElement>("#relay-note")!;
  const turn = ++noteTurn;
  const state = talk;
  const engine = state && talkEngines().find(each => each.id === state.engineId);
  if (!state || !engine) {
    note.hidden = true;
    return;
  }
  void talkPreview(state, engine, { engineId: engine.id }).then(preview => {
    if (turn !== noteTurn) return;
    note.hidden = !preview?.note;
    if (!preview?.note) return;
    note.classList.toggle("warn", !!preview.warn);
    const text = document.createElement("span");
    text.textContent = preview.note + " ";
    note.replaceChildren(text);
    if (preview.detail) {
      const detail = document.createElement("pre");
      detail.className = "relay-note-detail";
      detail.hidden = true;
      detail.textContent = preview.detail;
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.textContent = "Voir";
      toggle.setAttribute("aria-expanded", "false");
      toggle.addEventListener("click", () => {
        detail.hidden = !detail.hidden;
        toggle.textContent = detail.hidden ? "Voir" : "Masquer";
        toggle.setAttribute("aria-expanded", String(!detail.hidden));
      });
      note.append(toggle, detail);
    }
  }, () => { if (turn === noteTurn) note.hidden = true; });
}

/** A suite not yet started: back to answering in the conversation on its site. */
function backEntry(origin: StoredArchive): HTMLElement {
  const entry = document.createElement("button");
  entry.type = "button";
  entry.dataset.kind = "back";
  entry.className = "diagnose";
  entry.textContent = "Répondre plutôt sur " + providers[origin.provider];
  entry.addEventListener("click", () => {
    closeModels();
    endRelay();
    setUpRelay(origin);
    relayText.focus();
  });
  return entry;
}

function startSuite(origin: StoredArchive, engine: Engine): void {
  closeModels();
  const draft = relayText.value;
  endRelay();
  const last = origin.messages[origin.messages.length - 1];
  talk = { key: undefined, engineId: engine.id, origin, continues: { key: origin.key, ...(last ? { messageId: last.id } : {}) } };
  relayFolder = origin.folderId ?? "";
  mountSuite(origin, engine);
  relayText.value = draft;
  relayText.focus();
}

function mountSuite(origin: StoredArchive, engine: Engine): void {
  mountRelay(readerRoot(), "Continuer avec " + engine.name + "…",
    "Une suite tenue ici avec " + engine.name + ", à partir de la conversation de " + providers[origin.provider] + ".",
    "Continuer avec " + engine.name, true);
}

/** The reply just archived: a sheen passes over it once, and its header says so a moment (relay.css). */
function markKept(): void {
  notifyReplyInTabTitle();
  const replies = readerRoot().querySelectorAll<HTMLElement>("article.message.assistant");
  const reply = replies[replies.length - 1];
  if (!reply) return;
  markArchived(reply);
}

/** A reply whose reader was left: saved as if it were still open, then said in the list's status line. */
async function finishLeft(session: RelaySession, outcome: RelayOutcome, place: { folder: string; tag: string } | undefined): Promise<void> {
  leftReplies.delete(session);
  const name = providers[session.archive.provider];
  try {
    if (outcome.status === "done" && outcome.update.status === "updated") {
      const { key, title } = outcome.update.update.summary;
      if (place) await placeNew(key, place);
      void backgroundSync();
      notifyReplyInTabTitle();
      status.textContent = "Réponse de " + name + " archivée : « " + title + " ».";
      return;
    }
    if (outcome.status === "stopped") return;
    const reason = outcome.status === "failed" ? outcome.reason : refreshText(outcome.update);
    status.textContent = "La réponse de " + name + " n’a pas pu être archivée : " + reason + ". Elle reste sur le site" +
      (session.archive.key ? " ; « Mettre à jour » la récupérera." : ".");
  } finally {
    // Another reader of this conversation may have taken it up meanwhile: its own window is not this one.
    void session.end();
    // The archive in its place, or its line under way gone.
    if (!byId("list-view").hidden) await renderList();
  }
}

addEventListener("beforeunload", event => {
  if (!relay?.sending && !leftReplies.size && !talking.size) return;
  // Leaving the archives page stops the replies still followed: the browser asks first.
  event.preventDefault();
  event.returnValue = "";
});

/* The model: the site's own list, read from its menu, and chosen there. */
/** The chip: the model, and its power when the site has one (« Opus 5.5 · High »). */
function showModelLabel(): void {
  const button = relayForm.querySelector<HTMLElement>("#relay-model")!;
  button.title = talk ? "Choisir le moteur, et son modèle" : "Choisir le modèle sur le site";
  if (talk) {
    // Held here, the chip says who answers: its dot where the message goes, then the moteur, model and power.
    const engine = talkEngines().find(each => each.id === talk!.engineId);
    const icon = relayForm.querySelector<HTMLElement>(".relay-model-icon")!;
    icon.replaceChildren(...(engine ? [engineIcon(engine, 15)] : []));
    icon.hidden = !engine;
    if (engine) button.dataset.tone = engineTone(engine);
    else delete button.dataset.tone;
    relayForm.querySelector(".relay-model-label")!.textContent = engine
      ? choiceLabel(engine, { ...(talk.model ? { model: talk.model } : {}), ...(talk.power ? { power: talk.power } : {}) }) + (talk.back ? " · ce message" : "") +
        (talk.context ? " · +" + talk.context.blocks.length + (talk.context.blocks.length > 1 ? " contextes" : " contexte") : "")
      : "Choisir qui répond";
    button.title = "Qui répond : le moteur, son modèle et sa puissance";
    button.setAttribute("aria-haspopup", "dialog");
    refreshNote();
    return;
  }
  // A site's conversation: its logo, then the model and power read there.
  const icon = relayForm.querySelector<HTMLElement>(".relay-model-icon")!;
  const site = relay ? siteEngine(relay) : undefined;
  icon.replaceChildren(...(site ? [engineIcon(site, 15)] : []));
  icon.hidden = !site;
  if (site) button.dataset.tone = engineTone(site);
  else delete button.dataset.tone;
  button.title = "Qui répond : le modèle et la puissance sur le site, ou une suite ici avec un autre moteur";
  button.setAttribute("aria-haspopup", "dialog");
  relayForm.querySelector<HTMLElement>("#relay-note")!.hidden = true;
  const choices = modelCache?.session === relay ? modelCache : undefined;
  const label = [choices?.current, choices?.power?.current].filter(Boolean).join(" · ");
  const joined = siteJoined && siteJoined.session === relay ? siteJoined.blocks.length : 0;
  relayForm.querySelector(".relay-model-label")!.textContent = (label || "Modèle du site") +
    (joined ? " · +" + joined + (joined > 1 ? " contextes" : " contexte") : "");
}

function closeModels(): void {
  relayForm.querySelector<HTMLElement>("#relay-who")!.hidden = true;
  relayForm.querySelector("#relay-model")!.setAttribute("aria-expanded", "false");
  relayForm.querySelectorAll(".compose-voice").forEach(each => each.setAttribute("aria-expanded", "false"));
}

/** « Qui répond »: the moteurs of a conversation held here, or a site's model and power in its own. */
function openModels(): void {
  if (talk) return openWho(talk);
  if (relay) openSiteWho(relay);
}

/** Notes what the extension finds on the site's page, into a file in the downloads (and the clipboard). */
async function diagnoseSite(fresh?: RelaySession): Promise<void> {
  const session = fresh ?? relay ?? talkWindow;
  if (!session) return;
  const still = () => !!fresh || (relay ?? talkWindow) === session;
  closeModels();
  showRelayState("Diagnostic du site…", { busy: true });
  try {
    const report = await session.diagnose(step => {
      if (step.phase === "opening") showRelayState("Ouverture de la conversation pour le diagnostic…", { busy: true });
    });
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    save("diagnostic-" + session.archive.provider + "-" + stamp + ".txt", "text/plain;charset=utf-8", report);
    const copied = await navigator.clipboard?.writeText(report).then(() => true, () => false) ?? false;
    if (still()) showRelayState("Diagnostic enregistré dans vos téléchargements" + (copied ? ", et copié" : "") + ".");
  } catch (error) {
    if (still()) {
      showRelayState("Diagnostic impossible : " + (error instanceof Error ? error.message : String(error)).replace(/\.$/, "") + ".", { failed: true });
    }
  } finally {
    // A window opened only for it: closed once done.
    if (fresh) void fresh.end();
  }
}

async function chooseModel(session: RelaySession, label: string): Promise<void> {
  closeModels();
  if (modelCache?.session === session && modelCache.current === label) return;
  showRelayState("Changement de modèle sur le site…", { busy: true });
  try {
    const current = await session.chooseModel(label) ?? label;
    if (composerSetup?.session === session) delete composerSetup.model;
    if (modelCache?.session === session) modelCache.current = current;
    if (relay !== session) return;
    showModelLabel();
    showRelayState("Modèle : " + current + ".");
  } catch (error) {
    if (relay === session) showRelayState("Échec : " + (error instanceof Error ? error.message : String(error)).replace(/\.$/, "") + ".", { failed: true });
  }
  relayText.focus();
}

async function choosePower(session: RelaySession, label: string, index: number, { keepOpen = false } = {}): Promise<void> {
  if (!keepOpen) closeModels();
  if (modelCache?.session === session && modelCache.power?.current === label) return;
  showRelayState("Changement de puissance sur le site…", { busy: true });
  try {
    const current = await session.choosePower(label, index) ?? label;
    if (composerSetup?.session === session) delete composerSetup.power;
    if (modelCache?.session === session && modelCache.power) modelCache.power.current = current;
    if (relay !== session) return;
    showModelLabel();
    showRelayState("Puissance : " + current + ".");
  } catch (error) {
    if (relay === session) showRelayState("Échec : " + (error instanceof Error ? error.message : String(error)).replace(/\.$/, "") + ".", { failed: true });
  }
  if (!keepOpen) relayText.focus();
}

byId("relay-model").addEventListener("click", () => void openModels());

document.addEventListener("click", event => {
  // A click outside the panel and its chip closes it.
  const who = relayForm.querySelector<HTMLElement>("#relay-who")!;
  const path = event.composedPath();
  const chips = (element: EventTarget) => element instanceof Element && element.matches(".compose-voice, .compose-add");
  if (!who.hidden && !path.includes(who) && !path.includes(relayForm.querySelector("#relay-model")!) && !path.some(chips)) closeModels();
  // So does « ＋ Ajouter »'s search, on the first question's page.
  const search = relayForm.querySelector<HTMLElement>("#engine-search");
  if (search && !search.hidden && !path.includes(search) && !path.includes(who) && !path.some(chips)) closeEngineSearch();
});

relayForm.addEventListener("submit", event => {
  event.preventDefault();
  void sendRelay();
});
relayText.addEventListener("keydown", event => {
  if (event.key === "Escape" && !relayText.value) {
    event.preventDefault();
    expandRelay(false, { focus: true });
    return;
  }
  if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  void sendRelay();
});
/* « + Nouvelle conversation »: straight to the page for the first question, on the site used last. */
const LAST_SITE = "archivist.relay.site";
byId("new-conversation").addEventListener("click", () => startConversation());

/** The moteurs asked together last, if they still can answer; else the one used last. */
function lastPicks(): Pick[] {
  try {
    const known = JSON.parse(localStorage.getItem(LAST_PICKS) ?? "[]") as Pick[];
    const picks = known.filter(each => composable().some(engine => engine.id === each?.engineId));
    if (picks.length > 1) {
      composePicks = picks.map(each => ({ ...each }));
      return composePicks;
    }
  } catch { /* none kept */ }
  const engine = engineFrom(localStorage.getItem(LAST_SITE)) ?? composable()[0];
  return engine ? [{ engineId: engine.id }] : [];
}

/** The address of the first question's page for these moteurs. */
function composeParams(picks: Pick[]): URLSearchParams {
  return new URLSearchParams({ new: picks.map(each => composable().find(engine => engine.id === each.engineId)).filter((each): each is Engine => !!each).map(engineParam).join(",") });
}

/**
 * Opens the page for a first question, its field holding `draft` when given (a folio, …) under
 * a first line for the question, the caret at its end: that line also names the conversation
 * until archived. The site used last, the folder and tag shown, unless `place` says otherwise.
 */
function startConversation(draft?: string, lead = "", place: { engine?: Engine; folder?: string; picks?: Pick[] } = {}): void {
  if (draft !== undefined) {
    relayText.value = lead + "\n\n" + draft;
    composeCaret = lead.length;
  }
  const engine = place.engine ?? engineFrom(localStorage.getItem(LAST_SITE)) ?? composable()[0];
  const params = place.picks ? composeParams(place.picks) : place.engine || draft !== undefined
    ? new URLSearchParams({ new: engine ? engineParam(engine) : "" }) : composeParams(lastPicks());
  const folder = place.folder ?? (shownFolder() !== "none" ? shownFolder() : "");
  if (folder) params.set("folder", folder);
  if (shownTag() && !("folder" in place)) params.set("tag", shownTag());
  history.pushState(null, "", "?" + params.toString());
  void route();
}
byId("relay-stop").addEventListener("click", () => {
  relay?.stop();
  talk?.session?.stop();
});
byId("relay-open").addEventListener("click", () => expandRelay(true, { focus: true }));
byId("relay-close").addEventListener("click", () => expandRelay(false, { focus: true }));
byId("relay-diagnose").addEventListener("click", () => void diagnoseSite());
byId("relay-show").addEventListener("click", () => {
  void (relay ?? talkWindow)?.show().then(shown => {
    if (!shown) showRelayState("La fenêtre est fermée : le prochain envoi la rouvrira.");
  });
});
addEventListener("pagehide", () => {
  void relay?.end();
  closeTalkWindow();
});

/** Under a suite's title: the archived conversation it goes on from, opened at the message where it parts. */
async function showOrigin(heading: HTMLElement, from: { key: string; messageId?: string }): Promise<void> {
  const summary = await getSummary(from.key).catch(() => undefined);
  const line = document.createElement("p");
  line.className = "continues";
  if (!summary) line.textContent = "Suite d’une conversation qui n’est plus dans les archives.";
  else {
    const link = document.createElement("a");
    const params = new URLSearchParams({ key: from.key, ...(from.messageId ? { m: from.messageId } : {}) });
    link.href = "?" + params.toString();
    link.textContent = "« " + summary.title + " »";
    link.addEventListener("click", event => {
      event.preventDefault();
      history.pushState(null, "", link.href);
      void route();
    });
    line.append("Suite de ", link, " (" + providers[summary.provider] + ")");
  }
  heading.after(line);
}

/** Shows an archive. `keepPlace`: it is already shown, and the page stays where it is (no flash, no jump). */
async function openReader(key: string, query = "", messageId = "", { keepPlace = false, analyst = false } = {}): Promise<void> {
  const place = scrollY;
  const previousUrls = keepPlace ? readerUrls : [];
  if (keepPlace) readerUrls = [];
  else {
    closeReader();
    byId("list-view").hidden = true;
    reader.hidden = false;
  }
  const root = readerRoot();
  if (!keepPlace) root.textContent = "Chargement…";
  try {
    const { archive, files } = await load(key);
    // The Analyste works with any engine (local, API or relay), unless switched off in settings.
    const withAnalyst = await analystEnabled();
    document.title = archive.conversation.title + " · Mes archives";
    byId("reader-title").textContent = providers[archive.provider] + " · " + formatDate(archive.updatedAt);
    const page = offlineHtml(relinked(archive, files, file => {
      const url = URL.createObjectURL(new Blob([file.bytes], { type: file.mime }));
      readerUrls.push(url);
      return url;
    }));
    // The archive's own page, isolated in a shadow root so its styles stay inside it.
    const parsed = new DOMParser().parseFromString(page, "text/html");
    // The exported page lists its brins at the end: here they are marked in the thread instead.
    parsed.querySelector(".brins-export")?.remove();
    root.replaceChildren(...Array.from(parsed.querySelectorAll("style, main"), node => document.importNode(node, true)));
    prepareReader(root);
    // The Analyste and « Mémoire » take turns in the column beside the reading, each opened by its
    // button in the bar: the conversation's memory is not the Analyste's, which is in its own window.
    const askAnalyst = (passage?: string, parts?: PassagePart[]) => { closeMemoryPanel(); void openReaderAnalyst(byId("reader-analyst"), root, archive, {
      ...(passage ? { passage } : {}),
      ...(parts ? { parts } : {}),
      disable: () => void openReader(key, "", "", { keepPlace: true }),
      changed: () => void backgroundSync(),
      answered: () => reviewAnalystAfterAnswer(analystMemory(key)),
      memory: redraw => analystMemorySection(analystMemory(key), redraw),
      resume: { available: () => !relayForm.hidden && relayForm.isConnected, take: resumeInReply }
    }); };
    (root as ShadowRoot & { bfAskAnalyst?: ((article: HTMLElement, passage: string) => void) | undefined }).bfAskAnalyst = withAnalyst
      ? (article, passage) => askAnalyst((article.classList.contains("user") ? "Question" : "Réponse") + "\n" + passage) : undefined;
    activateReader(root, readerControls, activateContent, evaluateDilExpression);
    showBrins(root, archive);
    // A selection, over one message or several: « ✧ Joindre » and « Exporter » beside « Retenir ».
    let openExportForIds: ((ids: string[]) => void) | undefined;
    setPassageActions({
      ...(withAnalyst ? { join: parts => askAnalyst(undefined, parts) } : {}),
      export: parts => openExportForIds?.(parts.map(part => part.messageId))
    });
    setUpRelay(archive); // At once: on a refresh in place, the field must not blink out.
    previousUrls.forEach(url => URL.revokeObjectURL(url));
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
    const from = archive.conversation.continues;
    if (from && heading) void showOrigin(heading, from);
    if (!keepPlace) reader.scrollIntoView?.();
    else if (scrollY !== place) scrollTo({ top: place });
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
    const template = (byId("row") as HTMLTemplateElement).content;
    const exporter = template.querySelector(".export")!.cloneNode(true) as HTMLElement;
    wireExporter(exporter, key);
    folders = await listFolders();
    let filed: { key: string; folderId?: string } = archive;
    const readerFolder = byId("reader-folder");
    showChip(readerFolder, folderOf(filed, folders));
    const openFolderChoice = (anchor: HTMLElement) => openMoveMenu(anchor as HTMLButtonElement, filed, summary => {
      if (!summary) return;
      filed = summary;
      showChip(readerFolder, folderOf(summary, folders));
    });
    readerFolder.title = "Changer de dossier";
    readerFolder.onclick = () => openFolderChoice(readerFolder);

    const move = template.querySelector(".move")!.cloneNode(true) as HTMLButtonElement;
    move.textContent = "Ranger dans un dossier…";
    const resume = document.createElement("button");
    resume.type = "button";
    resume.className = "resume";
    resume.textContent = "Reprendre ailleurs";
    resume.title = "Ouvre une nouvelle conversation, sur un autre site, avec celle-ci au format IA comme premier message, pour la continuer avec tout son contexte";
    const hasAnsweringEngine = composable().length > 0;
    resume.hidden = !hasAnsweringEngine;
    const propose = document.createElement("button");
    propose.type = "button";
    propose.className = "propose-fils";
    propose.textContent = "Tirer les fils";
    propose.title = "Demande à une IA ce que cette conversation établit : ses propositions deviennent des fils « Proposé », avec leurs passages, à valider dans « À revoir »";
    propose.hidden = !hasAnsweringEngine;

    // Segmented group for the side drawers (Analyste & Mémoire).
    const analystButton = document.createElement("button");
    analystButton.type = "button";
    analystButton.className = "reader-analyst-open";
    analystButton.textContent = "✧ Analyste";
    analystButton.title = "Discuter de cette conversation avec une IA, dans une conversation séparée. Rien ne part sans « Envoyer ».";
    analystButton.hidden = !withAnalyst;
    analystButton.addEventListener("click", () => askAnalyst());
    const memoryContext: MemoryPanelContext = {
      key, root,
      engine: () => talk ? talkEngines().find(each => each.id === talk!.engineId) : undefined,
      changed: () => void backgroundSync(),
      waiting: count => markMemoryButton(key, count),
      split: current => {
        const { lead, draft } = splitDraft(current);
        startConversation(draft, lead, { folder: current.folderId ?? "" });
      }
    };
    memoryContext.extras = memoryExtras(memoryReview(key), root);
    memoryShown = memoryContext;
    const memoryButton = document.createElement("button");
    memoryButton.type = "button";
    memoryButton.className = "reader-memory-open";
    memoryButton.textContent = "Mémoire";
    memoryButton.dataset.key = key;
    memoryButton.title = "Ce que Brinfolio sait de cette conversation, et ce qu’un modèle local ou une API en reçoit quand elle ne tient plus entière";
    memoryButton.addEventListener("click", () => {
      closeReaderAnalyst();
      void openMemoryPanel(byId("reader-memory"), memoryContext);
    });
    const panelsGroup = document.createElement("span");
    panelsGroup.className = "reader-bar-panels";
    panelsGroup.setAttribute("role", "group");
    panelsGroup.setAttribute("aria-label", "Panneaux latéraux");
    panelsGroup.append(analystButton, memoryButton);

    // Compact popovers for Export and secondary actions (⋯).
    let closeReaderPopovers: (() => void) | undefined;
    const wirePopover = (trigger: HTMLButtonElement, panel: HTMLElement) => {
      const close = () => {
        panel.hidden = true;
        trigger.setAttribute("aria-expanded", "false");
        document.removeEventListener("pointerdown", outside, true);
        document.removeEventListener("keydown", onKey);
        if (closeReaderPopovers === close) closeReaderPopovers = undefined;
      };
      const outside = (event: Event) => {
        if (!panel.contains(event.target as Node) && !trigger.contains(event.target as Node)) close();
      };
      const onKey = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        close();
        trigger.focus();
      };
      trigger.addEventListener("click", () => {
        const wasOpen = !panel.hidden;
        closeReaderPopovers?.();
        if (wasOpen) return;
        panel.hidden = false;
        trigger.setAttribute("aria-expanded", "true");
        closeReaderPopovers = close;
        document.addEventListener("pointerdown", outside, true);
        document.addEventListener("keydown", onKey);
      });
      return close;
    };

    const exportWrap = document.createElement("span");
    exportWrap.className = "reader-popover-wrap";
    const exportTrigger = document.createElement("button");
    exportTrigger.type = "button";
    exportTrigger.className = "reader-export-trigger";
    exportTrigger.setAttribute("aria-haspopup", "dialog");
    exportTrigger.setAttribute("aria-expanded", "false");
    exportTrigger.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11"/><path d="m7 11 5 5 5-5"/><path d="M5 19h14"/></svg><span>Exporter</span><span class="reader-export-caret" aria-hidden="true">▾</span>`;
    const exportPopover = document.createElement("div");
    exportPopover.className = "reader-popover reader-export-popover";
    exportPopover.hidden = true;
    exportPopover.append(exporter);
    exportWrap.append(exportTrigger, exportPopover);
    const closeExportPopover = wirePopover(exportTrigger, exportPopover);
    endExportPick?.();
    const exportPicker = attachExportPicker(exporter, {
      root, archive,
      onStart: closeExportPopover,
      onExport: (format, numbers, button, withAnalyst) => runExport(key, format as Format, button, withAnalyst, numbers)
    });
    openExportForIds = exportPicker.openForIds;
    endExportPick = exportPicker.stop;

    const moreWrap = document.createElement("span");
    moreWrap.className = "reader-popover-wrap";
    const moreTrigger = document.createElement("button");
    moreTrigger.type = "button";
    moreTrigger.className = "reader-more-trigger";
    moreTrigger.textContent = "⋯";
    moreTrigger.title = "Plus d’actions";
    moreTrigger.setAttribute("aria-label", "Plus d’actions");
    moreTrigger.setAttribute("aria-haspopup", "menu");
    moreTrigger.setAttribute("aria-expanded", "false");
    const morePopover = document.createElement("div");
    morePopover.className = "reader-popover reader-more-popover";
    morePopover.setAttribute("role", "menu");
    morePopover.hidden = true;
    const moreSep = document.createElement("div");
    moreSep.className = "reader-more-sep";
    moreSep.hidden = !hasAnsweringEngine;
    morePopover.append(propose, resume, moreSep, move);
    moreWrap.append(moreTrigger, morePopover);
    const closeMore = wirePopover(moreTrigger, morePopover);

    propose.addEventListener("click", () => {
      closeMore();
      void readArchive(key).then(current => current && openFilProposals({
        archive: current,
        showReview: () => {
          history.pushState(null, "", "?" + new URLSearchParams({ view: "fils", folder: current.folderId ?? "none", status: "review" }).toString());
          void route();
        },
        refresh: () => void renderList()
      })).catch(error => { status.textContent = "Propositions impossibles : " + (error instanceof Error ? error.message : String(error)); });
    });
    resume.addEventListener("click", () => {
      closeMore();
      void resumeElsewhere(key, filed.folderId);
    });
    move.addEventListener("click", () => {
      closeMore();
      openFolderChoice(moreTrigger);
    });

    actions.replaceChildren(panelsGroup, exportWrap, moreWrap);
    markMemoryButton(key, openProposals(archive.memory).length);
    // Opened on this conversation, it follows its changes (a new answer, a brin kept).
    if (memoryPanelOpen(key)) void drawMemory(byId("reader-memory"), memoryContext);
    else closeMemoryPanel();
    if (analyst && withAnalyst) askAnalyst();
    allArchives = await listArchives();
    tagEditor(byId("reader-tags"), archive);
  } catch (error) {
    root.textContent = error instanceof Error ? error.message : String(error);
  }
}

/**
 * « Reprendre ailleurs »: a new conversation whose first message is this one in « Format IA »,
 * on the site used last unless that is this conversation's own, filed in the same folder.
 */
async function resumeElsewhere(key: string, folder: string | undefined): Promise<void> {
  const archive = await readArchive(key);
  if (!archive) return;
  const last = engineFrom(localStorage.getItem(LAST_SITE));
  const others = composable().filter(each => each.site !== archive.provider);
  const engine = last && last.site !== archive.provider ? last : others[0] ?? engineFrom(archive.provider);
  const lead = "Voici une conversation que j’ai eue avec " + providers[archive.provider] + ". Reprenons-la là où elle s’est arrêtée.";
  startConversation(exportForAi(archive), lead, { ...(engine ? { engine } : {}), folder: folder ?? "" });
}

/** The « Mémoire » panel's context for the conversation read. */
let memoryShown: MemoryPanelContext | undefined;
/** The memory's moteur for a conversation (memory-review.ts): its proposals redraw the panel when it is open. */
function memoryReview(key: string): MemoryReviewContext {
  return {
    key,
    engines: () => engineList,
    answering: () => talk ? talkEngines().find(each => each.id === talk!.engineId) : undefined,
    changed: () => {
      void backgroundSync();
      if (memoryShown?.key === key && memoryPanelOpen(key) && !reader.hidden) void drawMemory(byId("reader-memory"), memoryShown);
      else void readArchive(key).then(archive => markMemoryButton(key, openProposals(archive?.memory).length)).catch(() => undefined);
    },
    split: (draft, lead, folderId) => startConversation(draft, lead, { folder: folderId ?? "" })
  };
}

/** Proposals of the conversation's memory waiting, on the bar's « Mémoire »: « Mémoire 2 ». */
function markMemoryButton(key: string, waiting: number): void {
  const button = document.querySelector<HTMLElement>(".reader-memory-open");
  if (!button || button.dataset.key !== key) return;
  button.querySelector(".reader-memory-count")?.remove();
  if (!waiting) return;
  const count = document.createElement("span");
  count.className = "reader-memory-count panel-tab-count";
  count.textContent = String(waiting);
  count.title = waiting + (waiting > 1 ? " propositions attendent" : " proposition attend") + " votre accord";
  button.append(count);
}

/** The Analyste's own memory for a conversation (analyst-memory.ts): in its window, redrawn there. */
function analystMemory(key: string): AnalystMemoryContext {
  return {
    key, engines: () => engineList,
    changed: () => {
      void backgroundSync();
      (document.getElementById("reader-analyst") as AnalystDialog | null)?.bfRefreshMemory?.();
    }
  };
}

/** Active partial-export message picker in the reader, if any. */
let endExportPick: (() => void) | undefined;

function closeReader(): void {
  endExportPick?.();
  endExportPick = undefined;
  closeReaderAnalyst();
  closeMemoryPanel();
  endBrins();
  byId("reader-folder").hidden = true;
  byId("reader-tags").replaceChildren();
  readerUrls.forEach(url => URL.revokeObjectURL(url));
  readerUrls = [];
  reader.hidden = true;
  settingsView.hidden = true;
  byId("list-view").hidden = false;
  document.title = "Mes archives · Brinfolio";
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

/**
 * Asks before doing something, in the page's own window rather than the browser's: resolves to
 * true once the action is chosen, false on « Annuler », Échap or a second question.
 */
let answerPending: ((answer: boolean) => void) | undefined;

function askUser({ title, text, ok, path, danger = false }: { title: string; text: string[]; ok: string; path?: string; danger?: boolean }): Promise<boolean> {
  const dialog = byId("ask-dialog") as HTMLDialogElement;
  const okButton = byId("ask-ok") as HTMLButtonElement;
  const cancel = byId("ask-cancel") as HTMLButtonElement;
  answerPending?.(false);
  byId("ask-title").textContent = title;
  const paragraphs = text.map(line => {
    const paragraph = document.createElement("p");
    paragraph.textContent = line;
    return paragraph;
  });
  if (path) {
    const shown = document.createElement("p");
    shown.className = "path";
    shown.textContent = path;
    paragraphs.unshift(shown);
  }
  byId("ask-text").replaceChildren(...paragraphs);
  okButton.textContent = ok;
  okButton.classList.toggle("danger", danger);
  return new Promise(resolve => {
    const answer = (value: boolean) => {
      if (answerPending !== answer) return;
      answerPending = undefined;
      okButton.onclick = cancel.onclick = dialog.oncancel = null;
      if (typeof dialog.close === "function") dialog.close();
      else dialog.removeAttribute("open");
      resolve(value);
    };
    answerPending = answer;
    okButton.onclick = () => answer(true);
    cancel.onclick = () => answer(false);
    dialog.oncancel = event => { event.preventDefault(); answer(false); };
    if (typeof dialog.showModal === "function") {
      if (!dialog.open) dialog.showModal();
    } else dialog.setAttribute("open", "");
    // Undoing nothing by mistake: on a removal, Entrée cancels.
    (danger ? cancel : okButton).focus();
  });
}

function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Élément manquant : ${id}`);
  return element;
}
