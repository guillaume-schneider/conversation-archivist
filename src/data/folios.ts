import { later, mergeRecords } from "./records";
import type { FolderHandle } from "../sync/folder";
import { readListFile, syncListFile, type ListFile } from "../sync/list-file";
import { getSetting, updateSetting } from "./store";

/**
 * Kept folios: a title and an ordered list of brins and of the user's own text between them.
 * A brin is named by its archive and its id, not copied: edited, its folio shows the change;
 * deleted, the folio says so. Folios are a list in the settings, shared through folios.json in
 * the central base and the backup folder, like the folders. A whole folio is the unit of
 * change: the later version wins, a deletion on a tie, and a deleted folio stays as a tombstone.
 */

export interface FolioBrinItem {
  kind: "brin";
  id: string;
  archiveKey: string;
  brinId: string;
}

export interface FolioTextItem {
  kind: "text";
  id: string;
  markdown: string;
}

export type FolioItem = FolioBrinItem | FolioTextItem;

export interface SavedFolio {
  id: string;
  title: string;
  items: FolioItem[];
  createdAt: string;
  updatedAt: string;
  deleted?: true;
}

const KEY = "folios";
export const FOLIOS_FILE = "folios.json";
export const MAX_TITLE = 120;
export const MAX_ITEMS = 500;
export const MAX_TEXT = 20000;
const ID = /^[\w-]{1,64}$/;

/** Every folio record, deleted ones included. */
export async function folioRecords(): Promise<SavedFolio[]> {
  return (await getSetting<SavedFolio[]>(KEY)) ?? [];
}

/** The folios to show, the last changed first. */
export async function listFolios(): Promise<SavedFolio[]> {
  return (await folioRecords()).filter(folio => !folio.deleted).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function readFolio(id: string): Promise<SavedFolio | undefined> {
  return (await folioRecords()).find(folio => folio.id === id && !folio.deleted);
}

export function cleanTitle(title: string): string {
  return title.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE) || "Folio";
}

export function folioBrin(archiveKey: string, brinId: string): FolioBrinItem {
  return { kind: "brin", id: crypto.randomUUID(), archiveKey, brinId };
}

export function folioText(markdown = ""): FolioTextItem {
  return { kind: "text", id: crypto.randomUUID(), markdown: markdown.slice(0, MAX_TEXT) };
}

export async function createFolio(title: string, items: FolioItem[]): Promise<SavedFolio> {
  const now = later();
  const folio: SavedFolio = { id: crypto.randomUUID(), title: cleanTitle(title), items: items.slice(0, MAX_ITEMS), createdAt: now, updatedAt: now };
  await updateSetting<SavedFolio[]>(KEY, records => [...(records ?? []), folio]);
  return folio;
}

/** Changes a folio: `change` gets a copy and returns it changed, or undefined to leave it. */
export async function editFolio(id: string, change: (folio: SavedFolio) => SavedFolio | undefined): Promise<SavedFolio> {
  let edited: SavedFolio | undefined;
  let found = false;
  await updateSetting<SavedFolio[]>(KEY, records => (records ?? []).map(folio => {
    if (folio.id !== id || folio.deleted) return folio;
    found = true;
    const next = change(structuredClone(folio));
    if (!next) { edited = folio; return folio; }
    edited = {
      ...next, id, createdAt: folio.createdAt,
      title: cleanTitle(next.title),
      items: next.items.slice(0, MAX_ITEMS).map(item => item.kind === "text" ? { ...item, markdown: item.markdown.slice(0, MAX_TEXT) } : item),
      updatedAt: later(folio.updatedAt)
    };
    return edited;
  }));
  if (!found || !edited) throw new Error("Ce folio n’existe plus.");
  return edited;
}

export async function deleteFolio(id: string): Promise<void> {
  await updateSetting<SavedFolio[]>(KEY, records => (records ?? []).map(folio =>
    folio.id === id ? { id, title: folio.title, items: [], createdAt: folio.createdAt, updatedAt: later(folio.updatedAt), deleted: true } : folio));
}

export function mergeFolios(mine: SavedFolio[], theirs: SavedFolio[]): SavedFolio[] {
  return mergeRecords(mine, theirs);
}

/** Folio records read from a file: anything else in it is dropped, texts cut at their limit. */
export function parseFolios(text: string): SavedFolio[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const list = Array.isArray(data) ? data : (data as { folios?: unknown })?.folios;
  if (!Array.isArray(list)) return [];
  const date = (value: unknown): value is string => typeof value === "string" && !Number.isNaN(Date.parse(value));
  return list.flatMap((record: Partial<SavedFolio>) => {
    if (typeof record?.id !== "string" || !ID.test(record.id) || !date(record.updatedAt)) return [];
    const createdAt = date(record.createdAt) ? record.createdAt : record.updatedAt;
    const title = cleanTitle(typeof record.title === "string" ? record.title : "");
    if (record.deleted === true) return [{ id: record.id, title, items: [], createdAt, updatedAt: record.updatedAt, deleted: true as const }];
    const items = (Array.isArray(record.items) ? record.items : []).slice(0, MAX_ITEMS).flatMap((item: { kind?: unknown; id?: unknown; markdown?: unknown; archiveKey?: unknown; brinId?: unknown }): FolioItem[] => {
      if (typeof item?.id !== "string" || !ID.test(item.id)) return [];
      if (item.kind === "text" && typeof item.markdown === "string") return [{ kind: "text", id: item.id, markdown: item.markdown.slice(0, MAX_TEXT) }];
      if (item.kind === "brin" && typeof item.archiveKey === "string" && item.archiveKey.length <= 300 && typeof item.brinId === "string" && ID.test(item.brinId)) {
        return [{ kind: "brin", id: item.id, archiveKey: item.archiveKey, brinId: item.brinId }];
      }
      return [];
    });
    return [{ id: record.id, title, items, createdAt, updatedAt: record.updatedAt }];
  });
}

/** The file's text: records sorted by id, so that an unchanged list writes the same bytes. */
export function serializeFolios(records: SavedFolio[]): string {
  return JSON.stringify({ folios: [...records].sort((a, b) => a.id.localeCompare(b.id)) }, null, 2);
}

const folioList: ListFile<SavedFolio> = { key: KEY, file: FOLIOS_FILE, parse: parseFolios, serialize: serializeFolios, merge: mergeFolios };

export function readFoliosFile(dir: FolderHandle): Promise<SavedFolio[] | undefined> {
  return readListFile(dir, folioList);
}

/** Brings this browser's folios and the target's folios.json together (see list-file.ts). */
export function syncFolioList(root: FolderHandle, target: string): Promise<void> {
  return syncListFile(root, target, folioList);
}
