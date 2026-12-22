import { transact } from "./store";
import { later } from "./records";
import { turnParts, type Turn } from "./consultations";
import { changedMemory, type ConversationMemory, type LineEntry } from "./memory";

/**
 * The Analyste's dialogue on one conversation: a single thread, on the site chosen at its first
 * question. Kept beside the archive, not in it: « Mettre à jour » replaces the archive.
 */
export interface Analysis {
  /** The analysed conversation's key. */
  key: string;
  turns: Turn[];
  decisions?: string[];
  /**
   * The Analyste's own memory (docs/memoire.md, « Deux mémoires »): what the analysis established,
   * apart from the conversation's. Born with its first proposal or its first item.
   */
  memory?: ConversationMemory;
  updatedAt?: string;
}
export type AnalysisRecord = Analysis & { updatedAt: string; deleted?: true };

const STORE = "analyses";

export async function analysisRecords(): Promise<AnalysisRecord[]> {
  return transact([STORE], "readonly", tx => {
    const all = tx.objectStore(STORE).getAll();
    return () => (all.result as AnalysisRecord[]).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.key.localeCompare(b.key));
  });
}

export async function listAnalyses(): Promise<Analysis[]> {
  return (await analysisRecords()).filter(row => !row.deleted);
}

/** The dialogue on this conversation, or an empty one, not saved until its first question. */
export async function readAnalysis(key: string): Promise<Analysis> {
  const row = await transact([STORE], "readonly", tx => {
    const read = tx.objectStore(STORE).get(key);
    return () => read.result as AnalysisRecord | undefined;
  });
  return row && !row.deleted ? row : { key, turns: [] };
}

/**
 * Saves the whole dialogue; its date moves past the stored one, so the change wins at the next sync.
 * Its memory stays the stored one: only changeAnalystMemory changes it, so that a question sent
 * from an older copy of the dialogue never loses what a review proposed meanwhile.
 */
export async function saveAnalysis(row: Analysis) {
  const { memory: _memory, ...copy } = structuredClone(row);
  await transact([STORE], "readwrite", tx => {
    const store = tx.objectStore(STORE);
    const read = store.get(row.key);
    read.onsuccess = () => {
      const stored = read.result as AnalysisRecord | undefined;
      const updatedAt = later(stored?.updatedAt);
      row.updatedAt = updatedAt;
      store.put({ ...copy, ...(stored?.memory && !stored.deleted ? { memory: stored.memory } : {}), updatedAt });
    };
  });
}

/** Changes the Analyste's memory of a dialogue, in one transaction. None without a dialogue. */
export async function changeAnalystMemory(key: string, change: (memory: ConversationMemory) => void): Promise<Analysis | undefined> {
  let saved: Analysis | undefined;
  await transact([STORE], "readwrite", tx => {
    const store = tx.objectStore(STORE);
    const read = store.get(key);
    read.onsuccess = () => {
      const stored = read.result as AnalysisRecord | undefined;
      if (!stored || stored.deleted || !stored.turns.length) return;
      saved = { ...stored, memory: changedMemory(stored.memory, change), updatedAt: later(stored.updatedAt) };
      store.put(saved);
    };
  });
  return saved;
}

/** An entry of the dialogue's line: its turn, by index, and the conversation's state it was about. */
export const turnOfEntry = (id: string) => Number(/^t(\d+)[qa]/.exec(id)?.[1] ?? 0) - 1;

/**
 * The dialogue as a line of messages, as the memory reads a conversation: each question as the
 * person wrote it, with the blocks it joined by name only, and what it was about; each answer kept.
 */
export function analysisLine(analysis: Analysis): LineEntry[] {
  return analysis.turns.flatMap((turn, index) => {
    const { blocks, ask } = turnParts(turn);
    const said = [
      ...(turn.archiveMessages ? ["[Sur les messages 1 à " + turn.archiveMessages + " de la conversation]"] : []),
      ...(blocks.length ? ["[Joint : " + blocks.map(block => block.label).join(", ") + "]"] : []),
      ask.trim()
    ].join("\n");
    const answers = turn.answers.flatMap((answer, at): LineEntry[] => answer.markdown.trim() && answer.state !== "failed" && answer.state !== "pending"
      ? [{ id: "t" + (index + 1) + "a" + at, role: "assistant", content: answer.markdown, author: answer.engine?.name ?? "Analyste" }] : []);
    return [{ id: "t" + (index + 1) + "q", role: "user" as const, content: said, author: "Vous" }, ...answers];
  });
}

/** The conversation's state a set of entries was about: the latest of their turns. */
export function aboutOf(analysis: Analysis, ids: string[]): number | undefined {
  const counts = ids.map(id => analysis.turns[turnOfEntry(id)]?.archiveMessages ?? 0);
  return Math.max(0, ...counts) || undefined;
}

/** Forgets the dialogue: a tombstone, so other browsers forget it too. */
export async function forgetAnalysis(key: string) {
  await transact([STORE], "readwrite", tx => {
    const store = tx.objectStore(STORE);
    const read = store.get(key);
    read.onsuccess = () => {
      if (!read.result) return;
      store.put({ key, turns: [], updatedAt: later((read.result as AnalysisRecord).updatedAt), deleted: true });
    };
  });
}

/** Last change wins, with a tombstone on ties. Explicit ZIP restoration can undo a local deletion. */
export async function mergeAnalyses(rows: AnalysisRecord[], restore = false) {
  let imported = 0;
  await transact([STORE], "readwrite", tx => {
    const store = tx.objectStore(STORE);
    for (const row of rows) {
      const read = store.get(row.key);
      read.onsuccess = () => {
        const local = read.result as AnalysisRecord | undefined;
        if (restore && local?.deleted && !row.deleted) store.put({ ...row, updatedAt: later(local.updatedAt) });
        else if (!local || row.updatedAt > local.updatedAt ||
            (row.updatedAt === local.updatedAt && row.deleted && !local.deleted)) store.put(row);
        else return;
        imported++;
      };
    }
  });
  return imported;
}

/** The conversations in which the Analyste answered, for these analysed conversations. */
export function analysisThreads(rows: Analysis[]) {
  return new Set(rows.flatMap(row => row.turns).flatMap(t => t.answers.flatMap(a => a.source ? [a.source.key] : [])));
}
