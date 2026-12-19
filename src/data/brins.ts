import type { Brin, BrinQuote, MessageRevision, StoredArchive } from "./schema";
import { later, mergeRecords } from "./records";

/**
 * Brins (« strands »): passages the person keeps from a conversation, with their source.
 * This module holds what does not touch the storage, so that the capture's merge, the sync
 * and the pages share it: making a brin, finding its passage again, merging two lists.
 *
 * A brin points at its message by id and finds its passage by quote: the exact text, and a
 * little of the text before and after it to choose between two places with the same words.
 * Whitespace does not count, as the page, the archive and a hand-edited file lay it out
 * differently. The brin also keeps an exact copy, so it stays readable when the message
 * changes or goes.
 */

/** Characters of context kept on each side of the quote. */
export const QUOTE_CONTEXT = 32;
/** The longest passage a brin keeps: a long table or a page of code, not a whole reply. */
export const MAX_BRIN_TEXT = 50_000;
export const MAX_NOTE = 10_000;
export const MAX_LABELS = 20;
export const MAX_LABEL_LENGTH = 40;

/** Whitespace runs as single spaces, and for each character of the result the index of its source character. */
function fold(text: string): { folded: string; source: number[] } {
  let folded = "";
  const source: number[] = [];
  let space = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (/\s/.test(char)) {
      if (space) continue;
      space = true;
      folded += " ";
    } else {
      space = false;
      folded += char;
    }
    source.push(index);
  }
  source.push(text.length);
  return { folded, source };
}

function squeeze(text: string): string {
  return fold(text).folded;
}

/** The quote of text[start, end) in `text`: what findQuote needs to find it again. */
export function quoteOf(text: string, start: number, end: number): BrinQuote {
  return {
    exact: squeeze(text.slice(start, end)).trim().slice(0, MAX_BRIN_TEXT),
    prefix: squeeze(text.slice(Math.max(0, start - QUOTE_CONTEXT * 4), start)).trimStart().slice(-QUOTE_CONTEXT),
    suffix: squeeze(text.slice(end, end + QUOTE_CONTEXT * 4)).trimEnd().slice(0, QUOTE_CONTEXT)
  };
}

/** Characters `a` and `b` share at their ends (`fromEnd`) or at their starts. */
function shared(a: string, b: string, fromEnd: boolean): number {
  let n = 0;
  const max = Math.min(a.length, b.length);
  while (n < max && (fromEnd ? a[a.length - 1 - n] === b[b.length - 1 - n] : a[n] === b[n])) n++;
  return n;
}

/**
 * Where the quote is in `text`, as [start, end) offsets of `text`; undefined when its exact
 * words are not there. Among several places, the one whose surroundings match the quote's best.
 */
export function findQuote(text: string, quote: BrinQuote): { start: number; end: number } | undefined {
  const exact = squeeze(quote.exact).trim();
  if (!exact) return undefined;
  const { folded, source } = fold(text);
  let best: { at: number; score: number } | undefined;
  for (let at = folded.indexOf(exact); at !== -1; at = folded.indexOf(exact, at + 1)) {
    const before = folded.slice(Math.max(0, at - QUOTE_CONTEXT * 2), at).trimStart();
    const after = folded.slice(at + exact.length, at + exact.length + QUOTE_CONTEXT * 2).trimEnd();
    const score = shared(before.trimEnd(), squeeze(quote.prefix).trimEnd(), true) + shared(after.trimStart(), squeeze(quote.suffix).trimStart(), false);
    if (!best || score > best.score) best = { at, score };
  }
  if (!best) return undefined;
  return { start: source[best.at]!, end: source[best.at + exact.length - 1]! + 1 };
}

/** Where a brin's passage stands in its archive now. */
export type BrinPlace =
  /** In its message. */
  | { status: "found"; messageId: string; start: number; end: number }
  /** In another message: its message's id changed, or the passage moved. */
  | { status: "moved"; messageId: string; start: number; end: number }
  /** Its message no longer has the passage: edited, or dropped from the thread. The copy remains. */
  | { status: "changed"; revision?: MessageRevision }
  /** Neither its message nor the passage is in the archive any more. The copy remains. */
  | { status: "missing" };

export function locateBrin(brin: Brin, archive: Pick<StoredArchive, "messages" | "revisions">): BrinPlace {
  const own = archive.messages.find(message => message.id === brin.messageId);
  const here = own ? findQuote(own.text, brin.quote) : undefined;
  if (here) return { status: "found", messageId: own!.id, ...here };
  for (const message of archive.messages) {
    if (message === own) continue;
    const there = findQuote(message.text, brin.quote);
    if (there) return { status: "moved", messageId: message.id, ...there };
  }
  // The latest text it was taken from, among the replaced ones.
  const revision = [...(archive.revisions ?? [])].reverse()
    .find(item => item.messageId === brin.messageId && findQuote(item.text, brin.quote));
  if (own || revision) return { status: "changed", ...(revision ? { revision } : {}) };
  return { status: "missing" };
}

function cleanLabel(value: string): string {
  return value.replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, MAX_LABEL_LENGTH).trim();
}

