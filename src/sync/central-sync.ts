import { exportJson } from "../views/export/json-exporter";
import { sha256Hex } from "../shared/utils";
import { assetPath } from "../views/export/offline-assets";
import { sanitizeHtml } from "../render/html-sanitizer";
import { parseBrins } from "../data/brins";
import { parseMemory } from "../data/memory";
import type { ArchivedAttachment, ArchiveSummary, MessageRevision, StoredArchive } from "../data/schema";
import { connectBase, type SharedBase } from "./base";
import type { CentralEntry } from "./central";
import {
  checkArchive,
  freeFolderName,
  readJson,
  recordsFor,
  restoreArchive,
  writeArchive,
  writeFile,
  type FolderHandle,
  type SyncReport
} from "./folder";
import { syncFolderList } from "../data/folders";
import { syncConsultations } from "./consultations";
import { syncAnalyses } from "./analyses";
import { keptOutOfBackups } from "../data/consultations";
import { syncFolioList } from "../data/folios";
import { syncFilList } from "../data/fils";
import { syncEngineList } from "../data/engines";
import { mergeArchive } from "../data/merge";
import { noteSync } from "./sync-settings";
import { syncAgentSessions } from "./agent-sessions";
import { reportProgress, startSync, syncCancelled } from "./sync-progress";
import {
  deleteArchive,
  deleteSyncRecords,
  listArchives,
  listSyncRecords,
  putFile,
  putSyncRecord,
  readArchive,
  readFiles,
  saveArchive
} from "../data/store";

let syncing: Promise<unknown> = Promise.resolve();

/**
 * Syncs with the central base from here, one pass at a time: two passes comparing the same
 * records would copy and delete twice. The service worker runs it in its offscreen document;
 * `keys` limits the pass to those conversations. Undefined when the base does not answer.
 */
export function runCentralSync(keys?: string[]): Promise<SyncReport | undefined> {
  const run = syncing.catch(() => undefined).then(async () => {
    let base: SharedBase | undefined;
    try {
      base = await connectBase();
    } catch (error) {
      // Google Drive signed out: said in the report, for the pages to offer signing in again.
      const report: SyncReport = { folder: "Google Drive", done: false, written: 0, removed: 0, pulled: 0, deletedHere: 0, failures: [error instanceof Error ? error.message : String(error)] };
      await noteSync(report);
      return report;
    }
    if (!base) return undefined;
    // Claude Code's new sessions first, on full passes: they go to the base in the same pass.
    if (!keys) await syncAgentSessions().catch(() => undefined);
    const report = await syncCentral(base, keys);
    await noteSync(report);
    return report;
  });
  syncing = run;
  return run;
}

/**
 * Each conversation is compared in three versions: this browser's, the base's, and the one
 * they last had in common (the sync record). What changed on one side only is copied to the
 * other; a deletion travels the same way. Changed on both sides (the base was unreachable
 * meanwhile, or both browsers had it before the base was installed), the two are merged.
 */
