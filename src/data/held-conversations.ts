import { sites } from "../shared/web-providers";
import { SCHEMA_VERSION, type ArchivedAttachment, type ArchivedMessage, type SiteThread, type StoredArchive } from "./schema";
import type { EngineRef, TokenUsage } from "../engines/engine";
import { renderMarkdown, WHOLE } from "../shared/markdown-render";
import { assetExtensionForMedia, attachmentsSummary, base64ToBytes, type MediaAttachment } from "../shared/media-attachments";
import type { StoredFile } from "./store";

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
  /** Media or documents joined to the question. */
  attachments?: MediaAttachment[];
  /** When the question left. */
  askedAt: string;
  answer: {
    markdown: string;
    engine: EngineRef;
    /** The model the moteur says answered, when it says so. */
    model?: string;
    /** A site's power level it was set to. */
    power?: string;
    /** Its tokens, when the API counted them. */
    usage?: TokenUsage;
    /** The blocks joined to the question, by name and length. */
    context?: { label: string; chars: number }[];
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
  author?: { engine: EngineRef; model?: string; power?: string; usage?: TokenUsage; context?: { label: string; chars: number }[] },
  attachmentRefs: string[] = []): ArchivedMessage {
  const box = doc.createElement("div");
  box.append(renderMarkdown(markdown, doc, WHOLE));
  return {
    id: crypto.randomUUID(),
    index,
    role,
    createdAt,
    ...(author ? { engine: author.engine, authorName: author.engine.name, ...(author.model ? { model: author.model } : {}), ...(author.power ? { power: author.power } : {}), ...(author.usage ? { usage: author.usage } : {}),
      ...(author.context?.length ? { context: author.context } : {}) } : {}),
    text: box.textContent?.trim() ?? markdown,
    markdown,
    html: box.innerHTML,
    sourceRefs: [],
    attachmentRefs,
    artifactRefs: [],
    warnings: []
  };
}

/** Builds StoredFile records for persisting an exchange's attachments in IndexedDB. */
export function storedFilesForMedia(key: string, attachments: readonly MediaAttachment[]): StoredFile[] {
  return attachments.map(att => {
    const bytes = base64ToBytes(att.base64);
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    return { key, id: att.id, mime: att.mimeType, bytes: buffer };
  });
}

/**
 * The conversation with one more exchange: a copy, its question and answer appended, its date moved on.
 * `thread`: the answer came from a site, in that conversation of its own, which has now seen it all.
 */
