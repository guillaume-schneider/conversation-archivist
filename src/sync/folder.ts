import { isSite, siteForOrigin } from "../shared/web-providers";
import { validEngineRef, validUsage } from "../engines/engine";
import { archiveBaseName } from "../views/export/filename";
import { sha256Hex } from "../shared/utils";
import { migrateArchive } from "../data/migrate";
import { exportJson } from "../views/export/json-exporter";
import { exportMarkdown } from "../views/export/markdown-exporter";
import { offlineHtml } from "../views/export/offline-assets";
import { sanitizeHtml } from "../render/html-sanitizer";
import { parseBrins } from "../data/brins";
import { parseMemory } from "../data/memory";
import { remoteBase } from "./base";
import { connectCentral } from "./central";
import { DRIVE_FOLDER, driveSignedIn } from "./gdrive";
import { findFoldersFile, importFolders, syncFolderList } from "../data/folders";
import { syncConsultations, restoreConsultations } from "./consultations";
import { restoreAnalyses, syncAnalyses } from "./analyses";
import { keptOutOfBackups } from "../data/consultations";
import { syncFolioList } from "../data/folios";
import { syncFilList } from "../data/fils";
import { syncEngineList } from "../data/engines";
import { RENDER_VERSION } from "../render/render";
import { clearDownloadsIndex, downloadsAvailable, openDownloadsFolder } from "./downloads-folder";
import { MemoryFolder } from "./memory-folder";
import { importSessions, isSessionFile } from "./agent-import";
import { noteSync } from "./sync-settings";
import { reportProgress, startSync, syncCancelled } from "./sync-progress";
import type { ArchiveSummary, StoredArchive } from "../data/schema";
import {
  deleteArchive,
  deleteSyncRecords,
  getSetting,
  getSummary,
  listArchives,
  listSyncRecords,
  putFile,
  putSyncRecord,
  readArchive,
  readFiles,
  saveArchive,
  setSetting,
  type SyncRecord
} from "../data/store";

/**
 * The backup folder: a folder on disk, chosen once, that mirrors the library. Each archive
 * gets a subfolder (conversation.json, .md, .html and assets/) rewritten in place when the
 * archive changes. conversation.json is the full archive, so the folder can restore the
 * library after the extension was removed.
 *
 * Chrome lets a page keep the folder's handle but asks again for access after a restart:
 * a sync started without a click (popup, page load) skips the folder until access is
 * given back from the archives page.
 */

// The File System Access API is not in TypeScript's DOM library yet.
type Permission = "granted" | "denied" | "prompt";
interface FileHandle {
  kind: "file";
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: BufferSource | string): Promise<void>; close(): Promise<void> }>;
}
export interface FolderHandle {
  kind: "directory";
  name: string;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FolderHandle>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandle>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
  values(): AsyncIterable<FolderHandle | FileHandle>;
  queryPermission(options: { mode: "readwrite" }): Promise<Permission>;
  requestPermission(options: { mode: "readwrite" }): Promise<Permission>;
}
type Picker = (options: { id?: string; mode?: "readwrite"; startIn?: string }) => Promise<FolderHandle>;

/** picker: a folder chosen on disk. downloads: Downloads/Conversation Archivist, where pages cannot write to disk (Brave). */
export type BackupVia = "picker" | "downloads";

export type FolderState =
  /** service: a base in the cloud (none: the program's folder); signedIn false: sign-in to redo. */
  | { state: "central"; name: string; pending: number; service?: "gdrive"; signedIn?: boolean }
  | { state: "unsupported" }
  | { state: "none"; via: BackupVia }
  | { state: "disconnected" | "ready"; via: BackupVia; name: string; pending: number };

/** What a sync did, for the pages to report. */
export interface SyncReport {
  folder?: string;
  /** False when the folder is missing, unsupported, or waiting for access. */
  done: boolean;
  written: number;
  removed: number;
  failures: string[];
  /** Central base only: archives received from other browsers, and deleted there. */
  pulled?: number;
  deletedHere?: number;
  /** Central base only: archives missing from the base (deleted by hand there, or lost), sent again. */
  restored?: number;
  /** Stopped by « Annuler »: the rest waits for the next sync. */
  cancelled?: boolean;
}

const ACCESS = { mode: "readwrite" } as const;
let cached: FolderHandle | undefined;