export async function syncCentral(base: SharedBase, keys?: string[]): Promise<SyncReport> {
  const report: SyncReport = { folder: base.label, done: false, written: 0, removed: 0, pulled: 0, deletedHere: 0, failures: [] };
  await recordsFor(base.id);
  const root = base.root;
  // The folders of the archives page, on full passes: a pass for one conversation carries its own folder id.
  if (!keys) {
    await syncFolderList(root, base.id).catch(error => {
      report.failures.push("Dossiers — " + (error instanceof Error ? error.message : String(error)));
    });
    await syncFolioList(root, base.id).catch(error => {
      report.failures.push("Folios — " + (error instanceof Error ? error.message : String(error)));
    });
    await syncConsultations(root, base.id).catch(error => {
      report.failures.push("Consultations — " + (error instanceof Error ? error.message : String(error)));
    });
    await syncAnalyses(root, base.id).catch(error => {
      report.failures.push("Analyste — " + (error instanceof Error ? error.message : String(error)));
    });
    await syncFilList(root, base.id).catch(error => {
      report.failures.push("Fils — " + (error instanceof Error ? error.message : String(error)));
    });
    await syncEngineList(root, base.id).catch(error => {
      report.failures.push("Moteurs — " + (error instanceof Error ? error.message : String(error)));
    });
    if (base.copies) await absorbCopies(base.copies, root, report).catch(error => {
      report.failures.push("Copies — " + (error instanceof Error ? error.message : String(error)));
    });
  }
  const [index, summaries, records, graves, present, left] = await Promise.all([
    base.index(), listArchives(), listSyncRecords(), readGraves(root), base.present?.(), keptOutOfBackups()
  ]);
  const local = new Map(summaries.map(summary => [summary.key, summary]));
  const synced = new Map(records.map(record => [record.key, record]));
  const used = new Set([...Object.values(index).map(entry => entry.folder), ...records.map(record => record.folder)]);

  /** Whether the base's folder still holds the conversation: its folder or file may have been deleted by hand. */
  const intact = async (folder: string) => present
    ? present.has(folder)
    : Boolean(await root.getDirectoryHandle(folder).then(dir => dir.getFileHandle("conversation.json")).catch(() => undefined));
  const push = async (summary: ArchiveSummary, folder: string | undefined, overwrite: boolean, restoring = false) => {
    folder ??= await freeFolderName(root, summary, used);
    used.add(folder);
    const archive = await writeArchive(root, folder, summary.key, false, overwrite);
    if (!archive) return;
    const entry: CentralEntry = { folder, updatedAt: archive.updatedAt, title: archive.conversation.title, provider: archive.provider };
    await base.indexSet(summary.key, entry);
    await putSyncRecord({ key: summary.key, folder, updatedAt: archive.updatedAt });
    // Back in the base: a deletion noted there before no longer holds.
    if (graves.names.has(graveName(summary.key))) await unbury(root, summary.key, graves);
    if (restoring) report.restored = (report.restored ?? 0) + 1;
    else report.written++;
  };
  const readThere = async (key: string, entry: CentralEntry) => {
    const dir = await root.getDirectoryHandle(entry.folder);
    const archive = await readJson(dir);
    checkArchive(archive);
    if (archive.key !== key) throw new Error("le dossier « " + entry.folder + " » contient une autre conversation");
    return { dir, archive };
  };
  const pull = async (key: string, entry: CentralEntry) => {
    const { dir, archive } = await readThere(key, entry);
    await restoreArchive(dir, archive);
    await putSyncRecord({ key, folder: entry.folder, updatedAt: archive.updatedAt });
    report.pulled!++;
  };
  /** Both sides changed: merged here, then the merge goes to the base. */
  const reconcile = async (summary: ArchiveSummary, entry: CentralEntry) => {
    const [mine, { dir, archive: theirs }] = await Promise.all([readArchive(summary.key), readThere(summary.key, entry)]);
    if (!mine) return;
    if (await mergeVersions(summary.key, mine, theirs, dir)) {
      await push(summary, entry.folder, true);
      report.pulled!++;
      return;
    }
    // Nothing in common to align them on: the newer wins, the other is kept in conflicts/.
    const [older, newer] = mine.updatedAt < theirs.updatedAt ? [mine, theirs] : [theirs, mine];
    const conflicts = await dir.getDirectoryHandle("conflicts", { create: true });
    await writeFile(conflicts, older.updatedAt.replace(/[:.]/g, "-") + ".json", exportJson(older));
    if (newer === mine) await push(summary, entry.folder, true);
    else await pull(summary.key, entry);
  };

  const wanted = keys ? new Set(keys) : undefined;
  // The Analyste's conversations, when left out, are neither sent nor received nor deleted on either side.
  const all = [...new Set([...Object.keys(index), ...local.keys(), ...synced.keys()])].filter(key => (!wanted || wanted.has(key)) && !left.has(key));
  // A pass of more than one conversation shows its progress, and can be cancelled between two.
  const shown = all.length > 1;
  startSync();
  try {
    for (const [n, key] of all.entries()) {
      if (syncCancelled()) {
        report.cancelled = true;
        break;
      }
      if (shown) reportProgress({ done: n, total: all.length, label: base.label });
      await syncOne(key);
    }
  } finally {
    if (shown) reportProgress({ done: all.length, total: all.length, label: base.label, finished: true });
  }
  report.done = report.failures.length === 0 && !report.cancelled;
  return report;

  async function syncOne(key: string): Promise<void> {
    const here = local.get(key);
    const there = index[key];
    const record = synced.get(key);
    try {
      if (record?.deleted) {
        // Deleted here. Changed in another browser since: that version stays and comes back.
        if (there && there.updatedAt !== record.updatedAt && there.updatedAt !== record.deletedVersion) await pull(key, there);
        else {
          // Noted in the base first: the other browsers then delete it too, rather than send it back.
          await bury(root, key, graves);
          if (there) {
            await root.removeEntry(there.folder, { recursive: true });
            await base.indexRemove(key);
            report.removed++;
          }
          await deleteSyncRecords([key]);
        }
      } else if (here && there) {
        const changedHere = here.updatedAt !== record?.updatedAt;
        const changedThere = there.updatedAt !== record?.updatedAt;
        if (here.updatedAt === there.updatedAt) {
          // Same version, but its file deleted by hand in the base: written again from here.
          if (!(await intact(there.folder))) await push(here, there.folder, true, true);
          else if (changedHere || record?.folder !== there.folder) await putSyncRecord({ key, folder: there.folder, updatedAt: here.updatedAt });
        } else if (changedHere && changedThere) await reconcile(here, there);
        else if (changedHere) await push(here, there.folder, false);
        else await pull(key, there);
      } else if (here) {
        // Synced before and gone from the base. Deleted in another browser, which noted it there:
        // deleted here too, unless changed here since. Otherwise its folder was deleted by hand
        // in the base, or lost: this browser's copy goes back.
        if (record && here.updatedAt === record.updatedAt && graves.names.has(graveName(key))) {
          await deleteArchive(key);
          await deleteSyncRecords([key]);
          report.deletedHere!++;
        } else await push(here, record?.folder, Boolean(record), Boolean(record) && here.updatedAt === record!.updatedAt);
      } else if (there) await pull(key, there);
      else if (record) await deleteSyncRecords([key]);
    } catch (error) {
      const title = here?.title ?? there?.title ?? key;
      report.failures.push(title + " — " + (error instanceof Error ? error.message : String(error)));
    }
  }
}

