import { buildDiagnostics } from "../diagnostics/diagnostics";
import type {
  ArchivedArtifact,
  ArchivedAttachment,
  ArchivedMessage,
  ArchivedSource,
  ConversationArchive,
  ConversationMetadata,
  MessageRevision,
  StoredArchive
} from "../shared/schema";
import { mergeBrins } from "../shared/brins";
import { stableId } from "../shared/utils";

export interface MergeResult {
  archive: StoredArchive;
  added: number;
  edited: number;
  superseded: number;
  /** Attachments of the merged archive whose file still has to be fetched and stored. */
  fetch: ArchivedAttachment[];
  /** Ids of stored attachments the archive no longer uses: their files can be deleted. */
  dropped: string[];
  /** Attachments taken from the capture: their id in the archive → their id in the capture. */
  adopted: Map<string, string>;
}

interface Entities {
  sources: ArchivedSource[];
  attachments: ArchivedAttachment[];
  artifacts: ArchivedArtifact[];
}

/** The capture's metadata, under the title the user gave the archive if they renamed it. */
function keepRename(previous: StoredArchive | undefined, capture: ConversationArchive, now: string): ConversationMetadata {
  const conversation: ConversationMetadata = { ...capture.conversation, exportedAt: now };
  const renamed = previous?.conversation.providerTitle;
  // A capture of the page never carries a rename; another stored version may, and then it holds.
  if (renamed !== undefined && capture.conversation.providerTitle === undefined) {
    conversation.providerTitle = capture.conversation.title;
    conversation.title = previous!.conversation.title;
  }
  return conversation;
}

/** Ids derived from a message's position (no id in the page): they change as the thread grows. */
const POSITIONAL = /(?:^|-)(?:user|assistant|system|tool|unknown)-\d+$/;

export function isStableId(id: string): boolean {
  return !POSITIONAL.test(id);
}

/**
 * Merges a fresh capture of a conversation into its stored archive.
 *
 * The capture is a contiguous run of the thread ending at its newest message (a sweep from
 * the bottom that stopped once it met archived messages, or the whole thread). Messages are
 * matched by id when the site provides one, by role and text otherwise. Stored messages the
 * capture does not reach are kept. A stored message whose text changed is replaced and its
 * old text kept in `revisions`; stored messages after the last match are superseded (kept in
 * `revisions` too) when the capture continues with new ones: the thread forked there.
 *
 * Returns undefined when the capture shares no message with the archive and is not
 * `authoritative` (known to span the whole thread): there is then no safe place to put it.
 */
export function mergeArchive(
  previous: StoredArchive | undefined,
  capture: ConversationArchive,
  key: string,
  now: string,
  authoritative: boolean,
  /** Off when the capture is another stored version, not a page: its files are already saved. */
  retry = true
): MergeResult | undefined {
  const stored = previous?.messages ?? [];
  const storedEntities = groupEntities(previous);
  const capturedEntities = groupEntities(capture);
  const counters = new Counters(previous);
  const revisions: MessageRevision[] = [...(previous?.revisions ?? [])];
  const out: { message: ArchivedMessage; entities: Entities }[] = [];
  const usedIds = new Set<string>();
  const fetch: ArchivedAttachment[] = [];
  const adopted = new Map<string, string>();
  let added = 0;
  let edited = 0;
  let superseded = 0;

  const keep = (message: ArchivedMessage) => {
    usedIds.add(message.id);
    out.push({ message, entities: storedEntities.get(message.id) ?? emptyEntities() });
  };
  const take = (message: ArchivedMessage, id: string) => {
    usedIds.add(id);
    const captured = capturedEntities.get(message.id) ?? emptyEntities();
    const entities = counters.adopt(captured, id);
    entities.attachments.forEach((item, position) => adopted.set(item.id, captured.attachments[position]!.id));
    fetch.push(...entities.attachments.filter(item => item.originalUrl));
    out.push({ message: { ...message, id, ...refs(entities) }, entities });
  };
  const addNew = (message: ArchivedMessage) => {
    let id = message.id;
    for (let n = 2; usedIds.has(id) || storedIndex.has(id); n++) id = message.id + "-" + n;
    take(message, id);
    added++;
  };
  const revise = (message: ArchivedMessage, reason: MessageRevision["reason"]) => {
    revisions.push({ messageId: message.id, role: message.role, text: message.text, markdown: message.markdown, replacedAt: now, reason });
  };

  const storedIndex = new Map(stored.map((message, index) => [message.id, index]));
  const matched = new Set<number>();
  let cursor = 0;
  let pending: ArchivedMessage[] = [];
  for (const message of capture.messages) {
    const index = findMatch(message, stored, storedIndex, cursor);
    if (index === undefined) {
      pending.push(message);
      continue;
    }
    if (index < cursor) continue; // Seen twice, or out of order: the first placement stands.
    // Stored messages between two matches were not seen again: keep them, the capture skipped them.
    for (; cursor < index; cursor++) keep(stored[cursor]!);
    pending.forEach(addNew);
    pending = [];
    matched.add(index);
    cursor = index + 1;
    const old = stored[index]!;
    if (normalize(old.text) !== normalize(message.text)) {
      // Text that only grew is a reply that was still being written, not an edit.
      if (!normalize(message.text).startsWith(normalize(old.text))) {
        revise(old, "edited");
        edited++;
      }
      take(message, old.id);
    } else if (countEntities(capturedEntities.get(message.id)) > countEntities(storedEntities.get(old.id))) {
      // Same text, more resources detected than last time (images rendered late, options widened).
      take(message, old.id);
    } else {
      keep(old);
      if (retry) retryFailed(storedEntities.get(old.id), capturedEntities.get(message.id), fetch);
    }
  }

  if (stored.length && !matched.size) {
    if (!authoritative) return undefined;
    for (const message of stored) revise(message, "superseded");
    superseded += stored.length;
    cursor = stored.length;
  } else if (pending.length && cursor < stored.length) {
    for (const message of stored.slice(cursor)) revise(message, "superseded");
    superseded += stored.length - cursor;
    cursor = stored.length;
  }
  for (; cursor < stored.length; cursor++) keep(stored[cursor]!);
  pending.forEach(addNew);

  const messages = out.map(({ message }, index) => ({ ...message, index }));
  // Kept by the person, not by the site: a capture carries none, another stored version may.
  const brins = mergeBrins(previous?.brins, (capture as Partial<StoredArchive>).brins);
  const archive: Omit<StoredArchive, "diagnostics"> = {
    schemaVersion: capture.schemaVersion,
    provider: capture.provider,
    conversation: keepRename(previous, capture, now),
    messages,
    sources: out.flatMap(item => item.entities.sources),
    attachments: out.flatMap(item => item.entities.attachments),
    artifacts: out.flatMap(item => item.entities.artifacts),
    key,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
    revisions,
    // Filed and tagged by the user, not by the site: a capture keeps the folder and the tags.
    ...(previous?.folderId ? { folderId: previous.folderId } : {}),
    ...(previous?.tags?.length ? { tags: previous.tags } : {}),
    ...(brins ? { brins } : {})
  };
  const kept = new Set(archive.attachments.map(item => item.id));
  const dropped = (previous?.attachments ?? []).filter(item => !kept.has(item.id)).map(item => item.id);
  return {
    archive: { ...archive, diagnostics: buildDiagnostics(capture.provider, archive) },
    added,
    edited,
    superseded,
    fetch,
    dropped,
    adopted
  };
}

