import type { ArchiveSummary, StoredArchive } from "../shared/schema";

/**
 * The library lives in the extension's own IndexedDB: the service worker writes to it, the
 * popup and the archives page read it. Content scripts cannot open it (theirs would belong
 * to the site), so they go through the service worker.
 *
 *   summaries  key → ArchiveSummary   what the archives page lists, without loading archives
 *   archives   key → StoredArchive    the conversation itself
 *   files      [key, attachment id] → StoredFile
 *   settings   name → value                the backup folder's handle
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
}

let database: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 2);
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

async function transact<T>(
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

export function readArchive(key: string): Promise<StoredArchive | undefined> {
  return transact(["archives"], "readonly", tx => read(tx.objectStore("archives").get(key)));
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

/** Saves the archive with its summary and deletes the files of `dropped` attachments. */
export function saveArchive(archive: StoredArchive, dropped: string[] = []): Promise<ArchiveSummary> {
  const summary = summarize(archive);
  return transact(["summaries", "archives", "files"], "readwrite", tx => {
    tx.objectStore("archives").put(archive);
    tx.objectStore("summaries").put(summary);
    for (const id of dropped) tx.objectStore("files").delete([archive.key, id]);
    return () => summary;
  });
}

/**
 * Gives the archive the user's title; an empty one goes back to the site's own. Its updatedAt
 * moves on so the rename reaches the backup and other browsers. Undefined if the archive is gone.
 */
export function renameArchive(key: string, title: string, now = new Date().toISOString()): Promise<ArchiveSummary | undefined> {
  return transact(["summaries", "archives"], "readwrite", tx => {
    let summary: ArchiveSummary | undefined;
    const request = tx.objectStore("archives").get(key);
    request.onsuccess = () => {
      const archive = request.result as StoredArchive | undefined;
      if (!archive) return;
      const current = archive.conversation;
      const original = current.providerTitle ?? current.title;
      const conversation = { ...current, title: title.replace(/\s+/g, " ").trim() || original };
      if (conversation.title === original) delete conversation.providerTitle;
      else conversation.providerTitle = original;
      if (conversation.title === current.title && conversation.providerTitle === current.providerTitle) {
        summary = summarize(archive);
        return;
      }
      const updatedAt = new Date(Math.max(Date.parse(now), Date.parse(archive.updatedAt) + 1)).toISOString();
      const renamed: StoredArchive = { ...archive, conversation, updatedAt };
      summary = summarize(renamed);
      tx.objectStore("archives").put(renamed);
      tx.objectStore("summaries").put(summary);
    };
    return () => summary;
  });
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
    sizeBytes: json + saved.reduce((total, item) => total + (item.sizeBytes ?? 0), 0)
  };
}