/**
 * In a folder kept in step by Google Drive, OneDrive or Dropbox, two computers writing the
 * same conversation at once leave a copy beside it (« conversation (1).json »). Each copy is
 * merged into this browser's version, which the pass then writes back; the copy goes.
 */
async function absorbCopies(list: () => Promise<string[]>, root: FolderHandle, report: SyncReport): Promise<void> {
  for (const path of await list()) {
    const [folder = "", name = ""] = path.split("/");
    try {
      const dir = await root.getDirectoryHandle(folder);
      const copy = JSON.parse(await (await (await dir.getFileHandle(name)).getFile()).text()) as StoredArchive;
      checkArchive(copy);
      let mine = await readArchive(copy.key);
      if (!mine) {
        // Not here yet: the folder's own version first, the copy merged into it.
        const main = await readJson(dir).catch(() => undefined);
        if (main?.key === copy.key) {
          checkArchive(main);
          await restoreArchive(dir, main);
          mine = await readArchive(copy.key);
        }
      }
      if (!mine) await restoreArchive(dir, copy);
      else if (!(await mergeVersions(copy.key, mine, copy, dir))) {
        // Nothing in common: kept aside, as the pass keeps two versions it cannot align.
        const conflicts = await dir.getDirectoryHandle("conflicts", { create: true });
        await writeFile(conflicts, copy.updatedAt.replace(/[:.]/g, "-") + ".json", exportJson(copy));
      }
      await dir.removeEntry(name);
      report.pulled!++;
    } catch (error) {
      report.failures.push(path + " — " + (error instanceof Error ? error.message : String(error)));
    }
  }
}

/**
 * Merges this browser's version of a conversation with the base's, as an update merges a
 * capture: the newer is laid over the older, messages only one of them has are kept, edits
 * keep the replaced text. Each image comes from the side its message was taken from.
 * Saves the result here and returns true; false when the two share no message.
 */
