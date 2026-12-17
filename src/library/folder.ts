import { archiveBaseName } from "../export/filename";
import { exportJson } from "../export/json-exporter";
import { exportMarkdown } from "../export/markdown-exporter";
import { offlineHtml } from "../export/offline-assets";
import { sanitizeHtml } from "../normalization/html-sanitizer";
import { CentralFolder, connectCentral, readIndex, type CentralEntry, type HostConnection } from "./central";
import { clearDownloadsIndex, downloadsAvailable, openDownloadsFolder } from "./downloads-folder";
import { MemoryFolder } from "./memory-folder";
import type { ArchiveSummary, StoredArchive } from "../shared/schema";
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
} from "./store";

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
  | { state: "central"; name: string; pending: number }
  | { state: "unsupported" }
  | { state: "none"; via: BackupVia }
  | { state: "disconnected" | "ready"; via: BackupVia; name: string; pending: number };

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
  const host = await connectCentral();
  if (host) return { state: "central", name: host.root, pending: (await pendingWork()).length };
  const via = backupVia();
  if (!via) return { state: "unsupported" };
  const handle = await getFolder();
  if (!handle) return { state: "none", via };
  const permission = await handle.queryPermission(ACCESS);
  const pending = (await pendingWork()).length;
  return { state: permission === "granted" ? "ready" : "disconnected", via, name: handle.name, pending };
}

type Work = { summary: ArchiveSummary; record?: SyncRecord } | { deleted: SyncRecord };

