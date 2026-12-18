import type { MessageRole, StoredArchive } from "../shared/schema";

/** Search across the whole library: every word must appear in the conversation, accents and case aside. */

export interface Excerpt {
  messageId: string;
  role: MessageRole;
  /** Text around the match; `marks` are [start, end) ranges in it to highlight. */
  text: string;
  marks: [number, number][];
}

export interface ArchiveMatch {
  key: string;
  /** Occurrences of the words in the messages. */
  hits: number;
  excerpts: Excerpt[];
}

const CONTEXT = 70;
const EXCERPTS = 3;

/** Lower case, no accents, and for each character of the result the index of its source character. */
function fold(text: string): { folded: string; source: number[] } {
  let folded = "";
  const source: number[] = [];
  let index = 0;
  for (const char of text) {
    const plain = char.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    for (let i = 0; i < plain.length; i++) source.push(index);
    folded += plain;
    index += char.length;
  }
  source.push(index);
  return { folded, source };
}

export function searchTerms(query: string): string[] {
  return [...new Set(fold(query).folded.split(/\s+/).filter(Boolean))];
}

function occurrences(folded: string, term: string): number[] {
  const found: number[] = [];
  for (let at = folded.indexOf(term); at !== -1; at = folded.indexOf(term, at + term.length)) found.push(at);
  return found;
}

export function searchArchive(archive: StoredArchive, terms: string[]): ArchiveMatch | undefined {
  if (!terms.length) return undefined;
  // Tags count as part of the title: « yaml » or « #yaml » finds an archive tagged yaml.
  const title = fold([archive.conversation.title, ...(archive.tags ?? []).map(tag => "#" + tag)].join(" ")).folded;
  const seen = new Set<string>();
  const messages = archive.messages.map(message => {
    const { folded, source } = fold(message.text);
    const ranges = terms.flatMap(term => occurrences(folded, term).map(at => [at, at + term.length] as [number, number]));
    for (const term of terms) if (folded.includes(term)) seen.add(term);
    return { message, source, ranges: ranges.sort((a, b) => a[0] - b[0]), terms: terms.filter(term => folded.includes(term)).length };
  });
  for (const term of terms) if (title.includes(term)) seen.add(term);
  if (seen.size < terms.length) return undefined;

  // The messages holding the most different words first, then in thread order.
  const best = messages.filter(item => item.ranges.length).sort((a, b) => b.terms - a.terms).slice(0, EXCERPTS)
    .sort((a, b) => a.message.index - b.message.index);
  return {
    key: archive.key,
    hits: messages.reduce((sum, item) => sum + item.ranges.length, 0),
    excerpts: best.map(({ message, source, ranges }) => excerpt(message.id, message.role, message.text, source, ranges))
  };
}

function excerpt(messageId: string, role: MessageRole, text: string, source: number[], ranges: [number, number][]): Excerpt {
  const [first] = ranges;
  const matchStart = source[first![0]]!;
  let start = Math.max(0, matchStart - CONTEXT);
  let end = Math.min(text.length, source[first![1]]! + CONTEXT * 2);
  // Whole words at both ends.
  const space = text.indexOf(" ", start);
  if (start > 0 && space !== -1 && space < matchStart) start = space + 1;
  if (end < text.length) end = text.lastIndexOf(" ", end) > matchStart ? text.lastIndexOf(" ", end) : end;
  const prefix = start > 0 ? "… " : "";
  const marks = ranges
    .map(([from, to]) => [source[from]!, source[to]!] as [number, number])
    .filter(([from, to]) => from >= start && to <= end)
    .map(([from, to]) => [from - start + prefix.length, to - start + prefix.length] as [number, number]);
  return { messageId, role, text: prefix + text.slice(start, end).replace(/\s/g, " ") + (end < text.length ? " …" : ""), marks };
}