async function mergeVersions(key: string, mine: StoredArchive, theirs: StoredArchive, dir: FolderHandle): Promise<boolean> {
  // The base's file may have been edited by hand: render nothing it could have slipped in.
  for (const item of [...theirs.messages, ...(theirs.artifacts ?? [])]) if (item.html) item.html = sanitizeHtml(item.html);
  const brins = parseBrins(theirs.brins);
  if (brins) theirs.brins = brins;
  else delete theirs.brins;
  const memory = parseMemory(theirs.memory);
  if (memory) theirs.memory = memory;
  else delete theirs.memory;
  const [older, newer] = mine.updatedAt <= theirs.updatedAt ? [mine, theirs] : [theirs, mine];
  // Later than both versions, so that neither side reads the merge as older than what it has.
  const now = new Date(Math.max(Date.now(), Date.parse(newer.updatedAt) + 1, Date.parse(older.updatedAt) + 1)).toISOString();
  const merged = mergeArchive(structuredClone(older), structuredClone(newer), key, now, false, false);
  if (!merged) return false;
  const archive = merged.archive;
  // Folder and tags were chosen by the user: the later version says what they are now.
  if (newer.folderId) archive.folderId = newer.folderId;
  else delete archive.folderId;
  if (newer.tags?.length) archive.tags = newer.tags;
  else delete archive.tags;
  archive.createdAt = older.createdAt < newer.createdAt ? older.createdAt : newer.createdAt;
  const seen = new Set(archive.revisions.map(revisionKey));
  const foreign = new Set(archive.foreignMessageIds);
  archive.revisions = [...archive.revisions, ...(newer.revisions ?? []).filter(item => !foreign.has(item.messageId) && !seen.has(revisionKey(item)))]
    .sort((a, b) => a.replacedAt.localeCompare(b.replacedAt));

  // Every file is read before any is written: ids may now name another side's image.
  const localFiles = await readFiles(key);
  const assets = await dir.getDirectoryHandle("assets").catch(() => undefined);
  const bytesOf = async (side: StoredArchive, item: ArchivedAttachment | undefined) => {
    if (!item || item.status !== "downloaded") return undefined;
    if (side === mine) return localFiles.get(item.id)?.bytes;
    if (!item.localPath?.startsWith("assets/")) return undefined;
    const file = await assets?.getFileHandle(item.localPath.slice(7)).then(handle => handle.getFile()).catch(() => undefined);
    return file?.arrayBuffer();
  };
  const olderById = new Map(older.attachments.map(item => [item.id, item]));
  const newerById = new Map(newer.attachments.map(item => [item.id, item]));
  const files: { key: string; id: string; mime: string; bytes: ArrayBuffer }[] = [];
  for (const item of archive.attachments) {
    if (item.status !== "downloaded") continue;
    const origin = merged.adopted.get(item.id);
    const source = origin ? newerById.get(origin) : olderById.get(item.id);
    const bytes = await bytesOf(origin ? newer : older, source);
    if (!bytes) {
      item.status = "failed";
      item.warnings = ["ASSET_UNAVAILABLE"];
      delete item.localPath;
      continue;
    }
    const mime = item.mimeType ?? "application/octet-stream";
    item.localPath = assetPath(item, mime);
    if (!item.sha256) { const digest = await sha256Hex(bytes); if (digest) item.sha256 = digest; }
    files.push({ key, id: item.id, mime, bytes });
  }
  for (const file of files) await putFile(file);
  const kept = new Set(files.map(file => file.id));
  await saveArchive(archive, [...localFiles.keys()].filter(id => !kept.has(id)));
  return true;
}

function revisionKey(revision: MessageRevision): string {
  return revision.messageId + "\n" + revision.replacedAt + "\n" + revision.text;
}

/**
 * The conversations deleted from the base by a browser, one small file each in this folder:
 * a folder missing from the base without one was deleted by hand, and is sent back. Lost, a
 * note only lets a deleted conversation come back: never the other way round.
 */
export const GRAVES = "suppressions";

interface Graves {
  names: Set<string>;
}

async function readGraves(root: FolderHandle): Promise<Graves> {
  const names = new Set<string>();
  const dir = await root.getDirectoryHandle(GRAVES).catch(() => undefined);
  if (dir) for await (const entry of dir.values()) if (entry.kind === "file") names.add(entry.name);
  return { names };
}

/**
 * A file name for a conversation's key: keys hold characters some systems refuse in names
 * (« : »), and Windows ignores case, so the key's bytes in hexadecimal.
 */
function graveName(key: string): string {
  return [...new TextEncoder().encode(key)].map(byte => byte.toString(16).padStart(2, "0")).join("") + ".json";
}

async function bury(root: FolderHandle, key: string, graves: Graves): Promise<void> {
  const name = graveName(key);
  if (graves.names.has(name)) return;
  const dir = await root.getDirectoryHandle(GRAVES, { create: true });
  await writeFile(dir, name, JSON.stringify({ key, deletedAt: new Date().toISOString() }));
  graves.names.add(name);
}

async function unbury(root: FolderHandle, key: string, graves: Graves): Promise<void> {
  const name = graveName(key);
  const dir = await root.getDirectoryHandle(GRAVES).catch(() => undefined);
  await dir?.removeEntry(name).catch(() => undefined);
  graves.names.delete(name);
}