export function folderSupported(): boolean {
  return typeof (globalThis as { showDirectoryPicker?: Picker }).showDirectoryPicker === "function";
}

export function backupVia(): BackupVia | undefined {
  return folderSupported() ? "picker" : downloadsAvailable() ? "downloads" : undefined;
}

async function getFolder(): Promise<FolderHandle | undefined> {
  const via = backupVia();
  if (via === "downloads") return await getSetting("backupMode") === "downloads" ? openDownloadsFolder() : undefined;
  if (via === "picker") cached ??= await getSetting<FolderHandle>("backupFolder");
  return via ? cached : undefined;
}

/** Asks for a folder (or turns on the copy in Downloads), and copies the whole library into it. */
export async function chooseFolder(): Promise<SyncReport> {
  const via = backupVia();
  if (via === "picker") {
    const picker = (globalThis as { showDirectoryPicker?: Picker }).showDirectoryPicker!;
    const handle = await picker({ id: "archivist-backup", mode: "readwrite", startIn: "documents" });
    cached = handle;
    await setSetting("backupFolder", handle);
  } else if (via === "downloads") {
    await setSetting("backupMode", "downloads");
  } else {
    throw new Error("Ce navigateur ne permet pas de copier les archives sur le disque.");
  }
  await deleteSyncRecords(); // Another folder: everything has to be written again.
  return syncFolder(true);
}

/** Stops mirroring. The folder and its files stay on disk. */
export async function forgetFolder(): Promise<void> {
  cached = undefined;
  await setSetting("backupFolder", undefined);
  await setSetting("backupMode", undefined);
  await clearDownloadsIndex();
  await deleteSyncRecords();
}

export async function folderState(): Promise<FolderState> {
  if (await remoteBase() === "gdrive") {
    return { state: "central", service: "gdrive", name: "Google Drive › " + DRIVE_FOLDER, pending: (await pendingWork()).length, signedIn: await driveSignedIn() };
  }
  const host = await connectCentral();
  if (host) return { state: "central", name: host.root, pending: (await pendingWork()).length };
  const via = backupVia();
  if (!via) return { state: "unsupported" };
  const handle = await getFolder();
  if (!handle) return { state: "none", via };
  const permission = await handle.queryPermission(ACCESS);
  const pending = (await pendingWork(true)).length;
  return { state: permission === "granted" ? "ready" : "disconnected", via, name: handle.name, pending };
}

type Work = { summary: ArchiveSummary; record?: SyncRecord } | { deleted: SyncRecord };

/** `rendered`: a folder of its own, whose pages are written again when the rendering changes. */
async function pendingWork(rendered = false, takeOut = false): Promise<Work[]> {
  const [summaries, records, left] = await Promise.all([listArchives(), listSyncRecords(), keptOutOfBackups()]);
  const byKey = new Map(records.map(record => [record.key, record]));
  // Left out: the Analyste's conversations, taken out of a folder they were copied to before.
  const work: Work[] = records.filter(record => record.deleted || (takeOut && left.has(record.key))).map(deleted => ({ deleted }));
  for (const summary of summaries) {
    if (left.has(summary.key)) continue;
    const record = byKey.get(summary.key);
    const stale = !record || record.deleted || record.updatedAt !== summary.updatedAt || (rendered && record.render !== RENDER_VERSION);
    if (stale) work.push({ summary, ...(record ? { record } : {}) });
  }
  return work;
}

/**
 * Brings the folder up to date with the library. `interactive` (a click) may ask Chrome for
 * access again; otherwise a folder waiting for access is left for later.
 */
