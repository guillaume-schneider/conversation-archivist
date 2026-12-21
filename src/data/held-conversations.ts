import { SCHEMA_VERSION, type ArchivedMessage, type StoredArchive } from "./schema";
import type { EngineRef, TokenUsage } from "../engines/engine";
import { renderMarkdown, WHOLE } from "../shared/markdown-render";

/**
 * Conversations held in Brinfolio (docs/moteurs.md, step 4): with moteurs that have no site of
 * their own, such as a local model. An archive like the others (folder, tags, brins, sync,
 * exports), of origin `brinfolio`. What a moteur answered is its raw data: kept as it came, in
 * Markdown, with the moteur and the model that wrote it; never changed after. Its html is made
 * from that Markdown, as for Claude Code's sessions, through the renderer that lets no markup in.
 */

export const HELD = "brinfolio";

/** A question and what a moteur answered to it. */
export interface Exchange {
  question: string;
  /** When the question left. */
  askedAt: string;
  answer: {
    markdown: string;
    engine: EngineRef;
    /** The model the moteur says answered, when it says so. */
    model?: string;
    /** Its tokens, when the API counted them. */
    usage?: TokenUsage;
    answeredAt: string;
  };
}

/** The first line of a text, cut to a title's length. */
export function titleOf(text: string): string {
  const line = text.split("\n").map(each => each.trim()).find(Boolean) ?? "Conversation";
  return line.length > 90 ? line.slice(0, 89) + "…" : line;
}

/** A new conversation, empty until its first exchange; `continues`: the archived one it goes on from. */
export function newHeldConversation(title: string, now: string, continues?: { key: string; messageId?: string }): StoredArchive {
  const id = crypto.randomUUID();
  return {
    schemaVersion: SCHEMA_VERSION,
    provider: HELD,
    key: HELD + ":" + id,
    conversation: { id, title: titleOf(title), url: "", createdAt: now, updatedAt: now, exportedAt: now, ...(continues ? { continues } : {}) },
    messages: [],
    sources: [],
    attachments: [],
    artifacts: [],
    diagnostics: { status: "complete", provider: HELD, messageCount: 0, sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: [] },
    createdAt: now,
    updatedAt: now,
    revisions: []
  };
}

function message(index: number, role: "user" | "assistant", markdown: string, createdAt: string, doc: Document,
  author?: { engine: EngineRef; model?: string; usage?: TokenUsage }): ArchivedMessage {
  const box = doc.createElement("div");
  box.append(renderMarkdown(markdown, doc, WHOLE));
  return {
    id: crypto.randomUUID(),
    index,
    role,
    createdAt,
    ...(author ? { engine: author.engine, authorName: author.engine.name, ...(author.model ? { model: author.model } : {}), ...(author.usage ? { usage: author.usage } : {}) } : {}),
    text: box.textContent?.trim() ?? markdown,
    markdown,
    html: box.innerHTML,
    sourceRefs: [],
    attachmentRefs: [],
    artifactRefs: [],
    warnings: []
  };
}

/** The conversation with one more exchange: a copy, its question and answer appended, its date moved on. */
export function withExchange(archive: StoredArchive, exchange: Exchange, doc: Document = document): StoredArchive {
  if (archive.provider !== HELD) throw new Error("Cette conversation n’est pas tenue dans Brinfolio.");
  const copy = structuredClone(archive);
  const index = copy.messages.length;
  copy.messages.push(
    message(index, "user", exchange.question, exchange.askedAt, doc),
    message(index + 1, "assistant", exchange.answer.markdown, exchange.answer.answeredAt, doc,
      { engine: exchange.answer.engine, ...(exchange.answer.model ? { model: exchange.answer.model } : {}), ...(exchange.answer.usage ? { usage: exchange.answer.usage } : {}) })
  );
  const at = exchange.answer.answeredAt;
  copy.conversation.updatedAt = at;
  copy.conversation.exportedAt = at;
  copy.updatedAt = at > copy.updatedAt ? at : new Date(Date.parse(copy.updatedAt) + 1).toISOString();
  copy.diagnostics = { ...copy.diagnostics, messageCount: copy.messages.length };
  return copy;
}

/**
 * What a moteur without a dialogue of its own is given before the next question: the whole
 * conversation, whichever moteur wrote each reply. Held here, it is one conversation.
 */
export function heldHistory(archive: StoredArchive): { role: "user" | "assistant"; content: string }[] {
  return archive.messages.flatMap(each => each.role === "user" || each.role === "assistant" ? [{ role: each.role, content: each.markdown }] : []);
}

/** The moteur that wrote the conversation's last reply, to answer the next one unless another is chosen. */
export function lastEngineId(archive: StoredArchive): string | undefined {
  return [...archive.messages].reverse().find(each => each.role === "assistant" && each.engine)?.engine?.id;
}

/**
 * What a moteur is given in a suite (`conversation.continues`): the archived conversation it goes
 * on from, up to the message where it parts from it, then its own exchanges. The archive it goes
 * on from is never changed; gone, only the suite's own exchanges are left.
 */
export function continuedHistory(archive: StoredArchive, origin: StoredArchive | undefined): { role: "user" | "assistant"; content: string }[] {
  const from = archive.conversation.continues;
  if (!from || !origin) return heldHistory(archive);
  const end = from.messageId ? origin.messages.findIndex(each => each.id === from.messageId) : -1;
  const before = (end >= 0 ? origin.messages.slice(0, end + 1) : origin.messages)
    .flatMap(each => each.role === "user" || each.role === "assistant" ? [{ role: each.role, content: each.markdown || each.text }] : []);
  return [...before, ...heldHistory(archive)];
}
