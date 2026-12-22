import { analysisRecords, mergeAnalyses, type AnalysisRecord } from "../data/analyses";
import { analystInBackups } from "../data/consultations";
import { parseMemory } from "../data/memory";
import { getSetting, setSetting } from "../data/store";
import { validDate, validTurn } from "./consultations";
import type { FolderHandle } from "./folder";

/** The Analyste's dialogues on single conversations, beside consultations.json. */
export const ANALYSES_FILE = "analyses.json";
export function serializeAnalyses(rows: AnalysisRecord[]) {
  return JSON.stringify({ version: 1, analyses: rows });
}

export function parseAnalyses(text: string): AnalysisRecord[] {
  const data = JSON.parse(text);
  const rows: AnalysisRecord[] = data?.analyses;
  if (data?.version !== 1 || !Array.isArray(rows)) throw new Error("Format des dialogues de l’Analyste inconnu.");
  const keys = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row.key !== "string" || !/^[a-z-]+:[\w.:-]{1,256}$/.test(row.key) || keys.has(row.key) ||
        !validDate(row.updatedAt) || !Array.isArray(row.turns) ||
        (row.deleted !== undefined ? row.deleted !== true || row.turns.length : !row.turns.every(t => validTurn(t, true))) ||
        (row.decisions !== undefined && (!Array.isArray(row.decisions) || !row.decisions.every(s => typeof s === "string")))) {
      throw new Error("Dialogue de l’Analyste invalide ou dupliqué.");
    }
    // The Analyste's memory: what is malformed in it is dropped, as in a conversation's.
    if (row.memory !== undefined) {
      const memory = row.deleted ? undefined : parseMemory(row.memory);
      if (memory) row.memory = memory;
      else delete row.memory;
    }
    keys.add(row.key);
  }
  return rows;
}

async function read(dir: FolderHandle) {
  try {
    const file = await (await dir.getFileHandle(ANALYSES_FILE)).getFile();
    return parseAnalyses(await file.text());
  } catch (error) {
    if ((error as Error).name !== "NotFoundError") throw error;
  }
}

/**
 * Two ways, last change wins. Without the Analyste in backups, nothing is read or written:
 * these dialogues are all the Analyste's.
 */
export async function syncAnalyses(root: FolderHandle, target: string, writeOnly = false) {
  if (!await analystInBackups()) return;
  const remote = writeOnly ? undefined : await read(root);
  if (remote?.length) await mergeAnalyses(remote);
  const rows = await analysisRecords();
  if (!rows.length) return;
  const stamp = (list: AnalysisRecord[]) => JSON.stringify(list.map(r => [r.key, r.updatedAt, r.deleted]).sort());
  const key = "analyses-written:" + target;
  const current = stamp(rows);
  if (writeOnly ? await getSetting(key) === current : remote && stamp(remote) === current) return;
  const writer = await (await root.getFileHandle(ANALYSES_FILE, { create: true })).createWritable();
  await writer.write(serializeAnalyses(rows));
  await writer.close();
  if (writeOnly) await setSetting(key, current);
}

/** From a ZIP or a backup folder: at its top, or one level down. */
export async function restoreAnalyses(root: FolderHandle) {
  const importRows = async (rows: AnalysisRecord[]) => {
    const active = rows.filter(r => !r.deleted);
    const imported = await mergeAnalyses(active, true);
    return { imported, skipped: active.length - imported };
  };
  const top = await read(root);
  if (top) return importRows(top);
  for await (const entry of root.values()) {
    if (entry.kind !== "directory") continue;
    const nested = await read(entry);
    if (nested) return importRows(nested);
  }
}