function findMatch(
  message: ArchivedMessage,
  stored: ArchivedMessage[],
  storedIndex: Map<string, number>,
  from: number
): number | undefined {
  if (isStableId(message.id)) {
    const index = storedIndex.get(message.id);
    // A stable id the archive does not know is a new message, whatever its text.
    if (index !== undefined || stored.some(item => isStableId(item.id))) return index;
  }
  const text = normalize(message.text);
  if (!text) return undefined;
  for (let index = from; index < stored.length; index++) {
    const candidate = stored[index]!;
    if (candidate.role === message.role && normalize(candidate.text) === text) return index;
  }
  return undefined;
}

/** A stored message kept as is gets another try at the files that failed last time. */
function retryFailed(stored: Entities | undefined, captured: Entities | undefined, fetch: ArchivedAttachment[]) {
  stored?.attachments.forEach((item, position) => {
    const fresh = captured?.attachments[position];
    if (item.status === "downloaded" || !fresh?.originalUrl) return;
    item.originalUrl = fresh.originalUrl; // Signed addresses expire: use the current one.
    item.warnings = [];
    item.status = "detected";
    fetch.push(item);
  });
}

class Counters {
  private readonly next = new Map<string, number>();

  constructor(previous: StoredArchive | undefined) {
    const ids = [previous?.sources, previous?.attachments, previous?.artifacts].flatMap(list => list?.map(item => item.id) ?? []);
    for (const id of ids) {
      const [, prefix, number] = id.match(/^(.*)-(\d+)$/) ?? [];
      if (prefix) this.next.set(prefix, Math.max(this.next.get(prefix) ?? 0, Number(number)));
    }
  }

  /** Copies a captured message's resources under ids that cannot clash with stored ones. */
  adopt(entities: Entities, messageId: string): Entities {
    const rename = <T extends { id: string; messageId?: string }>(item: T): T => {
      const prefix = item.id.match(/^(.*)-\d+$/)?.[1] ?? "item";
      const index = this.next.get(prefix) ?? 0;
      this.next.set(prefix, index + 1);
      return { ...item, id: stableId(prefix, index), messageId };
    };
    return {
      sources: entities.sources.map(rename),
      attachments: entities.attachments.map(rename),
      artifacts: entities.artifacts.map(rename)
    };
  }
}

function groupEntities(archive: ConversationArchive | undefined): Map<string, Entities> {
  const groups = new Map<string, Entities>();
  const group = (id = "") => {
    let entry = groups.get(id);
    if (!entry) groups.set(id, entry = emptyEntities());
    return entry;
  };
  archive?.sources.forEach(item => group(item.messageId).sources.push(item));
  archive?.attachments.forEach(item => group(item.messageId).attachments.push(item));
  archive?.artifacts.forEach(item => group(item.messageId).artifacts.push(item));
  return groups;
}

function refs(entities: Entities): Pick<ArchivedMessage, "sourceRefs" | "attachmentRefs" | "artifactRefs"> {
  return {
    sourceRefs: entities.sources.map(item => item.id),
    attachmentRefs: entities.attachments.map(item => item.id),
    artifactRefs: entities.artifacts.map(item => item.id)
  };
}

function emptyEntities(): Entities {
  return { sources: [], attachments: [], artifacts: [] };
}

function countEntities(entities: Entities | undefined): number {
  return entities ? entities.sources.length + entities.attachments.length + entities.artifacts.length : 0;
}

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
