import type { StoredArchive } from "./schema";
import type { EngineRef, TokenUsage } from "../engines/engine";
import type { MediaAttachmentMeta } from "../shared/media-attachments";
import { getSetting, transact } from "./store";
import { analysisThreads, listAnalyses } from "./analyses";
import { later } from "./records";

export interface JoinedBlock {
  label: string;
  text: string;
}

/** The question as a voice reads it: its memory and blocks first, each under its name. */
export function voiceQuestion(question: string, answer: Pick<Answer, "initialMemory" | "joined">): string {
  const blocks = [answer.initialMemory, ...(answer.joined ?? []).map(block => block.text)].filter((each): each is string => !!each?.trim());
  // Keep the request visible even when a site reads only the beginning of a large context.
  if (blocks.reduce((total, block) => total + block.length, 0) > 20_000) {
    return ["Question\n" + question, "Contexte joint", ...blocks.map(each => each.trim())].join("\n\n");
  }
  return blocks.length ? [...blocks.map(each => each.trim()), "Question\n" + question].join("\n\n") : question;
}

import { sites, type Site } from "../shared/web-providers";
export { sites, type Site };
export interface Answer {
  /** The site a relay wrote on; none for an engine that answers in place, such as a local model. */
  site?: Site;
  /** Who answered (docs/moteurs.md). Absent from answers given before engines: their site's relay. */
  engine?: EngineRef;
  /**
   * saved: archived as a conversation on the site (a relay); unsaved: answered there, archive not
   * brought up to date; answered: kept here, the engine having no conversation of its own to archive.
   */
  state: "pending" | "saved" | "failed" | "stopped" | "unsaved" | "answered";
  markdown: string;
  /**
   * Who it was asked of, when one moteur is asked several times with other settings (Sonnet and
   * Opus on one account): each keeps its own conversation. Absent: the moteur itself, once.
   */
  voice?: string;
  /** Snapshot explicitly available to this voice at its first question (before `joined`). */
  initialMemory?: string;
  /**
   * The blocks the person joined to this question for this voice (the « Contexte » tab), each its
   * name and exactly what was sent, before the question: what the voice has, shown afterwards.
   */
  joined?: JoinedBlock[];
  requestedModel?: string;
  /** The power asked for this answer, when it was not the moteur's own. */
  requestedPower?: string;
  /** The model the engine says answered, when it says so. */
  answeredModel?: string;
  /** Its tokens, as an API with a key counted them. */
  usage?: TokenUsage;
  siteUrl?: string;
  reason?: string;
  source?: { key: string; url: string; messageId?: string; revision?: number; capturedAt?: string };
}
export function messageRevision(archive: StoredArchive, messageId: string) {
  return (archive.revisions ?? []).filter(r => r.messageId === messageId).length;
}

// Each archive read is an immutable snapshot for this view. Index it once across all its turns.
const messageIndexes = new WeakMap<StoredArchive, Map<string, StoredArchive["messages"][number]>>();
/** Bind only unambiguous snapshots, both for rendering and inside a brin transaction. */
export function sourceMessage(archive: StoredArchive, answer: Answer) {
  const markdown = answer.markdown.trim();
  // A site's answer is in that site's archive; a moteur's without a site, in a conversation held here.
  if (!markdown || archive.provider !== (answer.site ?? "brinfolio")) return;
  if (answer.source?.messageId) {
    let index = messageIndexes.get(archive);
    if (!index) {
      index = new Map(archive.messages.map(m => [m.id, m]));
      messageIndexes.set(archive, index);
    }
    const message = index.get(answer.source.messageId);
    if (answer.source.revision !== undefined && messageRevision(archive, answer.source.messageId) !== answer.source.revision) return;
    return message?.role === "assistant" && (message.markdown || message.text).trim() === markdown ? message : undefined;
  }
  const matches = archive.messages.filter(m => m.role === "assistant" && (m.markdown || m.text).trim() === markdown);
  return matches.length === 1 ? matches[0] : undefined;
}

/** A passage the bilan proposes to keep: quoted word for word from one of the turn's answers (by its index). */
export interface ReviewPassage {
  id: string;
  answer: number;
  quote: string;
  why?: string;
  /** open: in « À examiner »; kept: a brin now; dropped: set aside by the person. */
  state: "open" | "kept" | "dropped";
}

/**
 * The bilan of a turn (docs/moteurs.md, step 6): sent without a click once the turn's answers
 * are in, to an engine that needs no window. Part of the Analyste: left out with it.
 */
export interface TurnReview {
  engine: EngineRef;
  model?: string;
  state: "pending" | "done" | "failed" | "stopped";
  reason?: string;
  createdAt: string;
  passages: ReviewPassage[];
  /** Quotes the engine gave that were not found word for word in the answers: set aside. */
  unfound?: number;
  usage?: TokenUsage;
}

