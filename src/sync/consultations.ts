import { conversationKey } from "../data/conversation-key";
import { analystInBackups, consultationRecords, mergeConsultations, sites, withoutAnalyst, type ConsultationRecord, type Turn, type TurnReview } from "../data/consultations";
import { getSetting, setSetting } from "../data/store";
import type { FolderHandle } from "./folder";
import { validEngineRef, validUsage } from "../engines/engine";

export const CONSULTATIONS_FILE = "consultations.json";
export function serializeConsultations(rows: ConsultationRecord[]) {
  return JSON.stringify({ version: 1, consultations: rows });
}

const origins = { chatgpt: "https://chatgpt.com", claude: "https://claude.ai", gemini: "https://gemini.google.com" };
/** `analysis`: a turn of a dialogue with the Analyste, which holds no dialogue of its own. */
export function validTurn(turn: Turn, analysis = false): boolean {
  return !!turn && typeof turn.question === "string" && validDate(turn.createdAt) &&
    (turn.archiveVersion === undefined || (analysis && validDate(turn.archiveVersion))) &&
    (turn.archiveMessages === undefined || (analysis && Number.isSafeInteger(turn.archiveMessages) && turn.archiveMessages >= 0)) &&
    (turn.context === undefined || (analysis && Array.isArray(turn.context) && turn.context.length <= 50 &&
      turn.context.every(part => !!part && typeof part.label === "string" && part.label.length <= 200 &&
        Number.isSafeInteger(part.chars) && part.chars >= 0 && (part.catchUp === undefined || part.catchUp === true)) &&
      turn.context.reduce((sum, part) => sum + part.chars, 0) <= turn.question.length)) &&
    Array.isArray(turn.answers) && turn.answers.length > 0 && turn.answers.every(a => {
      if (!a || typeof a.markdown !== "string" ||
          ![a.requestedModel,a.requestedPower,a.answeredModel,a.initialMemory,a.reason,a.siteUrl].every(x => x === undefined || typeof x === "string") ||
          (a.voice !== undefined && (typeof a.voice !== "string" || !/^[\w:.~-]{1,160}$/.test(a.voice))) ||
          (a.joined !== undefined && (!Array.isArray(a.joined) || a.joined.length > 20 ||
            !a.joined.every(block => !!block && typeof block.label === "string" && block.label.length <= 200 && typeof block.text === "string"))) ||
          (a.engine !== undefined && !validEngineRef(a.engine)) || (a.usage !== undefined && (a.engine?.kind === "relay" || !a.engine || !validUsage(a.usage)))) return false;
      // An engine with no site (a local model) answers here: kept in a conversation held in
      // Brinfolio (docs/moteurs.md, step 4), or, for answers given before, in the consultation only.
      if (a.engine && a.engine.kind !== "relay") {
        if (a.site !== undefined) return false;
        if (!a.source) return ["pending","stopped","failed","answered"].includes(a.state);
        const {key,url,messageId,revision,capturedAt} = a.source;
        return ["pending","stopped","failed","saved"].includes(a.state) && typeof key === "string" && /^brinfolio:[\w-]+$/.test(key) && url === "" &&
          (revision === undefined || (Number.isSafeInteger(revision) && revision >= 0 && !!messageId)) &&
          (messageId === undefined || typeof messageId === "string") && (capturedAt === undefined || validDate(capturedAt));
      }
      if (!a.site || !Object.hasOwn(sites, a.site) || !["pending","stopped","failed","unsaved","saved"].includes(a.state)) return false;
      if (!a.source) return a.state !== "saved";
      const site = a.site;
      const {key,url,messageId,revision,capturedAt} = a.source;
      return typeof key === "string" && key.startsWith(site + ":") && /^[a-z]+:[\w-]+$/.test(key) &&
        typeof url === "string" && URL.parse(url)?.origin === origins[site] && conversationKey(site, url) === key &&
        (revision === undefined || (Number.isSafeInteger(revision) && revision >= 0 && !!messageId)) &&
        (messageId === undefined || typeof messageId === "string") && (capturedAt === undefined || validDate(capturedAt));
    }) && (turn.analysis === undefined || (!analysis && Array.isArray(turn.analysis) && turn.analysis.every(t => validTurn(t, true)))) &&
    (turn.review === undefined || (!analysis && validReview(turn.review, turn.answers.length)));
}

