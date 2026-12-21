import { transact } from "./store";
import { later } from "./records";
import type { Turn } from "./consultations";

/**
 * The Analyste's dialogue on one conversation: a single thread, on the site chosen at its first
 * question. Kept beside the archive, not in it: « Mettre à jour » replaces the archive.
 */
export interface Analysis {
  /** The analysed conversation's key. */
  key: string;
  turns: Turn[];
  decisions?: string[];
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

/** Saves the whole dialogue; its date moves past the stored one, so the change wins at the next sync. */
export async function saveAnalysis(row: Analysis) {
  const copy = structuredClone(row);
  await transact([STORE], "readwrite", tx => {
    const store = tx.objectStore(STORE);
    const read = store.get(row.key);
    read.onsuccess = () => {
      const updatedAt = later((read.result as AnalysisRecord | undefined)?.updatedAt);
      row.updatedAt = updatedAt;
      store.put({ ...copy, updatedAt });
    };
  });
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
