import { exportJson } from "../export/json-exporter";
import { assetPath } from "../export/offline-assets";
import { sanitizeHtml } from "../normalization/html-sanitizer";
import type { ArchivedAttachment, ArchiveSummary, MessageRevision, StoredArchive } from "../shared/schema";
import { CentralFolder, connectCentral, readIndex, type CentralEntry, type HostConnection } from "./central";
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
import { syncFolderList } from "./folders";
import { mergeArchive } from "./merge";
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
} from "./store";

let syncing: Promise<unknown> = Promise.resolve();

/**
 * Syncs with the central base from here, one pass at a time: two passes comparing the same
 * records would copy and delete twice. The service worker runs it in its offscreen document;
 * `keys` limits the pass to those conversations. Undefined when the base does not answer.
 */
export function runCentralSync(keys?: string[]): Promise<SyncReport | undefined> {
  const run = syncing.catch(() => undefined).then(async () => {
    const host = await connectCentral();
    return host ? syncCentral(host, keys) : undefined;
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
export async function syncCentral(host: HostConnection, keys?: string[]): Promise<SyncReport> {
  const report: SyncReport = { folder: host.root, done: false, written: 0, removed: 0, pulled: 0, deletedHere: 0, failures: [] };
  await recordsFor("central:" + host.root);
  const root = new CentralFolder(host, host.root);
  // The folders of the archives page, on full passes: a pass for one conversation carries its own folder id.
  if (!keys) {
    await syncFolderList(root, "central:" + host.root).catch(error => {
      report.failures.push("Dossiers — " + (error instanceof Error ? error.message : String(error)));
    });
  }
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
  for (const key of new Set([...Object.keys(index), ...local.keys(), ...synced.keys()])) {
    if (wanted && !wanted.has(key)) continue;
    const here = local.get(key);
    const there = index[key];
    const record = synced.get(key);
    try {
      if (record?.deleted) {
        // Deleted here. Changed in another browser since: that version stays and comes back.
        if (there && there.updatedAt !== record.updatedAt && there.updatedAt !== record.deletedVersion) await pull(key, there);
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
        } else if (changedHere && changedThere) await reconcile(here, there);
        else if (changedHere) await push(here, there.folder, false);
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

/**
 * Merges this browser's version of a conversation with the base's, as an update merges a
 * capture: the newer is laid over the older, messages only one of them has are kept, edits
 * keep the replaced text. Each image comes from the side its message was taken from.
 * Saves the result here and returns true; false when the two share no message.
 */
async function mergeVersions(key: string, mine: StoredArchive, theirs: StoredArchive, dir: FolderHandle): Promise<boolean> {
  // The base's file may have been edited by hand: render nothing it could have slipped in.
  for (const item of [...theirs.messages, ...(theirs.artifacts ?? [])]) if (item.html) item.html = sanitizeHtml(item.html);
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
  archive.revisions = [...archive.revisions, ...(newer.revisions ?? []).filter(item => !seen.has(revisionKey(item)))]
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
