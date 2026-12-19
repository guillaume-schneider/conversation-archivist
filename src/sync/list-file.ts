import type { FolderHandle } from "./folder";
import { getSetting, setSetting, updateSetting } from "../data/store";

/**
 * A list of records kept in the settings and shared through one JSON file at the top of the
 * central base and the backup folder (folders.json, folios.json): read, merged, written back.
 */
export interface ListFile<T> {
  /** The setting holding the records. */
  key: string;
  /** The file's name. */
  file: string;
  parse(text: string): T[];
  serialize(records: T[]): string;
  merge(mine: T[], theirs: T[]): T[];
}

export async function readListFile<T>(dir: FolderHandle, list: ListFile<T>): Promise<T[] | undefined> {
  const handle = await dir.getFileHandle(list.file).catch(() => undefined);
  if (!handle) return undefined;
  return list.parse(await (await handle.getFile()).text());
}

/**
 * Brings this browser's records and the target's file together. `target` names where the file
 * is (the central base, the backup folder): where it cannot be read back (the copy in
 * Downloads), it is written again only when the list changed since the last write there.
 */
export async function syncListFile<T>(root: FolderHandle, target: string, list: ListFile<T>): Promise<void> {
  const there = await readListFile(root, list).catch(() => undefined);
  const merged = there
    ? await updateSetting<T[]>(list.key, current => list.merge(current ?? [], there))
    : (await getSetting<T[]>(list.key)) ?? [];
  const text = list.serialize(merged);
  const writtenKey = list.key + "Written";
  const last = await getSetting<{ target: string; text: string }>(writtenKey);
  const current = there ? list.serialize(list.merge([], there)) === text : last?.target === target && last.text === text;
  if (current) return;
  if (!merged.length && !there) return; // Nothing to share yet.
  const writable = await (await root.getFileHandle(list.file, { create: true })).createWritable();
  await writable.write(text);
  await writable.close();
  await setSetting(writtenKey, { target, text });
}