async function pendingWork(): Promise<Work[]> {
  const [summaries, records] = await Promise.all([listArchives(), listSyncRecords()]);
  const byKey = new Map(records.map(record => [record.key, record]));
  const work: Work[] = records.filter(record => record.deleted).map(deleted => ({ deleted }));
  for (const summary of summaries) {
    const record = byKey.get(summary.key);
    if (!record || record.deleted || record.updatedAt !== summary.updatedAt) work.push({ summary, ...(record ? { record } : {}) });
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
  const used = new Set((await listSyncRecords()).map(record => record.folder));
  for (const work of await pendingWork()) {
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
  report.done = report.failures.length === 0;
  return report;
}

/** Deletes an archive from the library, and from the backup folder at the next sync. */
export async function removeArchive(key: string): Promise<void> {
  const record = (await listSyncRecords()).find(item => item.key === key);
  await deleteArchive(key);
  if (record) await putSyncRecord({ ...record, deleted: true });
}

/** A subfolder name for a new archive, never one holding another conversation's copy. */
async function freeFolderName(root: FolderHandle, summary: ArchiveSummary, used: Set<string>): Promise<string> {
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

/** Restores the archive(s) of a ZIP: a conversation's « ZIP complet », or a whole backup folder zipped. */
export async function importZip(file: File): Promise<ImportReport> {
  return importFrom(await MemoryFolder.fromZip(new Uint8Array(await file.arrayBuffer()), file.name), false);
}

/**
 * Writes an archive's subfolder. Images already there are kept unless `overwriteAssets`:
 * the same name may hold another image when two browsers archived the conversation apart.
 */
async function writeArchive(root: FolderHandle, folder: string, key: string, record = true, overwriteAssets = false): Promise<StoredArchive | undefined> {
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
  if (record) await putSyncRecord({ key, folder, updatedAt: archive.updatedAt });
  return archive;
}

async function writeFile(dir: FolderHandle, name: string, data: ArrayBuffer | string): Promise<void> {
  const writable = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await writable.write(data);
  await writable.close();
}

async function readJson(dir: FolderHandle): Promise<StoredArchive> {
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
  return importFrom(MemoryFolder.fromFiles(files), false);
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
  return report;
}

function checkArchive(archive: StoredArchive): void {
  if (archive.key === undefined && Array.isArray(archive.messages)) {
    throw new Error("export simple, sans suivi : ouvrez la conversation et cliquez « Enregistrer dans les archives »");
  }
  if (!/^(chatgpt|claude|gemini):[\w-]+$/.test(archive.key) || !Array.isArray(archive.messages) || !Array.isArray(archive.attachments)) {
    throw new Error("conversation.json illisible");
  }
}

/** Puts a folder's archive and its files into the library, in place of the local version. */
async function restoreArchive(dir: FolderHandle, archive: StoredArchive): Promise<void> {
  // The file may have been edited by hand: render nothing it could have slipped in.
  for (const item of [...archive.messages, ...(archive.artifacts ?? [])]) {
    if (item.html) item.html = sanitizeHtml(item.html);
  }
  const assets = await dir.getDirectoryHandle("assets").catch(() => undefined);
  for (const item of archive.attachments) {
    if (item.status !== "downloaded" || !item.localPath?.startsWith("assets/")) continue;
    const file = await assets?.getFileHandle(item.localPath.slice(7)).then(handle => handle.getFile()).catch(() => undefined);
    if (!file) {
      item.status = "failed";
      item.warnings = ["ASSET_UNAVAILABLE"];
      continue;
    }
    await putFile({ key: archive.key, id: item.id, mime: item.mimeType ?? (file.type || "application/octet-stream"), bytes: await file.arrayBuffer() });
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
async function recordsFor(target: string): Promise<void> {
  const previous = await getSetting<string>("syncTarget");
  if (previous === target) return;
  if (previous !== undefined || target !== "folder") await deleteSyncRecords();
  await setSetting("syncTarget", target);
}

let syncing: Promise<unknown> = Promise.resolve();

/**
 * Keeps the library and the central base in step, both ways, when the base is installed;
 * otherwise copies the library to the backup folder. `interactive` (a click) may ask
 * Chrome for access to that folder again.
 */
export function syncBackup(interactive: boolean): Promise<SyncReport> {
  // One at a time: two passes comparing the same records would copy and delete twice.
  const run = syncing.catch(() => undefined).then(async () => {
    const host = await connectCentral();
    return host ? syncCentral(host) : syncFolder(interactive);
  });
  syncing = run;
  return run;
}

/**
 * Each conversation is compared in three versions: this browser's, the base's, and the one
 * they last had in common (the sync record). What changed on one side only is copied to the
 * other; a deletion travels the same way. Changed on both sides (the base was unreachable
 * meanwhile), the newer wins and the other is kept in the subfolder's conflicts/.
 */
async function syncCentral(host: HostConnection): Promise<SyncReport> {
  const report: SyncReport = { folder: host.root, done: false, written: 0, removed: 0, pulled: 0, deletedHere: 0, failures: [] };
  await recordsFor("central:" + host.root);
  const root = new CentralFolder(host, host.root);
  const [index, summaries, records] = await Promise.all([readIndex(host), listArchives(), listSyncRecords()]);
  const local = new Map(summaries.map(summary => [summary.key, summary]));
  const synced = new Map(records.map(record => [record.key, record]));
  const used = new Set([...Object.values(index).map(entry => entry.folder), ...records.map(record => record.folder)]);

  const push = async (summary: ArchiveSummary, folder: string | undefined, overwrite: boolean) => {
    folder ??= await freeFolderName(root, summary, used);
    used.add(folder);
    const archive = await writeArchive(root, folder, summary.key, false, overwrite);
    if (!archive) return;
    const entry: CentralEntry = { folder, updatedAt: archive.updatedAt, title: archive.conversation.title, provider: archive.provider };
    await host.request("indexSet", { key: summary.key, entry });
    await putSyncRecord({ key: summary.key, folder, updatedAt: archive.updatedAt });
    report.written++;
  };
  const pull = async (key: string, entry: CentralEntry) => {
    const dir = await root.getDirectoryHandle(entry.folder);
    const archive = await readJson(dir);
    checkArchive(archive);
    if (archive.key !== key) throw new Error("le dossier « " + entry.folder + " » contient une autre conversation");
    await restoreArchive(dir, archive);
    await putSyncRecord({ key, folder: entry.folder, updatedAt: archive.updatedAt });
    report.pulled!++;
  };
  const keepConflict = async (folder: string, archive: StoredArchive) => {
    const conflicts = await (await root.getDirectoryHandle(folder, { create: true })).getDirectoryHandle("conflicts", { create: true });
    await writeFile(conflicts, archive.updatedAt.replace(/[:.]/g, "-") + ".json", exportJson(archive));
  };

  for (const key of new Set([...Object.keys(index), ...local.keys(), ...synced.keys()])) {
    const here = local.get(key);
    const there = index[key];
    const record = synced.get(key);
    try {
      if (record?.deleted) {
        // Deleted here. Changed in another browser since: that version stays and comes back.
        if (there && there.updatedAt !== record.updatedAt) await pull(key, there);
        else {
          if (there) {
            await root.removeEntry(there.folder, { recursive: true });
            await host.request("indexRemove", { key });
            report.removed++;
          }
          await deleteSyncRecords([key]);
        }
      } else if (here && there) {
        const changedHere = here.updatedAt !== record?.updatedAt;
        const changedThere = there.updatedAt !== record?.updatedAt;
        if (here.updatedAt === there.updatedAt) {
          if (changedHere || record?.folder !== there.folder) await putSyncRecord({ key, folder: there.folder, updatedAt: here.updatedAt });
        } else if (changedHere && changedThere) {
          if (here.updatedAt > there.updatedAt) {
            await keepConflict(there.folder, await readJson(await root.getDirectoryHandle(there.folder)));
            await push(here, there.folder, true);
          } else {
            const mine = await readArchive(key);
            if (mine) await keepConflict(there.folder, mine);
            await pull(key, there);
          }
        } else if (changedHere) await push(here, there.folder, false);
        else await pull(key, there);
      } else if (here) {
        // Synced before and gone from the base: deleted in another browser, unless changed here since.
        if (record && here.updatedAt === record.updatedAt) {
          await deleteArchive(key);
          await deleteSyncRecords([key]);
          report.deletedHere!++;
        } else await push(here, record?.folder, Boolean(record));
      } else if (there) await pull(key, there);
      else if (record) await deleteSyncRecords([key]);
    } catch (error) {
      const title = here?.title ?? there?.title ?? key;
      report.failures.push(title + " — " + (error instanceof Error ? error.message : String(error)));
    }
  }
  report.done = report.failures.length === 0;
  return report;
}
