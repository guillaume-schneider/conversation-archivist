import type { ArchiveSummary } from "../shared/schema";
import type { FolderHandle } from "./folder";
import { getSetting, setSetting, updateArchive, updateSetting } from "./store";

/**
 * Folders of the archives page: a name and a color each, one level, one folder per archive.
 * An archive says which folder it is in (StoredArchive.folderId); the folders themselves are
 * a list kept in the settings and shared through folders.json in the central base, the backup
 * folder and ZIP exports. A deleted folder stays in the list as a tombstone so that another
 * browser does not bring it back; archives still pointing at it count as not filed.
 */

/**
 * Ten colors of the same lightness and strength, apart in hue (see library.css). None is the
 * page's green, the red of « Supprimer » or the orange of « a du nouveau ». In the order new
 * folders take them: each one far from the one before.
 */
export const folderColors = ["bleu", "ambre", "sauge", "framboise", "violet", "turquoise", "sable", "rose", "indigo", "gris"] as const;
export type FolderColor = (typeof folderColors)[number];
export const colorLabels: Record<FolderColor, string> = {
  bleu: "Bleu", ambre: "Ambre", sauge: "Sauge", framboise: "Framboise", violet: "Violet",
  turquoise: "Turquoise", sable: "Sable", rose: "Rose", indigo: "Indigo", gris: "Gris"
};
/** The first palette's names, still in older folders.json files and ZIPs. */
const formerColors: Record<string, FolderColor> = { vert: "sauge", rouge: "framboise", orange: "ambre", jaune: "sable" };

export function folderColor(value: unknown): FolderColor {
  if (folderColors.includes(value as FolderColor)) return value as FolderColor;
  return formerColors[value as string] ?? "gris";
}

export interface ArchiveFolder {
  id: string;
  name: string;
  color: FolderColor;
  updatedAt: string;
  deleted?: true;
}

const KEY = "folders";
export const FOLDERS_FILE = "folders.json";
const MAX_NAME = 60;

/** Every folder record, deleted ones included. */
export async function folderRecords(): Promise<ArchiveFolder[]> {
  return ((await getSetting<ArchiveFolder[]>(KEY)) ?? []).map(folder => ({ ...folder, color: folderColor(folder.color) }));
}

/** The folders to show, by name. */
export async function listFolders(): Promise<ArchiveFolder[]> {
  return live(await folderRecords());
}

function live(records: ArchiveFolder[]): ArchiveFolder[] {
  return records.filter(folder => !folder.deleted)
    .sort((a, b) => a.name.localeCompare(b.name, "fr", { numeric: true, sensitivity: "base" }));
}

function cleanName(name: string): string {
  const clean = name.replace(/\s+/g, " ").trim();
  if (!clean) throw new Error("Donnez un nom au dossier.");
  if (clean.length > MAX_NAME) throw new Error("Le nom du dossier ne peut dépasser " + MAX_NAME + " caractères.");
  return clean;
}

function checkFree(records: ArchiveFolder[], name: string, id?: string): void {
  const taken = live(records).some(folder => folder.id !== id && folder.name.localeCompare(name, "fr", { sensitivity: "base" }) === 0);
  if (taken) throw new Error("Un dossier s’appelle déjà « " + name + " ».");
}

/** Later than `previous`, so that the change wins over it in every browser. */
function after(previous?: string): string {
  const now = Date.now();
  return new Date(previous ? Math.max(now, Date.parse(previous) + 1) : now).toISOString();
}

export async function createFolder(name: string, color: FolderColor): Promise<ArchiveFolder> {
  const folder: ArchiveFolder = { id: crypto.randomUUID(), name: cleanName(name), color, updatedAt: after() };
  await updateSetting<ArchiveFolder[]>(KEY, records => {
    checkFree(records ?? [], folder.name);
    return [...(records ?? []), folder];
  });
  return folder;
}

export async function editFolder(id: string, change: { name?: string; color?: FolderColor }): Promise<ArchiveFolder> {
  let edited: ArchiveFolder | undefined;
  await updateSetting<ArchiveFolder[]>(KEY, records => (records ?? []).map(folder => {
    if (folder.id !== id || folder.deleted) return folder;
    const name = change.name === undefined ? folder.name : cleanName(change.name);
    checkFree(records ?? [], name, id);
    edited = { ...folder, name, color: change.color ?? folder.color, updatedAt: after(folder.updatedAt) };
    return edited;
  }));
  if (!edited) throw new Error("Ce dossier n’existe plus.");
  return edited;
}

