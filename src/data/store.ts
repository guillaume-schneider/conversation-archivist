import { liveBrins, mergeBrins, normalizeLabels } from "./brins";
import { mergeMemory } from "./memory";
import type { ArchiveSummary, StoredArchive } from "./schema";
import { migrateArchive, writtenByNewer } from "./migrate";
import { RENDER_VERSION } from "../render/version";
import { CHATGPT_REFERENCE, verifyArchive, type RepairIndex } from "./chatgpt-repair";

/**
 * The library lives in the extension's own IndexedDB: the service worker writes to it, the
 * popup and the archives page read it. Content scripts cannot open it (theirs would belong
 * to the site), so they go through the service worker.
 *
 *   summaries  key → ArchiveSummary   what the archives page lists, without loading archives
 *   archives   key → StoredArchive    the conversation itself
 *   files      [key, attachment id] → StoredFile
 *   settings   name → value                the backup folder's handle, the archive folders
 *   synced     key → SyncRecord            what the backup folder holds of each archive
 */
const NAME = "archivist-library";

export interface StoredFile {
  key: string;
  id: string;
  mime: string;
  bytes: ArrayBuffer;
}

/** The copy of an archive in the backup folder: its subfolder, and the version written there. */
export interface SyncRecord {
  key: string;
  folder: string;
  updatedAt: string;
  /** The archive was deleted from the library: its subfolder is to be removed too. */
  deleted?: boolean;
  /** The version deleted here, which a sync may not have recorded yet when it happened. */
  deletedVersion?: string;
  /** The RENDER_VERSION its folder's pages were written with: another one has them written again. */
  render?: number;
}

let database: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 4);
    request.onupgradeneeded = event => {
      const db = request.result;
      if (event.oldVersion < 1) {
        db.createObjectStore("summaries", { keyPath: "key" });
        db.createObjectStore("archives", { keyPath: "key" });
        db.createObjectStore("files", { keyPath: ["key", "id"] }).createIndex("byArchive", "key");
      }
      if (event.oldVersion < 2) {
        db.createObjectStore("settings");
        db.createObjectStore("synced", { keyPath: "key" });
      }
      if (event.oldVersion < 3) {
        db.createObjectStore("consultations", { keyPath: "id" });
        db.createObjectStore("consultationTurns", { keyPath: ["owner", "position"] });
      }
      if (event.oldVersion < 4) db.createObjectStore("analyses", { keyPath: "key" });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        database = undefined;
      };
      resolve(db);
    };
    request.onerror = () => {
      database = undefined;
      reject(request.error);
    };
  });
  return database;
}

export async function transact<T>(
  stores: string[],
  mode: IDBTransactionMode,
  body: (tx: IDBTransaction) => (() => T) | void
): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const result = body(tx);
    tx.oncomplete = () => resolve(result ? result() : (undefined as T));
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("Transaction annulée"));
  });
}

function read<T>(request: IDBRequest): () => T {
  return () => request.result as T;
}

