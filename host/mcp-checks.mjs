// Deterministic checks for the Brinfolio MCP agent toolkit:
// numbered passages [n.k], exact word-for-word quote anchoring, and fact extraction.
// Pure Node.js with no dependencies, aligned with src/data/brins.ts and bench/memoire/synthese.mjs.

export const QUOTE_CONTEXT = 32;
export const MAX_BRIN_TEXT = 50_000;
export const MAX_NOTE = 10_000;
export const MAX_LABELS = 20;
export const MAX_LABEL_LENGTH = 40;
export const MAX_STATEMENT = 2000;

/** Lowercase, accent-folded, whitespace-collapsed string for matching. */
export function foldText(text) {
  return String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr").replace(/\s+/g, " ").trim();
}

/** Whitespace runs collapsed to single spaces, with source index mapping. */
function foldSpaces(text) {
  let folded = "";
  const source = [];
  let space = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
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

function squeeze(text) {
  return foldSpaces(String(text ?? "")).folded;
}

/**
 * Splits a message into numbered passages: paragraphs, whole code blocks or tables,
 * and long paragraphs (> 700 chars) split into sentence chunks (~450 chars).
 */
export function splitPassages(content) {
  const blocks = [];
  let current = [];
  let fence = false;
  for (const row of String(content ?? "").split("\n")) {
    if (/^\s*(```|~~~)/.test(row)) fence = !fence;
    if (!fence && !row.trim() && current.length) {
      blocks.push(current.join("\n"));
      current = [];
      continue;
    }
    if (row.trim() || fence) current.push(row);
  }
  if (current.length) blocks.push(current.join("\n"));
  return blocks.flatMap(block => {
    if (block.length <= 700 || /^\s*(```|~~~|\|)/.test(block)) return [block.trim()];
    const pieces = [];
    let piece = "";
    for (const sentence of block.split(/(?<=[.!?…])\s+/)) {
      if (piece && piece.length + sentence.length > 450) {
        pieces.push(piece.trim());
        piece = "";
      }
      piece += sentence + " ";
    }
    if (piece.trim()) pieces.push(piece.trim());
    return pieces;
  }).filter(Boolean);
}

/** Returns the text content of a stored message (preferring text, falling back to markdown). */
export function messageText(message) {
  return typeof message?.text === "string" && message.text.length ? message.text : String(message?.markdown ?? "");
}

/** Parses a passage reference such as "2.1", "[2.1]", or "2" into { n, k } (1-indexed). */
export function parsePassageRef(ref) {
  const match = /^\s*\[?\s*(\d+)(?:\.(\d+))?\s*\]?\s*$/.exec(String(ref ?? ""));
  if (!match) return undefined;
  const n = Number(match[1]);
  const k = match[2] ? Number(match[2]) : undefined;
  if (n < 1 || (k !== undefined && k < 1)) return undefined;
  return k !== undefined ? { n, k } : { n };
}

/** Resolves a [n.k] or [n] reference against an archive's messages array. */
export function resolvePassage(messages, ref) {
  const parsed = typeof ref === "string" ? parsePassageRef(ref) : ref;
  if (!parsed || !Array.isArray(messages)) return undefined;
  const message = messages[parsed.n - 1];
  if (!message) return undefined;
  const full = messageText(message);
  if (parsed.k === undefined) {
    return { message, messageNumber: parsed.n, passageNumber: undefined, ref: `[${parsed.n}]`, text: full.trim() };
  }
  const parts = splitPassages(full);
  const text = parts[parsed.k - 1];
  if (!text) return undefined;
  return { message, messageNumber: parsed.n, passageNumber: parsed.k, ref: `[${parsed.n}.${parsed.k}]`, text };
}

/**
 * Finds `exact` word-for-word in `text` (ignoring whitespace layout differences),
 * returning { start, end } offsets in `text` or undefined if not found.
 */
export function findExactQuote(text, exact) {
  const needle = squeeze(exact).trim();
  if (!needle) return undefined;
  const { folded, source } = foldSpaces(String(text ?? ""));
  const at = folded.indexOf(needle);
  if (at === -1) return undefined;
  return { start: source[at], end: source[at + needle.length - 1] + 1 };
}

