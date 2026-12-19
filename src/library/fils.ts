import { normalizeLabels } from "../shared/brins";
import { later, mergeRecords } from "../shared/records";
import type { FolderHandle } from "./folder";
import { readListFile, syncListFile, type ListFile } from "./list-file";
import { getSetting, updateSetting } from "./store";

/**
 * Fils: what the person holds as established, in their words, with a status and the brins
 * that support it. The brins are the evidence (what was said, and where); a fil is the
 * knowledge, and may rest on brins from several conversations. Fils belong to a folder (the
 * project) and are a list in the settings, shared through fils.json like the folios. A whole
 * fil is the unit of change: the later version wins, a deletion on a tie.
 */

export const filStatuses = ["validated", "to-check", "proposed", "replaced", "dropped"] as const;
export type FilStatus = (typeof filStatuses)[number];
export const statusLabels: Record<FilStatus, string> = {
  validated: "Validé", "to-check": "À vérifier", proposed: "Proposé", replaced: "Remplacé", dropped: "Abandonné"
};
/** The statuses whose fils are under way: shown by default, and in a folder's context for the first two. */
export const currentStatuses: readonly FilStatus[] = ["validated", "to-check", "proposed"];
export const contextStatuses: readonly FilStatus[] = ["validated", "to-check"];

export interface FilSource {
  archiveKey: string;
  brinId: string;
}

export interface Fil {
  id: string;
  statement: string;
  status: FilStatus;
  labels?: string[];
  /** The folder (project) it belongs to; none: « Sans dossier ». */
  folderId?: string;
  sources: FilSource[];
  createdAt: string;
  updatedAt: string;
  deleted?: true;
}

const KEY = "fils";
export const FILS_FILE = "fils.json";
export const MAX_STATEMENT = 2000;
export const MAX_SOURCES = 100;
const ID = /^[\w-]{1,64}$/;

export async function filRecords(): Promise<Fil[]> {
  return (await getSetting<Fil[]>(KEY)) ?? [];
}

/** The fils to show, the last changed first. */
export async function listFils(): Promise<Fil[]> {
  return (await filRecords()).filter(fil => !fil.deleted).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function cleanStatement(statement: string): string {
  const clean = statement.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_STATEMENT);
  if (!clean) throw new Error("Écrivez l’énoncé du fil : ce que vous tenez pour établi.");
  return clean;
}

export function isStatus(value: unknown): value is FilStatus {
  return filStatuses.includes(value as FilStatus);
}

export function sameSource(a: FilSource, b: FilSource): boolean {
  return a.archiveKey === b.archiveKey && a.brinId === b.brinId;
}

export interface FilInput {
  statement: string;
  status?: FilStatus;
  labels?: string[];
  folderId?: string | undefined;
  sources?: FilSource[];
}

export async function createFil(input: FilInput): Promise<Fil> {
  const now = later();
  const labels = normalizeLabels(input.labels ?? []);
  const fil: Fil = {
    id: crypto.randomUUID(),
    statement: cleanStatement(input.statement),
    status: input.status ?? "validated",
    ...(labels.length ? { labels } : {}),
    ...(input.folderId ? { folderId: input.folderId } : {}),
    sources: unique(input.sources ?? []).slice(0, MAX_SOURCES),
    createdAt: now,
    updatedAt: now
  };
  await updateSetting<Fil[]>(KEY, records => [...(records ?? []), fil]);
  return fil;
}

/** Changes a fil: `change` gets a copy and returns it changed, or undefined to leave it. */
export async function editFil(id: string, change: (fil: Fil) => Fil | undefined): Promise<Fil> {
  let edited: Fil | undefined;
  let found = false;
  await updateSetting<Fil[]>(KEY, records => (records ?? []).map(fil => {
    if (fil.id !== id || fil.deleted) return fil;
    found = true;
    const next = change(structuredClone(fil));
    if (!next) { edited = fil; return fil; }
    const labels = normalizeLabels(next.labels ?? []);
    const result: Fil = {
      id, createdAt: fil.createdAt,
      statement: cleanStatement(next.statement),
      status: isStatus(next.status) ? next.status : fil.status,
      ...(labels.length ? { labels } : {}),
      ...(next.folderId ? { folderId: next.folderId } : {}),
      sources: unique(next.sources).slice(0, MAX_SOURCES),
      updatedAt: later(fil.updatedAt)
    };
    edited = result;
    return result;
  }));
  if (!found || !edited) throw new Error("Ce fil n’existe plus.");
  return edited;
}