export interface Turn {
  question: string;
  /** Media or documents attached to this turn's question (bytes stored in IndexedDB `files`). */
  attachments?: MediaAttachmentMeta[];
  createdAt: string;
  answers: Answer[];
  analysis?: Turn[];
  review?: TurnReview;
  /** In a conversation's dialogue with the Analyste: the archive's version it was asked about. */
  archiveVersion?: string;
  /** …and how many messages it had then: the analysis was « on messages 1 to n ». */
  archiveMessages?: number;
  /**
   * In a dialogue with the Analyste: the blocks joined before the person's words, in order, by name
   * and length. Their text is the start of `question`, each followed by a blank line: kept once.
   * `catchUp`: given to a moteur that came into the dialogue, what it had not seen: never given again.
   */
  context?: { label: string; chars: number; catchUp?: true }[];
}

/** A turn's blocks and the person's own words, taken back out of what was sent. */
export function turnParts(turn: Turn): { blocks: { label: string; text: string; catchUp?: true }[]; ask: string } {
  const blocks: { label: string; text: string; catchUp?: true }[] = [];
  let at = 0;
  for (const { label, chars, catchUp } of turn.context ?? []) {
    if (at + chars > turn.question.length) return { blocks: [], ask: turn.question };
    blocks.push({ label, text: turn.question.slice(at, at + chars), ...(catchUp ? { catchUp } : {}) });
    at += chars;
    if (turn.question.startsWith("\n\n", at)) at += 2;
  }
  return { blocks, ask: turn.question.slice(at) };
}
export interface CompositionDraft {
  title: string;
  blocks: ({ key: string; brinId: string } | { text: string; section: boolean })[];
}
export interface Consultation {
  updatedAt?: string;
  draft?: CompositionDraft;
  id: string;
  /** Given by the person; none: its first question. */
  title?: string;
  /** Its folder (folders.ts), chosen by the person; none: it goes where its conversations are. */
  folderId?: string;
  /** Its tags, as a conversation's (tags.ts). */
  tags?: string[];
  decisions?: string[];
  turns: Turn[];
  /** Copied without the Analyste: merging it keeps the dialogue and decisions already here. */
  analystOmitted?: true;
  /** No bilan at the end of this consultation's turns. */
  reviewOff?: true;
}


export type ConsultationRecord = Consultation & { updatedAt: string; deleted?: true };
type Header = Omit<ConsultationRecord, "turns">;
type StoredTurn = { owner: string; position: number; turn: Turn };
const stores = ["consultations", "consultationTurns"];

function removeTurns(tx: IDBTransaction, id: string) {
  const turns = tx.objectStore("consultationTurns");
  turns.delete(IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]));
}

function put(tx: IDBTransaction, row: ConsultationRecord) {
  const { turns, ...header } = row;
  tx.objectStore("consultations").put(header);
  removeTurns(tx, row.id);
  turns.forEach((turn, position) => tx.objectStore("consultationTurns").put({ owner: row.id, position, turn }));
}

// Run in one transaction on first access, including for databases upgraded by the worker.
async function migrate() {
  await transact([...stores, "settings"], "readwrite", tx => {
    const settings = tx.objectStore("settings");
    const legacy = settings.get("consultations-v1");
    legacy.onsuccess = () => {
      if (!Array.isArray(legacy.result)) return;
      for (const row of legacy.result as Consultation[]) {
        const exists = tx.objectStore("consultations").getKey(row.id);
        exists.onsuccess = () => {
          if (!exists.result) put(tx, { ...row, updatedAt: row.turns.at(-1)?.createdAt || later() });
        };
      }
      settings.delete("consultations-v1");
    };
  });
}