/** Removes the folder; its archives are no longer filed, and stay. */
export async function deleteFolder(id: string): Promise<void> {
  await updateSetting<ArchiveFolder[]>(KEY, records => (records ?? []).map(folder =>
    folder.id === id ? { id, name: folder.name, color: folder.color, updatedAt: after(folder.updatedAt), deleted: true } : folder));
}

/** Files the archive in `folderId`, or in none. */
export function moveArchive(key: string, folderId: string | undefined): Promise<ArchiveSummary | undefined> {
  return updateArchive(key, archive => {
    if ((archive.folderId ?? undefined) === folderId) return false;
    if (folderId) archive.folderId = folderId;
    else delete archive.folderId;
    return true;
  });
}

/** The folder an archive is in, among those shown; undefined when not filed or its folder is gone. */
export function folderOf(item: { folderId?: string }, folders: ArchiveFolder[]): ArchiveFolder | undefined {
  return item.folderId ? folders.find(folder => folder.id === item.folderId && !folder.deleted) : undefined;
}

/** Two lists of folder records as one: the later change of each folder wins, a deletion on a tie. */
export function mergeFolders(mine: ArchiveFolder[], theirs: ArchiveFolder[]): ArchiveFolder[] {
  const byId = new Map(mine.map(folder => [folder.id, folder]));
  for (const folder of theirs) {
    const here = byId.get(folder.id);
    if (!here || folder.updatedAt > here.updatedAt || (folder.updatedAt === here.updatedAt && folder.deleted && !here.deleted)) {
      byId.set(folder.id, folder);
    }
  }
  return [...byId.values()];
}

/** Folder records read from a file: anything else in it is dropped. */
export function parseFolders(text: string): ArchiveFolder[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const list = Array.isArray(data) ? data : (data as { folders?: unknown })?.folders;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item: Partial<ArchiveFolder>) => {
    if (typeof item?.id !== "string" || !/^[\w-]{1,64}$/.test(item.id)) return [];
    if (typeof item.updatedAt !== "string" || Number.isNaN(Date.parse(item.updatedAt))) return [];
    const name = typeof item.name === "string" ? item.name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME) : "";
    if (!name) return [];
    const color = folderColor(item.color);
    return [{ id: item.id, name, color, updatedAt: item.updatedAt, ...(item.deleted === true ? { deleted: true as const } : {}) }];
  });
}

/** The file's text: records sorted by id, so that an unchanged list writes the same bytes. */
export function serializeFolders(records: ArchiveFolder[]): string {
  return JSON.stringify({ folders: [...records].sort((a, b) => a.id.localeCompare(b.id)) }, null, 2);
}

/** Adds folders read elsewhere (an import) to this browser's. */
export async function importFolders(records: ArchiveFolder[]): Promise<void> {
  if (!records.length) return;
  await updateSetting<ArchiveFolder[]>(KEY, current => mergeFolders(current ?? [], records));
}

async function readFoldersFile(dir: FolderHandle): Promise<ArchiveFolder[] | undefined> {
  const handle = await dir.getFileHandle(FOLDERS_FILE).catch(() => undefined);
  if (!handle) return undefined;
  return parseFolders(await (await handle.getFile()).text());
}

/** folders.json at the top of an imported folder or ZIP, or one level down. */
export async function findFoldersFile(root: FolderHandle): Promise<ArchiveFolder[]> {
  const found = [...(await readFoldersFile(root).catch(() => undefined) ?? [])];
  for await (const entry of root.values()) {
    if (entry.kind === "directory") found.push(...(await readFoldersFile(entry).catch(() => undefined) ?? []));
  }
  return found;
}

/**
 * Brings this browser's folders and the target's folders.json together. `target` names where
 * the file is (the central base, the backup folder): where it cannot be read back (the copy in
 * Downloads), it is written again only when the list changed since the last write there.
 */
export async function syncFolderList(root: FolderHandle, target: string): Promise<void> {
  const there = await readFoldersFile(root).catch(() => undefined);
  const merged = there ? await updateSetting<ArchiveFolder[]>(KEY, current => mergeFolders(current ?? [], there)) : await folderRecords();
  const text = serializeFolders(merged);
  const last = await getSetting<{ target: string; text: string }>("foldersWritten");
  const current = there ? serializeFolders(mergeFolders([], there)) === text : last?.target === target && last.text === text;
  if (current) return;
  if (!merged.length && !there) return; // Nothing to share yet.
  const writable = await (await root.getFileHandle(FOLDERS_FILE, { create: true })).createWritable();
  await writable.write(text);
  await writable.close();
  await setSetting("foldersWritten", { target, text });
}
