import { normalizeLabels } from "./brins";
import { later, mergeRecords } from "./records";
import type { FolderHandle } from "../sync/folder";
import { readListFile, syncListFile, type ListFile } from "../sync/list-file";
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

/**
 * A relation, kept on the fil it starts from (« this fil replaces that one ») and read the other
 * way on its target (« replaced by »). « replaces » turns its target « Remplacé ».
 */
export const relationKinds = ["replaces", "contradicts", "refines", "depends-on", "answers"] as const;
export type RelationKind = (typeof relationKinds)[number];
export const relationLabels: Record<RelationKind, { from: string; to: string }> = {
  replaces: { from: "Remplace", to: "Remplacé par" },
  contradicts: { from: "Contredit", to: "Contredit par" },
  refines: { from: "Précise", to: "Précisé par" },
  "depends-on": { from: "Dépend de", to: "Requis par" },
  answers: { from: "Répond à", to: "Répondu par" }
};

export interface FilRelation {
  kind: RelationKind;
  filId: string;
}

export interface Fil {
  id: string;
  statement: string;
  status: FilStatus;
  labels?: string[];
  /** The folder (project) it belongs to; none: « Sans dossier ». */
  folderId?: string;
  sources: FilSource[];
  /** Its relations to other fils, from it to them. */
  relations?: FilRelation[];
  /**
   * The conversations it goes with, by archive key: the person set it beside them, and its
   * statement goes with what their moteurs receive, apart from their memory (docs/memoire.md).
   */
  conversations?: string[];
  createdAt: string;
  updatedAt: string;
  deleted?: true;
}

const KEY = "fils";
export const FILS_FILE = "fils.json";
export const MAX_STATEMENT = 2000;
export const MAX_SOURCES = 100;
export const MAX_RELATIONS = 50;
export const MAX_CONVERSATIONS = 200;
/** A validated fil without a source for this long is brought back for review. */
export const UNSOURCED_DAYS = 30;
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
  let accepted = false;
  await updateSetting<Fil[]>(KEY, records => takeEffect((records ?? []).map(fil => {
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
      ...relationsField(cleanRelations(next.relations ?? [], id)),
      ...conversationsField(cleanConversations(next.conversations ?? [])),
      updatedAt: later(fil.updatedAt)
    };
    accepted = fil.status === "proposed" && result.status !== "proposed";
    edited = result;
    return result;
  }), accepted ? id : undefined));
  if (!found || !edited) throw new Error("Ce fil n’existe plus.");
  return edited;
}

/**
 * A proposal accepted (out of « Proposé »): what it replaces is replaced now. Until then a
 * proposed fil replaces nothing: the person has not decided.
 */