export async function listArchives(): Promise<ArchiveSummary[]> {
  const list = await transact<ArchiveSummary[]>(["summaries"], "readonly", tx => read(tx.objectStore("summaries").getAll()));
  return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getSummary(key: string): Promise<ArchiveSummary | undefined> {
  return transact(["summaries"], "readonly", tx => read(tx.objectStore("summaries").get(key)));
}

/** An archive as kept here, brought up to date if an older Brinfolio stored it (data/migrate.ts). */
export async function readArchive(key: string): Promise<StoredArchive | undefined> {
  const archive = await transact(["archives"], "readonly", tx => read<StoredArchive | undefined>(tx.objectStore("archives").get(key)));
  return archive && !writtenByNewer(archive) ? migrateArchive(archive) : archive;
}

export function putFile(file: StoredFile): Promise<void> {
  return transact(["files"], "readwrite", tx => {
    tx.objectStore("files").put(file);
  });
}

export async function readFiles(key: string): Promise<Map<string, StoredFile>> {
  const files = await transact<StoredFile[]>(["files"], "readonly",
    tx => read(tx.objectStore("files").index("byArchive").getAll(key)));
  return new Map(files.map(file => [file.id, file]));
}

/**
 * Saves the archive with its summary and deletes the files of `dropped` attachments.
 *
 * The archive was built from a version read earlier (a capture, a reply of the relay, a sync,
 * an import): brins kept since, in this page or another, are in the stored version only. They
 * are merged in here, in the same transaction, so that no rewrite of the archive loses one.
 */
export function saveArchive(archive: StoredArchive, dropped: string[] = []): Promise<ArchiveSummary> {
  const check = archive.provider === "chatgpt" && !writtenByNewer(archive);
  const stores = ["summaries", "archives", "files"];
  if (check) stores.push("settings");
  return transact(stores, "readwrite", tx => {
    let summary: ArchiveSummary;
    const archives = tx.objectStore("archives");
    const reference = check ? tx.objectStore("settings").get(CHATGPT_REFERENCE) : undefined;
    const request = archives.get(archive.key);
    request.onsuccess = () => {
      const index: RepairIndex | undefined = reference?.result;
      if (index) {
        // Keep the input version intact: sync records track the remote version we read.
        const checked = { ...archive };
        if (verifyArchive(index, checked) === "repaired") {
          const kept = new Set(checked.attachments.map(item => item.id));
          for (const item of archive.attachments) {
            if (!kept.has(item.id)) tx.objectStore("files").delete([archive.key, item.id]);
          }
          checked.updatedAt = new Date(Math.max(Date.now(), Date.parse(archive.updatedAt) + 1)).toISOString();
          archive = checked;
        }
      }
      const brins = mergeBrins((request.result as StoredArchive | undefined)?.brins, archive.brins);
      if (brins) archive.brins = brins;
      const memory = mergeMemory((request.result as StoredArchive | undefined)?.memory, archive.memory);
      if (memory) archive.memory = memory;
      summary = summarize(archive);
      archives.put(archive);
      tx.objectStore("summaries").put(summary);
    };
    for (const id of dropped) tx.objectStore("files").delete([archive.key, id]);
    return () => summary;
  });
}

/**
 * Changes what the user decides about an archive (title, folder) in one transaction. `change`
 * edits a copy and returns false when there is nothing to change. The updatedAt moves on so the
 * change reaches the backup and other browsers. Undefined if the archive is gone.
 */
export function updateArchive(key: string, change: (archive: StoredArchive) => boolean, now = new Date().toISOString()): Promise<ArchiveSummary | undefined> {
  return transact(["summaries", "archives", "files"], "readwrite", tx => {
    let summary: ArchiveSummary | undefined;
    const request = tx.objectStore("archives").get(key);
    request.onsuccess = () => {
      const archive = request.result as StoredArchive | undefined;
      if (!archive) return;
      const copy = structuredClone(archive);
      if (!change(copy)) {
        summary = summarize(archive);
        return;
      }
      copy.updatedAt = new Date(Math.max(Date.parse(now), Date.parse(archive.updatedAt) + 1)).toISOString();
      if (copy.attachments.length < archive.attachments.length) {
        const kept = new Set(copy.attachments.map(item => item.id));
        for (const item of archive.attachments) if (!kept.has(item.id)) tx.objectStore("files").delete([key, item.id]);
      }
      summary = summarize(copy);
      tx.objectStore("archives").put(copy);
      tx.objectStore("summaries").put(summary);
    };
    return () => summary;
  });
}

/**
 * Brings a cache kept in the archive up to date (render/derived.ts): `change` edits a copy and
 * returns whether it changed. The updatedAt stays: nothing of the archive itself changed, and
 * nothing is to be copied elsewhere for it. Its summary notes the rendering checked.
 */
export function refreshCache(key: string, change: (archive: StoredArchive) => boolean): Promise<void> {
  return transact(["summaries", "archives"], "readwrite", tx => {
    const request = tx.objectStore("archives").get(key);
    request.onsuccess = () => {
      const stored = request.result as StoredArchive | undefined;
      if (!stored) return;
      const copy = structuredClone(stored);
      if (change(copy)) tx.objectStore("archives").put(copy);
      tx.objectStore("summaries").put(summarize(copy));
    };
  });
}

/** Gives the archive the user's title; an empty one goes back to the site's own. */
export function renameArchive(key: string, title: string, now = new Date().toISOString()): Promise<ArchiveSummary | undefined> {
  return updateArchive(key, archive => {
    const current = archive.conversation;
    const original = current.providerTitle ?? current.title;
    const conversation = { ...current, title: title.replace(/\s+/g, " ").trim() || original };
    if (conversation.title === original) delete conversation.providerTitle;
    else conversation.providerTitle = original;
    if (conversation.title === current.title && conversation.providerTitle === current.providerTitle) return false;
    archive.conversation = conversation;
    return true;
  }, now);
}

export function deleteArchive(key: string): Promise<void> {
  return transact(["summaries", "archives", "files"], "readwrite", tx => {
    tx.objectStore("summaries").delete(key);
    tx.objectStore("archives").delete(key);
    const files = tx.objectStore("files");
    const request = files.index("byArchive").getAllKeys(key);
    request.onsuccess = () => {
      for (const fileKey of request.result) files.delete(fileKey);
    };
  });
}

export function getSetting<T>(name: string): Promise<T | undefined> {
  return transact(["settings"], "readonly", tx => read(tx.objectStore("settings").get(name)));
}

/** Reads and rewrites a setting in one transaction: two pages changing it never lose a change. */
export async function updateSetting<T>(name: string, change: (value: T | undefined) => T): Promise<T> {
  let failure: unknown;
  try {
    return await transact(["settings"], "readwrite", tx => {
      const store = tx.objectStore("settings");
      let next: T;
      const request = store.get(name);
      request.onsuccess = () => {
        try {
          next = change(request.result as T | undefined);
          store.put(next, name);
        } catch (error) {
          // `change` refused (a name already taken): nothing is written, and its reason is the error.
          failure = error;
          tx.abort();
        }
      };
      return () => next;
    });
  } catch (error) {
    throw failure ?? error;
  }
}

export function setSetting(name: string, value: unknown): Promise<void> {
  return transact(["settings"], "readwrite", tx => {
    if (value === undefined) tx.objectStore("settings").delete(name);
    else tx.objectStore("settings").put(value, name);
  });
}

export function listSyncRecords(): Promise<SyncRecord[]> {
  return transact(["synced"], "readonly", tx => read(tx.objectStore("synced").getAll()));
}

export function putSyncRecord(record: SyncRecord): Promise<void> {
  return transact(["synced"], "readwrite", tx => {
    tx.objectStore("synced").put(record);
  });
}

export function deleteSyncRecords(keys?: string[]): Promise<void> {
  return transact(["synced"], "readwrite", tx => {
    const store = tx.objectStore("synced");
    if (keys) keys.forEach(key => store.delete(key));
    else store.clear();
  });
}

/** Whether its messages' cached rendering is the current one, those not rendered again aside. */
function renderedNow(archive: StoredArchive): boolean {
  return archive.messages.every(message => message.markup !== "xhtml" || message.render === RENDER_VERSION);
}

export function summarize(archive: StoredArchive): ArchiveSummary {
  const saved = archive.attachments.filter(item => item.status === "downloaded");
  const images = saved.filter(item => item.id.startsWith("image-")).length;
  const json = new TextEncoder().encode(JSON.stringify(archive)).length;
  return {
    key: archive.key,
    provider: archive.provider,
    title: archive.conversation.title,
    url: archive.conversation.url,
    createdAt: archive.createdAt,
    updatedAt: archive.updatedAt,
    messageCount: archive.messages.length,
    imageCount: images,
    fileCount: saved.length - images,
    sizeBytes: json + saved.reduce((total, item) => total + (item.sizeBytes ?? 0), 0),
    ...(archive.folderId ? { folderId: archive.folderId } : {}),
    ...(archive.tags?.length ? { tags: archive.tags } : {}),
    ...brinFigures(archive),
    ...engineRefs(archive),
    ...(renderedNow(archive) ? { render: RENDER_VERSION } : {})
  };
}

function engineRefs(archive: StoredArchive): Pick<ArchiveSummary, "engines"> {
  const seen = new Map<string, NonNullable<StoredArchive["messages"][number]["engine"]>>();
  for (const message of archive.messages) {
    if (message.engine && !seen.has(message.engine.id)) {
      seen.set(message.engine.id, message.engine);
    }
  }
  return seen.size ? { engines: [...seen.values()] } : {};
}

function brinFigures(archive: StoredArchive): Pick<ArchiveSummary, "brinCount" | "brinLabels"> {
  const brins = liveBrins(archive);
  if (!brins.length) return {};
  const labels = normalizeLabels(brins.flatMap(brin => brin.labels ?? []), Infinity);
  return { brinCount: brins.length, ...(labels.length ? { brinLabels: labels } : {}) };
}