export async function syncFolder(interactive: boolean): Promise<SyncReport> {
  const report: SyncReport = { done: false, written: 0, removed: 0, failures: [] };
  const root = await getFolder();
  if (!root) return report;
  report.folder = root.name;
  let permission = await root.queryPermission(ACCESS);
  if (permission !== "granted" && interactive) permission = await root.requestPermission(ACCESS);
  if (permission !== "granted") return report;
  await recordsFor("folder");
  await syncFolderList(root, "folder:" + root.name).catch(error => {
    report.failures.push("Dossiers — " + (error instanceof Error ? error.message : String(error)));
  });
  await syncFolioList(root, "folder:" + root.name).catch(error => {
    report.failures.push("Folios — " + (error instanceof Error ? error.message : String(error)));
  });
  await syncConsultations(root, "folder:" + root.name, backupVia() === "downloads").catch(error => {
    report.failures.push("Consultations — " + (error instanceof Error ? error.message : String(error)));
  });
  await syncAnalyses(root, "folder:" + root.name, backupVia() === "downloads").catch(error => {
    report.failures.push("Analyste — " + (error instanceof Error ? error.message : String(error)));
  });
  await syncFilList(root, "folder:" + root.name).catch(error => {
    report.failures.push("Fils — " + (error instanceof Error ? error.message : String(error)));
  });
  await syncEngineList(root, "folder:" + root.name).catch(error => {
    report.failures.push("Moteurs — " + (error instanceof Error ? error.message : String(error)));
  });
  const used = new Set((await listSyncRecords()).map(record => record.folder));
  const works = await pendingWork(true, backupVia() !== "downloads");
  startSync();
  for (const [n, work] of works.entries()) {
    if (syncCancelled()) {
      report.cancelled = true;
      break;
    }
    if (works.length > 1) reportProgress({ done: n, total: works.length, label: root.name });
    try {
      if ("deleted" in work) {
        await root.removeEntry(work.deleted.folder, { recursive: true }).catch(error => {
          if ((error as Error).name !== "NotFoundError") throw error;
        });
        await deleteSyncRecords([work.deleted.key]);
        report.removed++;
        continue;
      }
      const folder = work.record?.folder ?? await freeFolderName(root, work.summary, used);
      used.add(folder);
      await writeArchive(root, folder, work.summary.key);
      report.written++;
    } catch (error) {
      const title = "deleted" in work ? work.deleted.folder : work.summary.title;
      report.failures.push(title + " — " + (error instanceof Error ? error.message : String(error)));
    }
  }
  if (works.length > 1) reportProgress({ done: works.length, total: works.length, label: root.name, finished: true });
  report.done = report.failures.length === 0 && !report.cancelled;
  await noteSync(report);
  return report;
}

/** Deletes an archive from the library, and from the backup folder at the next sync. */
export async function removeArchive(key: string): Promise<void> {
  const [record, summary] = await Promise.all([(await listSyncRecords()).find(item => item.key === key), getSummary(key)]);
  await deleteArchive(key);
  if (record) await putSyncRecord({ ...record, deleted: true, ...(summary ? { deletedVersion: summary.updatedAt } : {}) });
}

/** A subfolder name for a new archive, never one holding another conversation's copy. */
export async function freeFolderName(root: FolderHandle, summary: ArchiveSummary, used: Set<string>): Promise<string> {
  const base = archiveBaseName(new Date(summary.createdAt), summary.provider, summary.title);
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : base + "-" + n;
    if (used.has(name)) continue;
    const existing = await root.getDirectoryHandle(name).catch(() => undefined);
    if (!existing) return name;
    const owner = await readJson(existing).catch(() => undefined);
    if (owner?.key === summary.key) return name;
  }
}

/**
 * Restores the archive(s) of a ZIP: a conversation's « ZIP complet », or a whole backup folder
 * zipped. A Claude Code session (.jsonl) is taken in as an archive (sync/agent-import.ts).
 */
export async function importZip(file: File): Promise<ImportReport> {
  if (/\.jsonl$/i.test(file.name)) return importSessions([file]);
  return importFrom(await MemoryFolder.fromZip(new Uint8Array(await file.arrayBuffer()), file.name), false);
}

/**
 * Writes an archive's subfolder. Images already there are kept unless `overwriteAssets`:
 * the same name may hold another image when two browsers archived the conversation apart.
 */
export async function writeArchive(root: FolderHandle, folder: string, key: string, record = true, overwriteAssets = false): Promise<StoredArchive | undefined> {
  const [archive, files] = await Promise.all([readArchive(key), readFiles(key)]);
  if (!archive) return undefined;
  const dir = await root.getDirectoryHandle(folder, { create: true });
  const assets = await dir.getDirectoryHandle("assets", { create: true });
  const wanted = new Map<string, ArrayBuffer>();
  for (const item of archive.attachments) {
    const file = files.get(item.id);
    if (file && item.localPath?.startsWith("assets/")) wanted.set(item.localPath.slice(7), file.bytes);
  }
  const present = new Set<string>();
  for await (const entry of assets.values()) present.add(entry.name);
  // Files first: the archive written last never points at a file that is not there yet.
  for (const [name, bytes] of wanted) if (overwriteAssets || !present.has(name)) await writeFile(assets, name, bytes);
  for (const name of present) if (!wanted.has(name)) await assets.removeEntry(name);
  await writeFile(dir, "conversation.md", exportMarkdown(archive));
  await writeFile(dir, "conversation.html", offlineHtml(archive));
  await writeFile(dir, "conversation.json", exportJson(archive));
  if (record) await putSyncRecord({ key, folder, updatedAt: archive.updatedAt, render: RENDER_VERSION });
  return archive;
}