function takeEffect(list: Fil[], id: string | undefined): Fil[] {
  const fil = id ? list.find(each => each.id === id) : undefined;
  if (!fil || fil.status === "proposed" || fil.status === "dropped") return list;
  const replaced = new Set((fil.relations ?? []).filter(each => each.kind === "replaces").map(each => each.filId));
  return replaced.size ? list.map(each => replaced.has(each.id) && !each.deleted && each.status !== "replaced"
    ? { ...each, status: "replaced" as const, updatedAt: later(each.updatedAt) } : each) : list;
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

/**
 * Relates fil `from` to fil `to`: both in one change, as « replaces » turns its target
 * « Remplacé » (once `from` is no longer a proposal: see takeEffect). A fil cannot be related to itself, nor replace a fil that replaces it, even by
 * way of others.
 */
export async function relate(from: string, kind: RelationKind, to: string): Promise<void> {
  if (from === to) throw new Error("Un fil ne peut pas être relié à lui-même.");
  await updateSetting<Fil[]>(KEY, records => {
    const list = records ?? [];
    const source = list.find(fil => fil.id === from && !fil.deleted);
    const target = list.find(fil => fil.id === to && !fil.deleted);
    if (!source || !target) throw new Error("Ce fil n’existe plus.");
    const relations = source.relations ?? [];
    if (relations.some(each => each.kind === kind && each.filId === to)) return list;
    if (relations.length >= MAX_RELATIONS) throw new Error(`Un fil a ${MAX_RELATIONS} relations au plus.`);
    if (kind === "replaces" && replaces(list, to, from)) throw new Error("Ce fil remplace déjà celui-ci : l’un des deux doit rester.");
    return list.map(fil => {
      if (fil.id === from) return { ...fil, relations: [...relations, { kind, filId: to }], updatedAt: later(fil.updatedAt) };
      if (fil.id === to && kind === "replaces" && fil.status !== "replaced" && source.status !== "proposed") return { ...fil, status: "replaced" as const, updatedAt: later(fil.updatedAt) };
      return fil;
    });
  });
}

/**
 * Takes a relation away. A fil no longer replaced by any other comes back « À vérifier »: in
 * the context again, to be confirmed.
 */
export async function unrelate(from: string, kind: RelationKind, to: string): Promise<void> {
  await updateSetting<Fil[]>(KEY, records => {
    const list = (records ?? []).map(fil => fil.id === from && !fil.deleted && fil.relations?.some(each => each.kind === kind && each.filId === to)
      ? withRelations(fil, fil.relations.filter(each => !(each.kind === kind && each.filId === to)))
      : fil);
    if (kind !== "replaces") return list;
    const stillReplaced = list.some(fil => !fil.deleted && fil.relations?.some(each => each.kind === "replaces" && each.filId === to));
    return list.map(fil => fil.id === to && !fil.deleted && fil.status === "replaced" && !stillReplaced
      ? { ...fil, status: "to-check" as const, updatedAt: later(fil.updatedAt) } : fil);
  });
}

/** A new version of a fil: its words, labels and sources, replacing it. */
export async function newVersion(id: string): Promise<Fil> {
  const old = (await filRecords()).find(fil => fil.id === id && !fil.deleted);
  if (!old) throw new Error("Ce fil n’existe plus.");
  const fil = await createFil({ statement: old.statement, labels: old.labels ?? [], folderId: old.folderId, sources: old.sources });
  await relate(fil.id, "replaces", id);
  return fil;
}

/** Whether `from` replaces `to`, directly or through other fils. */
function replaces(list: Fil[], from: string, to: string, seen = new Set<string>()): boolean {
  if (seen.has(from)) return false;
  seen.add(from);
  const fil = list.find(each => each.id === from && !each.deleted);
  return (fil?.relations ?? []).some(each => each.kind === "replaces" && (each.filId === to || replaces(list, each.filId, to, seen)));
}

function withRelations(fil: Fil, relations: FilRelation[]): Fil {
  const { relations: _, ...rest } = fil;
  return { ...rest, ...relationsField(relations), updatedAt: later(fil.updatedAt) };
}

/** Archive keys, each once: anything else is dropped. */
function cleanConversations(keys: unknown[]): string[] {
  return [...new Set(keys.filter((key): key is string => typeof key === "string" && key.length > 0 && key.length <= 300))].slice(0, MAX_CONVERSATIONS);
}

function conversationsField(keys: string[]): { conversations?: string[] } {
  return keys.length ? { conversations: keys } : {};
}

/**
 * The fils that go with a conversation: those the person set beside it, and those an earlier
 * version kept in its memory (`legacy`, ConversationMemory.links) until they are moved.
 */
export function accompanying(fils: Fil[], key: string, legacy: string[] = []): Fil[] {
  const old = new Set(legacy);
  return fils.filter(fil => !fil.deleted && (fil.conversations?.includes(key) || old.has(fil.id)));
}

/** Sets a fil beside a conversation (`on`), or takes it away. */
export function accompany(id: string, key: string, on: boolean): Promise<Fil> {
  return editFil(id, fil => {
    const has = fil.conversations?.includes(key) ?? false;
    if (has === on) return undefined;
    return { ...fil, conversations: on ? [...(fil.conversations ?? []), key] : (fil.conversations ?? []).filter(each => each !== key) };
  });
}

function relationsField(relations: FilRelation[]): { relations?: FilRelation[] } {
  return relations.length ? { relations } : {};
}

/** Relations kept: known kinds, toward another fil, once each, at most MAX_RELATIONS. */
function cleanRelations(relations: unknown[], self: string): FilRelation[] {
  const kept: FilRelation[] = [];
  for (const relation of relations as Partial<FilRelation>[]) {
    if (!relationKinds.includes(relation?.kind as RelationKind) || typeof relation.filId !== "string" || !ID.test(relation.filId) || relation.filId === self) continue;
    if (kept.some(each => each.kind === relation.kind && each.filId === relation.filId)) continue;
    kept.push({ kind: relation.kind as RelationKind, filId: relation.filId });
  }
  return kept.slice(0, MAX_RELATIONS);
}

/** The relations toward a fil, read the other way: who replaces it, contradicts it, … */
export function relationsTo(fils: Fil[], id: string): { kind: RelationKind; fil: Fil }[] {
  return fils.flatMap(fil => (fil.relations ?? []).filter(each => each.filId === id).map(each => ({ kind: each.kind, fil })));
}

export type ReviewReason = "source-changed" | "source-missing" | "contradicted" | "unsourced" | "proposed";
export const reviewLabels: Record<ReviewReason, string> = {
  "source-changed": "un brin qui l’appuie a changé",
  "source-missing": "un brin qui l’appuie a disparu",
  contradicted: "en contradiction avec un fil validé",
  unsourced: `validé sans source depuis plus de ${UNSOURCED_DAYS} jours`,
  proposed: "proposé, en attente de votre décision"
};

/**
 * Why a fil is to review, if it is: the queue « À revoir ». `sourceState` says where each of
 * its brins is: "found", "changed" (its passage moved away) or "missing" (gone).
 * Only the fils under way are reviewed; a replaced or dropped fil has had its decision.
 */
export function reviewReasons(fil: Fil, fils: Fil[], sourceState: (source: FilSource) => "found" | "changed" | "missing", now = Date.now()): ReviewReason[] {
  if (!currentStatuses.includes(fil.status)) return [];
  const reasons: ReviewReason[] = [];
  if (fil.status === "proposed") reasons.push("proposed");
  const states = fil.sources.map(sourceState);
  if (states.includes("missing")) reasons.push("source-missing");
  if (states.includes("changed")) reasons.push("source-changed");
  const validated = (other: Fil | undefined) => other !== undefined && other.id !== fil.id && !other.deleted && other.status === "validated";
  const byId = new Map(fils.map(each => [each.id, each]));
  const contradicted = relationsTo(fils, fil.id).some(each => each.kind === "contradicts" && validated(each.fil))
    || (fil.relations ?? []).some(each => each.kind === "contradicts" && validated(byId.get(each.filId)));
  if (contradicted) reasons.push("contradicted");
  if (fil.status === "validated" && !fil.sources.length && now - Date.parse(fil.createdAt) > UNSOURCED_DAYS * 86_400_000) reasons.push("unsourced");
  return reasons;
}

/** A fil read back from a file (its Markdown, changed in an editor perhaps). */
export interface ImportedFil {
  id: string;
  statement: string;
  status: FilStatus;
  labels: string[];
  folderId?: string;
  sources: FilSource[];
  relations: FilRelation[];
  createdAt?: string;
}

export interface FilImport {
  /** Fils whose statement, status or labels came back changed. */
  changed: number;
  /** Fils unknown here, taken whole. */
  created: number;
  same: number;
  /** Deleted here, or with no statement. */
  skipped: number;
}

/**
 * Takes fils back from their files. A fil known here takes the file's statement, status and
 * labels, if they differ: what one changes in an editor. Its sources and relations stay as they
 * are here. A fil unknown here comes whole; one deleted here stays deleted.
 */
export async function importFils(found: ImportedFil[]): Promise<FilImport> {
  const report: FilImport = { changed: 0, created: 0, same: 0, skipped: 0 };
  await updateSetting<Fil[]>(KEY, records => {
    const list = [...(records ?? [])];
    const now = later();
    for (const each of found) {
      let statement: string;
      try { statement = cleanStatement(each.statement); } catch { report.skipped++; continue; }
      if (!ID.test(each.id)) { report.skipped++; continue; }
      const labels = normalizeLabels(each.labels);
      const status = isStatus(each.status) ? each.status : "validated";
      const at = list.findIndex(fil => fil.id === each.id);
      const known = list[at];
      if (known?.deleted) { report.skipped++; continue; }
      if (known) {
        if (known.statement === statement && known.status === status && (known.labels ?? []).join("\n") === labels.join("\n")) { report.same++; continue; }
        const { labels: _, ...rest } = known;
        list[at] = { ...rest, statement, status, ...(labels.length ? { labels } : {}), updatedAt: later(known.updatedAt) };
        report.changed++;
        continue;
      }
      const relations = cleanRelations(each.relations, each.id);
      list.push({
        id: each.id, statement, status, ...(labels.length ? { labels } : {}),
        ...(each.folderId && ID.test(each.folderId) ? { folderId: each.folderId } : {}),
        sources: unique(each.sources.filter(source => source.archiveKey.length <= 300 && ID.test(source.brinId))).slice(0, MAX_SOURCES),
        ...relationsField(relations),
        createdAt: each.createdAt && !Number.isNaN(Date.parse(each.createdAt)) ? new Date(each.createdAt).toISOString() : now,
        updatedAt: now
      });
      report.created++;
    }
    return list;
  });
  return report;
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
    const relations = cleanRelations(Array.isArray(record.relations) ? record.relations : [], record.id);
    const conversations = cleanConversations(Array.isArray(record.conversations) ? record.conversations : []);
    return [{
      id: record.id, statement, status, ...(labels.length ? { labels } : {}), ...(folderId ? { folderId } : {}),
      sources, ...relationsField(relations), ...conversationsField(conversations), createdAt, updatedAt: record.updatedAt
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