/** Labels cleaned, each once (case and accents aside), at most `max`. */
export function normalizeLabels(labels: readonly string[], max = MAX_LABELS): string[] {
  const out: string[] = [];
  for (const raw of labels) {
    const label = cleanLabel(raw);
    if (label && !out.some(each => each.localeCompare(label, "fr", { sensitivity: "base" }) === 0)) out.push(label);
  }
  return out.slice(0, max);
}

function cleanNote(note: string | undefined): string | undefined {
  const clean = note?.trim().slice(0, MAX_NOTE).trim();
  return clean || undefined;
}

export interface BrinInput {
  messageId: string;
  quote: BrinQuote;
  markdown: string;
  note?: string;
  labels?: string[];
}

export function newBrin(input: BrinInput, now = Date.now()): Brin {
  const quote = {
    exact: squeeze(input.quote.exact).trim().slice(0, MAX_BRIN_TEXT),
    prefix: squeeze(input.quote.prefix).slice(-QUOTE_CONTEXT),
    suffix: squeeze(input.quote.suffix).slice(0, QUOTE_CONTEXT)
  };
  if (!quote.exact) throw new Error("Sélectionnez le passage à retenir.");
  if (!input.messageId) throw new Error("Le passage doit venir d’un message.");
  const at = later(undefined, now);
  const note = cleanNote(input.note);
  const labels = normalizeLabels(input.labels ?? []);
  return {
    id: crypto.randomUUID(),
    messageId: input.messageId,
    quote,
    markdown: (input.markdown.trim() || quote.exact).slice(0, MAX_BRIN_TEXT),
    ...(note ? { note } : {}),
    ...(labels.length ? { labels } : {}),
    createdAt: at,
    updatedAt: at
  };
}

/** The brin with a new note or labels; undefined fields are left as they are, empty ones removed. */
export function editedBrin(brin: Brin, change: { note?: string; labels?: string[] }, now = Date.now()): Brin {
  const next: Brin = { ...brin, updatedAt: later(brin.updatedAt, now) };
  if (change.note !== undefined) {
    const note = cleanNote(change.note);
    if (note) next.note = note;
    else delete next.note;
  }
  if (change.labels !== undefined) {
    const labels = normalizeLabels(change.labels);
    if (labels.length) next.labels = labels;
    else delete next.labels;
  }
  return next;
}

/** What remains of a deleted brin: enough for a sync to delete it everywhere, nothing of its text. */
export function brinTombstone(brin: Brin, now = Date.now()): Brin {
  return {
    id: brin.id,
    messageId: brin.messageId,
    quote: { exact: "", prefix: "", suffix: "" },
    markdown: "",
    createdAt: brin.createdAt,
    updatedAt: later(brin.updatedAt, now),
    deleted: true
  };
}

/** The brins to show, oldest first. */
export function liveBrins(archive: { brins?: Brin[] }): Brin[] {
  return (archive.brins ?? []).filter(brin => !brin.deleted).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Two versions' brins as one: each brin as last changed, deletions kept. Undefined when neither has any. */
export function mergeBrins(mine: readonly Brin[] | undefined, theirs: readonly Brin[] | undefined): Brin[] | undefined {
  if (!mine?.length && !theirs?.length) return undefined;
  return mergeRecords(mine ?? [], theirs ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

const isTime = (value: unknown): value is string => typeof value === "string" && !Number.isNaN(Date.parse(value));
const text = (value: unknown, max: number): string => typeof value === "string" ? value.slice(0, max) : "";

/**
 * Brins read from a file (the base, a backup, a ZIP), which may have been edited by hand:
 * anything malformed is dropped, texts are cut to their limits.
 */
export function parseBrins(value: unknown): Brin[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const brins = value.flatMap((item: Partial<Brin> | null): Brin[] => {
    if (!item || typeof item !== "object") return [];
    if (typeof item.id !== "string" || !/^[\w-]{1,64}$/.test(item.id)) return [];
    if (typeof item.messageId !== "string" || !item.messageId || item.messageId.length > 200) return [];
    if (!isTime(item.createdAt) || !isTime(item.updatedAt)) return [];
    const base = { id: item.id, messageId: item.messageId, createdAt: item.createdAt, updatedAt: item.updatedAt };
    if (item.deleted === true) return [{ ...base, quote: { exact: "", prefix: "", suffix: "" }, markdown: "", deleted: true }];
    const quote = item.quote as Partial<BrinQuote> | undefined;
    const exact = text(quote?.exact, MAX_BRIN_TEXT).trim();
    if (!exact) return [];
    const note = cleanNote(typeof item.note === "string" ? item.note : undefined);
    const labels = Array.isArray(item.labels) ? normalizeLabels(item.labels.filter((label): label is string => typeof label === "string")) : [];
    return [{
      ...base,
      quote: { exact, prefix: text(quote?.prefix, QUOTE_CONTEXT * 4), suffix: text(quote?.suffix, QUOTE_CONTEXT * 4) },
      markdown: text(item.markdown, MAX_BRIN_TEXT) || exact,
      ...(note ? { note } : {}),
      ...(labels.length ? { labels } : {})
    }];
  });
  return brins.length ? brins : undefined;
}