export function withExchange(archive: StoredArchive, exchange: Exchange, doc: Document = document,
  thread?: { engineId: string; key?: string; url: string }): StoredArchive {
  if (archive.provider !== HELD) throw new Error("Cette conversation n’est pas tenue dans Brinfolio.");
  const copy = structuredClone(archive);
  const index = copy.messages.length;
  const media = exchange.attachments ?? [];
  const questionText = exchange.question.trim() || attachmentsSummary(media);
  const userMessage = message(index, "user", questionText, exchange.askedAt, doc, undefined, media.map(att => att.id));
  if (media.length) {
    const added: ArchivedAttachment[] = media.map(att => ({
      id: att.id,
      messageId: userMessage.id,
      filename: att.name,
      mimeType: att.mimeType,
      sizeBytes: att.sizeBytes,
      localPath: "assets/" + att.id + assetExtensionForMedia(att.name, att.mimeType),
      status: "downloaded",
      warnings: []
    }));
    copy.attachments.push(...added);
  }
  copy.messages.push(
    userMessage,
    message(index + 1, "assistant", exchange.answer.markdown, exchange.answer.answeredAt, doc,
      { engine: exchange.answer.engine, ...(exchange.answer.model ? { model: exchange.answer.model } : {}),
        ...(exchange.answer.power ? { power: exchange.answer.power } : {}), ...(exchange.answer.usage ? { usage: exchange.answer.usage } : {}),
        ...(exchange.answer.context?.length ? { context: exchange.answer.context } : {}) })
  );
  if (thread) {
    const { engineId, ...where } = thread;
    copy.conversation.threads = { ...copy.conversation.threads, [engineId]: { ...where, seen: copy.messages[index + 1]!.id } };
  }
  const at = exchange.answer.answeredAt;
  copy.conversation.updatedAt = at;
  copy.conversation.exportedAt = at;
  copy.updatedAt = at > copy.updatedAt ? at : new Date(Date.parse(copy.updatedAt) + 1).toISOString();
  copy.diagnostics = { ...copy.diagnostics, messageCount: copy.messages.length, attachmentCount: copy.attachments.length };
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


/** A message of the whole conversation, as given to a moteur: who said it, and its text. */
export interface LineMessage {
  id: string;
  role: "user" | "assistant";
  /** « Vous », or the moteur that wrote it. */
  author: string;
  content: string;
}

/**
 * The whole conversation, in order: in a suite, the archived one up to where it parts, then its
 * own messages; each with its id, to know how far a site has read.
 */
export function conversationLine(archive: StoredArchive, origin?: StoredArchive): LineMessage[] {
  const from = archive.conversation.continues;
  const end = from && origin && from.messageId ? origin.messages.findIndex(each => each.id === from.messageId) : -1;
  const before = !from || !origin ? [] : end >= 0 ? origin.messages.slice(0, end + 1) : origin.messages;
  const site = origin ? origin.provider : undefined;
  return [...before.map(each => ({ each, site })), ...archive.messages.map(each => ({ each, site: undefined }))]
    .flatMap(({ each, site }) => each.role !== "user" && each.role !== "assistant" ? [] : [{
      id: each.id,
      role: each.role,
      author: each.role === "user" ? "Vous" : each.engine?.name ?? each.authorName ?? (site ? siteNames[site] ?? site : "Assistant"),
      content: each.markdown || each.text
    }]);
}

const siteNames: Record<string, string> = sites;

/**
 * The site's conversation behind a moteur, in this conversation: the one kept for it, or, in a
 * suite of a conversation of that site, the conversation it goes on from, read up to where it parts.
 */
export function siteThread(archive: StoredArchive, engineId: string, site: string, origin?: StoredArchive): SiteThread | undefined {
  const kept = archive.conversation.threads?.[engineId];
  if (kept) return kept;
  const from = archive.conversation.continues;
  if (!from || !origin || origin.provider !== site || origin.key !== from.key) return undefined;
  // Another moteur of that site answered in it already: that is how far it has read.
  const shared = Object.values(archive.conversation.threads ?? {}).find(each => each.key === origin.key);
  if (shared) return shared;
  const seen = from.messageId ?? origin.messages[origin.messages.length - 1]?.id;
  return seen ? { key: origin.key, url: origin.conversation.url, seen } : undefined;
}

/** What a site has not seen: the messages after the last it knows; all of them for a site new to it. */
export function unseen(line: LineMessage[], thread: SiteThread | undefined): LineMessage[] {
  if (!thread) return line;
  const at = line.findIndex(each => each.id === thread.seen);
  // Its last message gone (an edit, a suite's origin changed): better too much than a gap.
  return at < 0 ? line : line.slice(at + 1);
}

/** The marks around what is given back to a site, recognised in its archive to be folded away. */
export const CATCH_UP_START = "[Brinfolio · contexte]";
export const CATCH_UP_END = "[Brinfolio · fin du contexte]";
/** Past this, a catch-up may not fit a site's field: it is said before it leaves. */
export const CATCH_UP_LIMIT = 60_000;

const attribute = (text: string) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/**
 * The message a site is sent: the question alone when it has seen everything; otherwise what it
 * missed first, between its marks, under an instruction not to answer it, then the question.
 */
export function catchUpMessage(missing: LineMessage[], question: string, first: boolean): string {
  if (!missing.length) return question;
  const lead = first
    ? "Voici la conversation jusqu’ici, tenue dans Brinfolio avec d’autres modèles. Lisez-la comme contexte, sans y répondre : ma question suit."
    : "Depuis votre dernière réponse, la conversation a continué dans Brinfolio avec d’autres modèles. Lisez la suite comme contexte, sans y répondre : ma question suit.";
  const messages = missing.map(each => `<message auteur="${attribute(each.author)}">\n${each.content.trim()}\n</message>`);
  return [CATCH_UP_START, lead, "", ...messages, CATCH_UP_END, "", question].join("\n");
}

/** A site's message read back: what was given back to it, folded apart from the question. */
export function readCatchUp(text: string): { context: string; count: number; question: string } | undefined {
  const start = text.indexOf(CATCH_UP_START);
  const end = text.indexOf(CATCH_UP_END);
  if (start < 0 || start > 3 || end < start) return undefined;
  const context = text.slice(start + CATCH_UP_START.length, end).trim();
  return { context, count: (context.match(/<message auteur=/g) ?? []).length, question: text.slice(end + CATCH_UP_END.length).trim() };
}