export function attachSource(id: string, source: FilSource): Promise<Fil> {
  return editFil(id, fil => fil.sources.some(each => sameSource(each, source)) ? undefined : { ...fil, sources: [...fil.sources, source] });
}

export function detachSource(id: string, source: FilSource): Promise<Fil> {
  return editFil(id, fil => ({ ...fil, sources: fil.sources.filter(each => !sameSource(each, source)) }));
}

export async function deleteFil(id: string): Promise<void> {
  await updateSetting<Fil[]>(KEY, records => (records ?? []).map(fil =>
    fil.id === id ? { id, statement: "", status: fil.status, sources: [], createdAt: fil.createdAt, updatedAt: later(fil.updatedAt), deleted: true } : fil));
}

/** The fils a brin supports. */
export function filsOf(fils: Fil[], source: FilSource): Fil[] {
  return fils.filter(fil => fil.sources.some(each => sameSource(each, source)));
}

function unique(sources: FilSource[]): FilSource[] {
  return sources.filter((source, index) => sources.findIndex(each => sameSource(each, source)) === index);
}

export function mergeFils(mine: Fil[], theirs: Fil[]): Fil[] {
  return mergeRecords(mine, theirs);
}

/** Fil records read from a file: anything else in it is dropped, texts cut at their limit. */
export function parseFils(text: string): Fil[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const list = Array.isArray(data) ? data : (data as { fils?: unknown })?.fils;
  if (!Array.isArray(list)) return [];
  const date = (value: unknown): value is string => typeof value === "string" && !Number.isNaN(Date.parse(value));
  return list.flatMap((record: Partial<Fil>): Fil[] => {
    if (typeof record?.id !== "string" || !ID.test(record.id) || !date(record.updatedAt)) return [];
    const createdAt = date(record.createdAt) ? record.createdAt : record.updatedAt;
    const status = isStatus(record.status) ? record.status : "validated";
    if (record.deleted === true) return [{ id: record.id, statement: "", status, sources: [], createdAt, updatedAt: record.updatedAt, deleted: true }];
    let statement: string;
    try {
      statement = cleanStatement(typeof record.statement === "string" ? record.statement : "");
    } catch {
      return [];
    }
    const labels = Array.isArray(record.labels) ? normalizeLabels(record.labels.filter((label): label is string => typeof label === "string")) : [];
    const folderId = typeof record.folderId === "string" && ID.test(record.folderId) ? record.folderId : undefined;
    const sources = unique((Array.isArray(record.sources) ? record.sources : []).flatMap((source: Partial<FilSource>) =>
      typeof source?.archiveKey === "string" && source.archiveKey.length <= 300 && typeof source.brinId === "string" && ID.test(source.brinId)
        ? [{ archiveKey: source.archiveKey, brinId: source.brinId }] : [])).slice(0, MAX_SOURCES);
    return [{
      id: record.id, statement, status, ...(labels.length ? { labels } : {}), ...(folderId ? { folderId } : {}),
      sources, createdAt, updatedAt: record.updatedAt
    }];
  });
}

export function serializeFils(records: Fil[]): string {
  return JSON.stringify({ fils: [...records].sort((a, b) => a.id.localeCompare(b.id)) }, null, 2);
}

const filList: ListFile<Fil> = { key: KEY, file: FILS_FILE, parse: parseFils, serialize: serializeFils, merge: mergeFils };

export function readFilsFile(dir: FolderHandle): Promise<Fil[] | undefined> {
  return readListFile(dir, filList);
}

/** Brings this browser's fils and the target's fils.json together (see list-file.ts). */
export function syncFilList(root: FolderHandle, target: string): Promise<void> {
  return syncListFile(root, target, filList);
}