/** Builds a BrinQuote { exact, prefix, suffix } compatible with src/data/brins.ts. */
export function makeBrinQuote(text, start, end) {
  return {
    exact: squeeze(text.slice(start, end)).trim().slice(0, MAX_BRIN_TEXT),
    prefix: squeeze(text.slice(Math.max(0, start - QUOTE_CONTEXT * 4), start)).trimStart().slice(-QUOTE_CONTEXT),
    suffix: squeeze(text.slice(end, end + QUOTE_CONTEXT * 4)).trimEnd().slice(0, QUOTE_CONTEXT)
  };
}

/**
 * Extracts machine-checkable facts from text: URLs, filenames, versions, numbers with units,
 * 4+ digit numbers (years, amounts), inline code spans, and proper/camelCase identifiers.
 */
export function extractFacts(text) {
  const found = new Set();
  const plain = String(text ?? "").replace(/```[\s\S]*?```/g, " ");
  for (const [m] of plain.matchAll(/https?:\/\/\S+|\b[\w-]+\.(?:ts|tsx|js|mjs|json|md|css|html|py|pdf|zip|csv|txt|yaml|yml)\b/g)) {
    found.add(m.replace(/[.,;)]+$/, ""));
  }
  for (const [m] of plain.matchAll(/\bv?\d+(?:\.\d+){1,3}\b|\b\d[\d \u00A0]*(?:[.,]\d+)?\s?(?:%|€|\$|k€|M€|Go|Mo|Ko|To|GB|MB|KB|TB|ms|h|min|jours?|mois|ans?|tokens?|euros?|dollars?)(?![\w])|\b\d{4,}(?:[.,]\d+)?\b/g)) {
    found.add(m.trim());
  }
  for (const [, code] of plain.matchAll(/`([^`\n]{2,40})`/g)) {
    found.add(code);
  }
  for (const [, before, name] of plain.matchAll(/([^.!?\n:]\s)([A-ZÀ-Ý][\wÀ-ÿ-]{2,}(?:\s[A-ZÀ-Ý][\wÀ-ÿ-]{2,})*)/g)) {
    if (before.trim()) found.add(name);
  }
  for (const [m] of plain.matchAll(/\b(?:[A-Z]{2,}[\w-]*|[a-z]+[A-Z][\w-]*)\b/g)) {
    found.add(m);
  }
  return [...found].filter(fact => !/^(?:IA|AI|LLM)$/.test(fact));
}

function normalizeDigits(text) {
  return foldText(text)
    .replace(/[«»"“”'’`*_#>|\\[\]()]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/(\d)[\s.,]+(?=\d)/g, "$1")
    .trim();
}

/** Facts present in `before` that no longer appear in `after`. */
export function lostFacts(before, after) {
  const now = normalizeDigits(after);
  return extractFacts(before).filter(fact => !now.includes(normalizeDigits(fact)));
}

/**
 * Strict factual tokens (numbers with units, versions, 4+ digit numbers, URLs, filenames)
 * in `statement` that do not appear in any of `sources`.
 */
export function ungroundedFacts(statement, sources) {
  const corpus = normalizeDigits(Array.isArray(sources) ? sources.join("\n") : String(sources ?? ""));
  const strict = extractFacts(statement).filter(fact =>
    /^https?:\/\//.test(fact)
    || /\.(?:ts|tsx|js|mjs|json|md|css|html|py|pdf|zip|csv|txt|yaml|yml)$/.test(fact)
    || /\d/.test(fact)
  );
  return strict.filter(fact => !corpus.includes(normalizeDigits(fact)));
}

/** Normalizes labels identically to src/data/brins.ts: trims #, deduplicates case/accent-insensitively. */
export function normalizeLabels(labels, max = MAX_LABELS) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(labels) ? labels : []) {
    if (typeof raw !== "string") continue;
    const clean = raw.replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, MAX_LABEL_LENGTH).trim();
    if (!clean) continue;
    const key = foldText(clean);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

/** Returns an ISO timestamp strictly greater than `previous` (if given). */
export function laterIso(previous) {
  const now = Date.now();
  const prev = previous ? Date.parse(previous) : NaN;
  return new Date(!Number.isNaN(prev) && prev >= now ? prev + 1 : now).toISOString();
}