export async function writeFile(dir: FolderHandle, name: string, data: ArrayBuffer | string): Promise<void> {
  const writable = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await writable.write(data);
  await writable.close();
}

export async function readJson(dir: FolderHandle): Promise<StoredArchive> {
  const file = await (await dir.getFileHandle("conversation.json")).getFile();
  return JSON.parse(await file.text()) as StoredArchive;
}

export interface ImportReport {
  imported: number;
  skipped: number;
  failures: string[];
}

/** Restores archives from folders picked with a file input: one conversation's folder, or the whole backup folder. */
export async function importFiles(files: File[]): Promise<ImportReport> {
  // Claude Code's sessions, when the folder picked holds them (~/.claude/projects, or one project of it).
  const sessions = files.filter(file => isSessionFile(file.webkitRelativePath || file.name));
  const report = await importFrom(MemoryFolder.fromFiles(files.filter(file => !sessions.includes(file))), false);
  if (!sessions.length) return report;
  const taken = await importSessions(sessions.map(file => ({ name: file.name, path: file.webkitRelativePath || file.name, text: () => file.text() })));
  return { imported: report.imported + taken.imported, skipped: report.skipped + taken.skipped, failures: [...report.failures, ...taken.failures] };
}

export async function importFolder(): Promise<ImportReport> {
  const root = backupVia() === "picker" ? await getFolder() : undefined;
  if (!root) throw new Error("Choisissez d’abord le dossier de sauvegarde.");
  if (await root.queryPermission(ACCESS) !== "granted" && await root.requestPermission(ACCESS) !== "granted") {
    throw new Error("Accès au dossier refusé.");
  }
  return importFrom(root, true);
}

/** The subfolders holding a conversation.json, at the top or one level down (a ZIP re-made by hand). */
async function archiveFolders(root: FolderHandle): Promise<{ dir: FolderHandle; archive: StoredArchive }[]> {
  const found: { dir: FolderHandle; archive: StoredArchive }[] = [];
  for await (const entry of root.values()) {
    if (entry.kind !== "directory") continue;
    const archive = await readJson(entry).catch(() => undefined);
    if (archive) found.push({ dir: entry, archive });
    else {
      for await (const inner of entry.values()) {
        if (inner.kind !== "directory") continue;
        const nested = await readJson(inner).catch(() => undefined);
        if (nested) found.push({ dir: inner, archive: nested });
      }
    }
  }
  return found;
}

async function importFrom(root: FolderHandle, record: boolean): Promise<ImportReport> {
  const report: ImportReport = { imported: 0, skipped: 0, failures: [] };
  // The archives-page folders travel with them: without their names, archives would come back unfiled.
  await importFolders(await findFoldersFile(root).catch(() => []));
  for (const { dir: entry, archive } of await archiveFolders(root)) {
    try {
      checkArchive(archive);
      const existing = await getSummary(archive.key);
      if (existing && existing.updatedAt >= archive.updatedAt) {
        report.skipped++;
        continue;
      }
      await restoreArchive(entry, archive);
      if (record) await putSyncRecord({ key: archive.key, folder: entry.name, updatedAt: archive.updatedAt });
      report.imported++;
    } catch (error) {
      report.failures.push(entry.name + " — " + (error instanceof Error ? error.message : String(error)));
    }
  }
  try {
    const groups = await restoreConsultations(root);
    if (groups) { report.imported += groups.imported; report.skipped += groups.skipped; }
  } catch (error) { report.failures.push("Consultations — " + String(error)); }
  try {
    const dialogues = await restoreAnalyses(root);
    if (dialogues) { report.imported += dialogues.imported; report.skipped += dialogues.skipped; }
  } catch (error) { report.failures.push("Analyste — " + String(error)); }
  return report;
}

