import type { Brin, ConversationArchive } from "../../data/schema";
import { numberList } from "./ai-exporter";

/**
 * Partial export of a conversation: keeps only the chosen messages (by their 1-based position in
 * the full thread) along with the sources, attachments, artifacts, brins and warnings that belong
 * to them, while preserving original message numbers so every reference stays true.
 */

export interface PartialExcerpt {
  /** Selected 1-based message numbers, sorted ascending and deduplicated. */
  numbers: number[];
  /** Total number of messages in the original conversation. */
  total: number;
}

export interface SlicedArchive<T extends ConversationArchive = ConversationArchive> {
  archive: T;
  excerpt?: PartialExcerpt;
  partial: boolean;
}

/** Deduplicates, clamps to `1..total`, and sorts ascending. */
export function normalizePick(numbers: number[], total: number): number[] {
  return [...new Set(numbers)]
    .filter(n => Number.isInteger(n) && n >= 1 && n <= total)
    .sort((a, b) => a - b);
}

/**
 * Builds the 1-based list of message numbers for an inclusive `[from, to]` range.
 * Returns `undefined` when both bounds are omitted or cover the entire conversation (`1..total`).
 */
export function rangeNumbers(from: number | undefined, to: number | undefined, total: number): number[] | undefined {
  if (total < 1 || (from === undefined && to === undefined)) return undefined;
  const clamp = (value: number) => Math.max(1, Math.min(total, Math.trunc(value)));
  const a = from === undefined ? 1 : clamp(from);
  const b = to === undefined ? total : clamp(to);
  const start = Math.min(a, b);
  const end = Math.max(a, b);
  if (start === 1 && end === total) return undefined;
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

/**
 * Parses one or more 1-based message numbers and ranges: e.g. `"1-3, 5, 8-10"`, `"2 à 4"`,
 * `"3-"` (to end), `"-4"` (from 1). Clamps to `1..total`, deduplicates, and sorts ascending.
 */
export function parseMessageRanges(input: string, total: number): number[] {
  if (total < 1) return [];
  const normalized = input.replace(/\s+à\s+/gi, "-").replace(/\.{2,}|[–—]/g, "-");
  const picked = new Set<number>();
  const clamp = (value: number) => Math.max(1, Math.min(total, value));
  for (const part of normalized.split(/[,;]+/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^(\d*)\s*-\s*(\d*)$/);
    if (match) {
      if (!match[1] && !match[2]) continue;
      const a = match[1] ? clamp(Number(match[1])) : 1;
      const b = match[2] ? clamp(Number(match[2])) : total;
      for (let n = Math.min(a, b); n <= Math.max(a, b); n++) picked.add(n);
      continue;
    }
    for (const token of trimmed.split(/\s+/)) {
      if (/^\d+$/.test(token)) {
        const value = Number(token);
        if (value >= 1 && value <= total) picked.add(value);
      }
    }
  }
  return [...picked].sort((a, b) => a - b);
}

/** Formats 1-based message numbers into compact range notation: `[1, 2, 3, 5, 8, 9]` → `"1-3, 5, 8-9"`. */
export function formatMessageRanges(numbers: number[]): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const runs: [number, number][] = [];
  for (const n of sorted) {
    const last = runs.at(-1);
    if (last && n === last[1] + 1) last[1] = n;
    else runs.push([n, n]);
  }
  return runs.map(([from, to]) => from === to ? String(from) : `${from}-${to}`).join(", ");
}

/** True when `numbers` selects a proper non-empty subset of `total` messages. */
export function isPartialPick(numbers: number[], total: number): boolean {
  const clean = normalizePick(numbers, total);
  return clean.length > 0 && clean.length < total;
}

/** « Extrait : messages 4 à 6 sur 20 » or « Extrait : message 4 sur 20 ». */
export function excerptLabel(excerpt: PartialExcerpt): string {
  return "Extrait : " + numberList(excerpt.numbers) + " sur " + excerpt.total;
}

/** Short filename suffix for a partial export: `-m4`, `-m4-6`, or `-extrait`. */
export function excerptFilenameSuffix(excerpt: PartialExcerpt): string {
  const { numbers } = excerpt;
  if (numbers.length === 1) return "-m" + numbers[0];
  const first = numbers[0]!;
  const last = numbers[numbers.length - 1]!;
  if (last - first + 1 === numbers.length) return "-m" + first + "-" + last;
  return "-extrait";
}

/** Maps each message id of a sliced archive to its original 1-based number in the full conversation. */
export function originalNumbersMap(archive: ConversationArchive, excerpt?: PartialExcerpt): Map<string, number> | undefined {
  if (!excerpt || excerpt.numbers.length !== archive.messages.length) return undefined;
  return new Map(archive.messages.map((message, index) => [message.id, excerpt.numbers[index]!]));
}

/**
 * Slices `archive` to the chosen 1-based message numbers.
 * Returns the original archive untouched when all messages (or none) are selected.
 */
export function sliceArchive<T extends ConversationArchive>(archive: T, numbers: number[]): SlicedArchive<T> {
  const total = archive.messages.length;
  const clean = normalizePick(numbers, total);
  if (!clean.length || clean.length >= total) {
    return { archive, partial: false };
  }
  const wanted = new Set(clean);
  const messages = archive.messages.filter((_, index) => wanted.has(index + 1));
  const messageIds = new Set(messages.map(message => message.id));
  const sourceIds = new Set(messages.flatMap(message => message.sourceRefs));
  const attachmentIds = new Set(messages.flatMap(message => message.attachmentRefs));
  const artifactIds = new Set(messages.flatMap(message => message.artifactRefs));

  const sources = archive.sources.filter(item => messageIds.has(item.messageId) || sourceIds.has(item.id));
  const attachments = archive.attachments.filter(item => (item.messageId ? messageIds.has(item.messageId) : false) || attachmentIds.has(item.id));
  const artifacts = archive.artifacts.filter(item => (item.messageId ? messageIds.has(item.messageId) : false) || artifactIds.has(item.id));
  const warnings = archive.diagnostics.warnings.filter(item => !item.messageId || messageIds.has(item.messageId));

  const sliced: T = {
    ...archive,
    messages,
    sources,
    attachments,
    artifacts,
    diagnostics: {
      ...archive.diagnostics,
      messageCount: messages.length,
      sourceCount: sources.length,
      attachmentCount: attachments.length,
      artifactCount: artifacts.length,
      warnings
    }
  };

  // Filter stored brins if present on the archive (StoredArchive).
  const withBrins = archive as T & { brins?: Brin[] };
  if (withBrins.brins) {
    (sliced as T & { brins?: Brin[] }).brins = withBrins.brins.filter(brin => messageIds.has(brin.messageId));
  }

  return { archive: sliced, excerpt: { numbers: clean, total }, partial: true };
}