/** A turn's bilan: by an engine with no window, its passages pointing at the turn's answers. */
function validReview(review: TurnReview, answers: number): boolean {
  if (!review || typeof review !== "object" || !validEngineRef(review.engine) || review.engine.kind === "relay" ||
      !["pending", "done", "failed", "stopped"].includes(review.state) || !validDate(review.createdAt) || !Array.isArray(review.passages) ||
      ![review.model, review.reason].every(x => x === undefined || typeof x === "string") ||
      (review.unfound !== undefined && !(Number.isSafeInteger(review.unfound) && review.unfound >= 0)) ||
      (review.usage !== undefined && !validUsage(review.usage))) return false;
  const ids = new Set<string>();
  return review.passages.length <= 50 && review.passages.every(p => !!p && typeof p.id === "string" && /^[\w-]{1,64}$/.test(p.id) && !ids.has(p.id) && !!ids.add(p.id) &&
    Number.isSafeInteger(p.answer) && p.answer >= 0 && p.answer < answers && typeof p.quote === "string" && !!p.quote && p.quote.length <= 4000 &&
    (p.why === undefined || typeof p.why === "string") && ["open", "kept", "dropped"].includes(p.state));
}

export function validDate(value: string) {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}

export function parseConsultations(text: string): ConsultationRecord[] {
  const data = JSON.parse(text);
  const rows: ConsultationRecord[] = data?.consultations;
  if (data?.version !== 1 || !Array.isArray(rows)) throw new Error("Format de consultations inconnu.");
  const ids = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row.id !== "string" || !/^[\w-]{1,128}$/.test(row.id) || ids.has(row.id) ||
        !validDate(row.updatedAt) || !Array.isArray(row.turns) ||
        (row.deleted !== undefined ? row.deleted !== true || row.turns.length : !row.turns.length || !row.turns.every(t => validTurn(t))) ||
        (row.title !== undefined && typeof row.title !== "string") ||
        (row.folderId !== undefined && (typeof row.folderId !== "string" || !/^[\w-]{1,128}$/.test(row.folderId))) ||
        (row.tags !== undefined && (!Array.isArray(row.tags) || row.tags.length > 20 || !row.tags.every(tag => typeof tag === "string" && tag.length > 0 && tag.length <= 40))) ||
        (row.analystOmitted !== undefined && row.analystOmitted !== true) ||
        (row.reviewOff !== undefined && row.reviewOff !== true) ||
        (row.decisions !== undefined && (!Array.isArray(row.decisions) || !row.decisions.every(s => typeof s === "string"))) ||
        (row.draft !== undefined && (!row.draft || typeof row.draft.title !== "string" || !Array.isArray(row.draft.blocks) ||
          !row.draft.blocks.every(b => b && typeof b === "object" && ("key" in b ?
            typeof b.key === "string" && typeof b.brinId === "string" : typeof b.text === "string" && typeof b.section === "boolean"))))) {
      throw new Error("Consultation invalide ou dupliquée.");
    }
    ids.add(row.id);
  }
  return rows;
}

async function read(dir: FolderHandle) {
  try {
    const file = await (await dir.getFileHandle(CONSULTATIONS_FILE)).getFile();
    return parseConsultations(await file.text());
  } catch (error) {
    if ((error as Error).name !== "NotFoundError") throw error;
  }
}

export async function syncConsultations(root: FolderHandle, target: string, writeOnly = false) {
  const remote = writeOnly ? undefined : await read(root);
  if (remote?.length) await mergeConsultations(remote);
  const all = await consultationRecords();
  if (!all.length) return;
  const rows = await analystInBackups() ? all : all.map(row => row.deleted ? row : withoutAnalyst(row));
  const stamp = (list: ConsultationRecord[]) => JSON.stringify(list.map(r => [r.id, r.updatedAt, r.deleted, r.analystOmitted]).sort());
  const key = "consultations-written:" + target;
  const current = stamp(rows);
  if (writeOnly ? await getSetting(key) === current : remote && stamp(remote) === current) return;
  const writer = await (await root.getFileHandle(CONSULTATIONS_FILE, {create:true})).createWritable();
  await writer.write(serializeConsultations(rows));
  await writer.close();
  if (writeOnly) await setSetting(key, current);
}

export async function restoreConsultations(root: FolderHandle) {
  const importRows = async (rows: ConsultationRecord[]) => {
    const active = rows.filter(r => !r.deleted);
    const imported = await mergeConsultations(active, true);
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