export function checkArchive(archive: StoredArchive): void {
  if (archive.key === undefined && Array.isArray(archive.messages)) {
    throw new Error("export simple, sans suivi : ouvrez la conversation et cliquez « Enregistrer dans les archives »");
  }
  if (!/^[\w-]+:[\w-]+$/.test(archive.key) || (!isSite(archive.key.split(":")[0]!) && !/^(claude-code|codex|brinfolio):/.test(archive.key)) || !Array.isArray(archive.messages) || !Array.isArray(archive.attachments)) {
    throw new Error("conversation.json illisible");
  }
  // A moteur's name is shown: one that does not read as one is dropped, the reply kept.
  for (const message of archive.messages) {
    if (message.engine !== undefined && !validEngineRef(message.engine)) delete message.engine;
    if (message.usage !== undefined && !validUsage(message.usage)) delete message.usage;
    if (message.power !== undefined && (typeof message.power !== "string" || message.power.length > 80)) delete message.power;
    if (message.context !== undefined && (!Array.isArray(message.context) || message.context.length > 20 ||
      !message.context.every(part => !!part && typeof part.label === "string" && part.label.length <= 200 && Number.isSafeInteger(part.chars) && part.chars >= 0))) delete message.context;
  }
  // A site's conversation is opened in a window: only on its own site, never another address.
  const threads = archive.conversation?.threads;
  if (threads !== undefined) {
    if (archive.provider !== "brinfolio" || !threads || typeof threads !== "object") delete archive.conversation.threads;
    else for (const [id, thread] of Object.entries(threads)) {
      if (!validThread(thread)) delete threads[id];
    }
  }
  migrateArchive(archive);
}

function validThread(thread: unknown): boolean {
  const each = thread as { key?: unknown; url?: unknown; seen?: unknown };
  return !!each && typeof each === "object" && typeof each.seen === "string" && !!each.seen &&
    typeof each.url === "string" && !!siteForOrigin(URL.parse(each.url)?.origin ?? "") &&
    (each.key === undefined || typeof each.key === "string" && /^[\w-]+:[\w-]+$/.test(each.key) && each.key.startsWith(siteForOrigin(URL.parse(each.url)?.origin ?? "") + ":"));
}

/** Puts a folder's archive and its files into the library, in place of the local version. */
export async function restoreArchive(dir: FolderHandle, archive: StoredArchive): Promise<void> {
  // The file may have been edited by hand: render nothing it could have slipped in.
  for (const item of [...archive.messages, ...(archive.artifacts ?? [])]) {
    if (item.html) item.html = sanitizeHtml(item.html);
  }
  const brins = parseBrins(archive.brins);
  if (brins) archive.brins = brins;
  else delete archive.brins;
  const memory = parseMemory(archive.memory);
  if (memory) archive.memory = memory;
  else delete archive.memory;
  const assets = await dir.getDirectoryHandle("assets").catch(() => undefined);
  for (const item of archive.attachments) {
    if (item.status !== "downloaded" || !item.localPath?.startsWith("assets/")) continue;
    const file = await assets?.getFileHandle(item.localPath.slice(7)).then(handle => handle.getFile()).catch(() => undefined);
    if (!file) {
      item.status = "failed";
      item.warnings = ["ASSET_UNAVAILABLE"];
      continue;
    }
    const bytes = await file.arrayBuffer();
    if (!item.sha256) { const digest = await sha256Hex(bytes); if (digest) item.sha256 = digest; }
    await putFile({ key: archive.key, id: item.id, mime: item.mimeType ?? (file.type || "application/octet-stream"), bytes });
  }
  const local = await readArchive(archive.key);
  const kept = new Set(archive.attachments.map(item => item.id));
  await saveArchive(archive, (local?.attachments ?? []).map(item => item.id).filter(id => !kept.has(id)));
}

/**
 * Sync records say what a target already holds. Those of another target (the folder copy
 * before the central base was installed, or another base) would read here as "deleted in
 * another browser": they are dropped, and that target is compared afresh.
 */
export async function recordsFor(target: string): Promise<void> {
  const previous = await getSetting<string>("syncTarget");
  if (previous === target) return;
  if (previous !== undefined || target !== "folder") await deleteSyncRecords();
  await setSetting("syncTarget", target);
}