export async function consultationRecords(): Promise<ConsultationRecord[]> {
  await migrate();
  return transact(stores, "readonly", tx => {
    const headers = tx.objectStore("consultations").getAll();
    const turns = tx.objectStore("consultationTurns").getAll();
    return () => {
      const byId = new Map<string, ConsultationRecord>();
      for (const header of headers.result as Header[]) byId.set(header.id, { ...header, turns: [] });
      for (const { owner, turn } of turns.result as StoredTurn[]) byId.get(owner)?.turns.push(turn);
      return [...byId.values()].sort((a,b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
    };
  });
}

export async function listConsultations(): Promise<Consultation[]> {
  return (await consultationRecords()).filter(row => !row.deleted);
}

/** Snapshot only the affected turn. Parallel completions are serialized by IndexedDB. */
export async function save(row: Consultation, changed?: Turn) {
  const position = changed ? row.turns.indexOf(changed) : -1;
  if (changed && position < 0) throw new Error("Tour absent de la consultation.");
  const { turns, ...metadata } = row;
  const header = structuredClone(metadata);
  const turn = changed && structuredClone(changed);
  await transact(stores, "readwrite", tx => {
    const index = tx.objectStore("consultations");
    const read = index.get(row.id);
    read.onsuccess = () => {
      if (read.result?.deleted) { tx.abort(); return; }
      const updatedAt = later(read.result?.updatedAt);
      row.updatedAt = updatedAt;
      if (!turn && !read.result) return put(tx, { ...header, updatedAt, turns });
      index.put({ ...header, updatedAt });
      if (turn) tx.objectStore("consultationTurns").put({ owner: row.id, position, turn });
    };
  });
}

/**
 * Changes a consultation's name, folder or tags, as a conversation's: `change` says whether it did.
 * Undefined when it is no longer there.
 */
export async function updateConsultation(id: string, change: (row: Consultation) => boolean): Promise<Consultation | undefined> {
  const row = (await listConsultations()).find(each => each.id === id);
  if (!row) return undefined;
  if (change(row)) await save(row);
  return row;
}

export async function forget(id: string) {
  await transact(stores, "readwrite", tx => {
    const current = tx.objectStore("consultations").get(id);
    current.onsuccess = () => put(tx, { id, updatedAt: later(current.result?.updatedAt), deleted: true, turns: [] });
  });
}

/** Last change wins, with a tombstone on ties. Explicit ZIP restoration can undo a local deletion. */
export async function mergeConsultations(rows: ConsultationRecord[], restore = false) {
  await migrate();
  let imported = 0;
  await transact(stores, "readwrite", tx => {
    for (const row of rows) {
      const current = tx.objectStore("consultations").get(row.id);
      current.onsuccess = () => {
        const local = current.result as Header | undefined;
        let next: ConsultationRecord;
        if (restore && local?.deleted && !row.deleted) next = { ...row, updatedAt: later(local.updatedAt) };
        else if (!local || row.updatedAt > local.updatedAt ||
            (row.updatedAt === local.updatedAt && row.deleted && !local.deleted)) next = row;
        else return;
        imported++;
        const { analystOmitted, ...plain } = next;
        if (!analystOmitted || !local || local.deleted) return put(tx, plain);
        // The Analyste's part stays as it is here: on the same turns, and the same decisions.
        const kept = tx.objectStore("consultationTurns").getAll(IDBKeyRange.bound([row.id, 0], [row.id, Number.MAX_SAFE_INTEGER]));
        kept.onsuccess = () => {
          const mine = (kept.result as StoredTurn[]).map(stored => stored.turn);
          const turns = plain.turns.map((turn, i) => {
            const same = mine[i];
            if (!same || same.createdAt !== turn.createdAt || same.question !== turn.question) return turn;
            return { ...turn, ...(same.analysis ? { analysis: same.analysis } : {}), ...(same.review ? { review: same.review } : {}) };
          });
          put(tx, { ...plain, turns, ...(local.decisions ? { decisions: local.decisions } : {}) });
        };
      };
    }
  });
  return imported;
}

export function sourceKeys(row: Consultation) {
  return new Set(row.turns.flatMap(t => [t, ...(t.analysis ?? [])])
    .flatMap(t => t.answers.flatMap(a => a.source ? [a.source.key] : [])));
}

/** The consultation as the sites answered it: no dialogue with the Analyste, no decisions made with it. */
export function withoutAnalyst<T extends Consultation>(row: T): T {
  const { decisions: _, ...rest } = row;
  return { ...rest, turns: row.turns.map(({ analysis: __, review: ___, ...turn }) => turn), analystOmitted: true } as T;
}

/** The conversations in which the Analyste answered: archives like the others, but its own. */
export function analystKeys(rows: Consultation[]) {
  const keys = (turns: Turn[]) => turns.flatMap(t => t.answers.flatMap(a => a.source ? [a.source.key] : []));
  // A conversation that also holds a site's answer stays with the answers.
  const answers = new Set(keys(rows.flatMap(row => row.turns)));
  return new Set(keys(rows.flatMap(row => row.turns.flatMap(t => t.analysis ?? []))).filter(key => !answers.has(key)));
}

/** « Inclure l’Analyste dans les sauvegardes »: on unless unticked. */
export const ANALYST_BACKUP = "analyst-in-backups";
export async function analystInBackups() {
  return await getSetting(ANALYST_BACKUP) !== false;
}

export function hasAnalyst(row: Consultation) {
  return !!row.decisions?.length || row.turns.some(t => t.analysis?.length || t.review);
}

/** The archives the backups leave out: the Analyste's own, when it is not included. */
export async function keptOutOfBackups(): Promise<Set<string>> {
  if (await analystInBackups()) return new Set();
  const [consultations, analyses] = await Promise.all([listConsultations(), listAnalyses()]);
  // A conversation that holds a site's answer in a consultation stays with the answers.
  const answers = new Set(consultations.flatMap(row => row.turns).flatMap(t => t.answers.flatMap(a => a.source ? [a.source.key] : [])));
  return new Set([...analystKeys(consultations), ...analysisThreads(analyses)].filter(key => !answers.has(key)));
}
