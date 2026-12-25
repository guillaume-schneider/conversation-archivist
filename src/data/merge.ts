import { buildDiagnostics } from "../capture/diagnostics";
import type {
  ArchivedArtifact,
  ArchivedAttachment,
  ArchivedMessage,
  ArchivedSource,
  ConversationArchive,
  ConversationMetadata,
  MessageRevision,
  StoredArchive
} from "./schema";
import { mergeBrins } from "./brins";
import { mergeMemory } from "./memory";
import { compareCapture, isOutdated } from "../capture/capture-version";
import { stableId } from "../shared/utils";
import { SCHEMA_VERSION } from "./schema";

export interface MergeResult {
  archive: StoredArchive;
  added: number;
  edited: number;
  superseded: number;
  /** Outdated messages captured again, their text unchanged (see capture/capture-version.ts). */
  refreshed: number;
  /** Superseded messages met again on the page: back in the thread, their revision dropped. */
  restored: number;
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
 * When an update's sweep, from the newest message up, may stop: once it has met a message the
 * archive holds as well as it can, and every outdated one (see capture/capture-version.ts), so
 * that those are captured again. Up to date messages alone do not stop it: questions never
 * hold a layout, and the first one met would end the sweep below the replies to capture again.
 */
export function sweepEnd(previous: StoredArchive): (ids: string[]) => boolean {
  const outdated = previous.messages.filter(message => isOutdated(previous.provider, message)).map(message => message.id);
  const known = new Set(previous.messages.map(message => message.id).filter(id => isStableId(id) && !outdated.includes(id)));
  // Lost messages are above the archived ones: the sweep goes on up to them, to restore them.
  const lost = lostMessages(previous);
  return ids => {
    const seen = new Set(ids);
    return ids.some(id => known.has(id)) && outdated.every(id => seen.has(id)) && lost.every(id => seen.has(id));
  };
}

/**
 * Messages an update wrongly superseded all at once: before 2026-12-23, a capture holding only
 * the newest turns (the site loaded nothing older) could be taken for the whole thread and
 * replace the archive. Its trace: one batch of superseded messages, absent from the archive,
 * outnumbering the messages left. A fork leaves the tail after the edited turn, a smaller batch.
 * Only stable ids: the sweep recognises a message by its id alone.
 */
export function lostMessages(previous: StoredArchive): string[] {
  const present = new Set(previous.messages.map(message => message.id));
  const batches = new Map<string, string[]>();
  for (const revision of previous.revisions ?? []) {
    if (revision.reason !== "superseded" || present.has(revision.messageId) || !isStableId(revision.messageId)) continue;
    const batch = batches.get(revision.replacedAt) ?? [];
    batch.push(revision.messageId);
    batches.set(revision.replacedAt, batch);
  }
  return [...batches.values()].filter(batch => batch.length > previous.messages.length).flat();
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
 * Nor, even then, when it holds fewer messages than the archive: a thread only grows, and a
 * shorter capture is far likelier its newest part, the site having loaded no more, than all of it.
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
  const foreign = new Set<string>(capture.provider === "chatgpt" ? [
    ...(previous?.foreignMessageIds ?? []), ...((capture as Partial<StoredArchive>).foreignMessageIds ?? [])
  ] : []);
  const stored = (previous?.messages ?? []).filter(message => !foreign.has(message.id));
  const incoming = capture.messages.filter(message => !foreign.has(message.id));
  if (capture.messages.length && !incoming.length) return undefined;
  // A repaired copy supplies the order of its shared messages, even when the stale
  // copy predates it and would otherwise determine their positions in the merge.
  const corrected = (capture as Partial<StoredArchive>).foreignMessageIds;
  if (corrected?.some(id => !previous?.foreignMessageIds?.includes(id))) {
    const shared = new Map(stored.map(message => [message.id, message]));
    const ordered = incoming.flatMap(message => shared.get(message.id) ?? []);
    const ids = new Set(ordered.map(message => message.id));
    if (ids.size === ordered.length) {
      let next = 0;
      for (let i = 0; i < stored.length; i++) if (ids.has(stored[i]!.id)) stored[i] = ordered[next++]!;
    }
  }
  const storedEntities = groupEntities(previous);
  const capturedEntities = groupEntities(capture);
  const counters = new Counters(previous);
  const revisions: MessageRevision[] = (previous?.revisions ?? []).filter(item => !foreign.has(item.messageId));
  const out: { message: ArchivedMessage; entities: Entities }[] = [];
  const usedIds = new Set<string>();
  const fetch: ArchivedAttachment[] = [];
  const adopted = new Map<string, string>();
  let added = 0;
  let edited = 0;
  let superseded = 0;
  let refreshed = 0;
  let restored = 0;
  // A stable id names one message: one superseded and met again on the page is back in the thread.
  const supersededIds = new Set(revisions.filter(item => item.reason === "superseded" && isStableId(item.messageId)).map(item => item.messageId));
  const restoredIds = new Set<string>();

  const keep = (message: ArchivedMessage, missed?: string) => {
    usedIds.add(message.id);
    // An outdated message kept as it was says why, until it is captured again: the update
    // found it empty, as its Markdown fallback, or did not reach it.
    if (retry && previous && isOutdated(previous.provider, message)) {
      const warnings = (message.warnings ?? []).filter(code => !code.startsWith("RECAPTURE_"));
      message = { ...message, warnings: [...warnings, missed ?? "RECAPTURE_NOT_REACHED"] };
    }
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
    if (id === message.id && supersededIds.has(id)) {
      restoredIds.add(id);
      restored++;
    } else added++;
  };
  // The same message captured better: its new content, its files already saved, its place.
  const refreshedEntry = (old: ArchivedMessage, message: ArchivedMessage) => {
    const { text, html, rawHtml, markdown, capture: version, markup, render, page } = message;
    // How the capture is kept goes with it: the old one's format, render and icons are not its.
    const { markup: _markup, render: _render, page: _page, ...rest } = old;
    return {
      message: {
        ...rest, text, html, markdown,
        ...(rawHtml !== undefined ? { rawHtml } : {}),
        ...(version !== undefined ? { capture: version } : {}),
        ...(markup !== undefined ? { markup } : {}),
        ...(render !== undefined ? { render } : {}),
        ...(page !== undefined ? { page } : {}),
        warnings: message.warnings
      },
      entities: storedEntities.get(old.id) ?? emptyEntities()
    };
  };
  const refresh = (old: ArchivedMessage, message: ArchivedMessage) => {
    usedIds.add(old.id);
    out.push(refreshedEntry(old, message));
    refreshed++;
    if (retry) retryFailed(storedEntities.get(old.id), capturedEntities.get(message.id), fetch);
  };
  const revise = (message: ArchivedMessage, reason: MessageRevision["reason"]) => {
    revisions.push({ messageId: message.id, role: message.role, text: message.text, markdown: message.markdown, replacedAt: now, reason });
  };

  const storedIndex = new Map(stored.map((message, index) => [message.id, index]));
  const matched = new Set<number>();
  let cursor = 0;
  let pending: ArchivedMessage[] = [];
  /** Captured after a later message (a page showing its turns out of order): see below. */
  const late: Array<[number, ArchivedMessage]> = [];
  for (const message of incoming) {
    const index = findMatch(message, stored, storedIndex, cursor);
    if (index === undefined) {
      pending.push(message);
      continue;
    }
    if (index < cursor) {
      // Seen twice, or out of order: the first placement stands.
      late.push([index, message]);
      continue;
    }
    // Stored messages between two matches were not seen again: keep them, the capture skipped them.
    for (; cursor < index; cursor++) keep(stored[cursor]!);
    pending.forEach(addNew);
    pending = [];
    matched.add(index);
    cursor = index + 1;
    const old = stored[index]!;
    const compared = compareCapture(capture.provider, old, message);
    if ((!normalize(message.text) && normalize(old.text)) || compared === "worse") {
      // Captured without its text, or without its layout: a reply the page had not drawn yet
      // (ChatGPT leaves its layouts empty out of view, then shows their Markdown fallback while
      // they load), never an edit. The archive's stands.
      keep(old, normalize(message.text) ? "RECAPTURE_FALLBACK" : "RECAPTURE_EMPTY");
    } else if (compared === "better") {
      // Drawn this time where the archive holds its fallback: the same reply, captured better.
      refresh(old, message);
    } else if (normalize(old.text) !== normalize(message.text)) {
      // Text that only grew is a reply that was still being written, not an edit.
      if (!normalize(message.text).startsWith(normalize(old.text))) {
        revise(old, "edited");
        edited++;
      }
      take(message, old.id);
    } else if (countEntities(capturedEntities.get(message.id)) > countEntities(storedEntities.get(old.id))) {
      // Same text, more resources detected than last time (images rendered late, options widened).
      take(message, old.id);
    } else if (isOutdated(previous!.provider, old) && !isOutdated(capture.provider, message)) {
      // Same text, captured better now (layouts, live simulators).
      refresh(old, message);
    } else {
      keep(old, "RECAPTURE_STILL_OUTDATED");
      if (retry) retryFailed(storedEntities.get(old.id), capturedEntities.get(message.id), fetch);
    }
  }

  if (stored.length && !matched.size) {
    if (!authoritative || incoming.length < stored.length) return undefined;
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
  // A message met out of order is still the same message: if all it brings is a better capture
  // of the same text, it refreshes the one kept in its place.
  for (const [index, message] of late) {
    const old = stored[index]!;
    const at = out.findIndex(item => item.message.id === old.id);
    if (at < 0 || out[at]!.message.capture !== old.capture || !normalize(message.text)) continue;
    const compared = compareCapture(capture.provider, old, message);
    const better = compared === "better"
      || (compared !== "worse" && normalize(old.text) === normalize(message.text) && isOutdated(previous!.provider, old) && !isOutdated(capture.provider, message));
    if (!better) continue;
    out[at] = refreshedEntry(old, message);
    refreshed++;
    if (retry) retryFailed(storedEntities.get(old.id), capturedEntities.get(message.id), fetch);
  }

  const messages = out.map(({ message }, index) => ({ ...message, index }));
  // Kept by the person, not by the site: a capture carries none, another stored version may.
  const brins = mergeBrins(previous?.brins, (capture as Partial<StoredArchive>).brins);
  const memory = mergeMemory(previous?.memory, (capture as Partial<StoredArchive>).memory);
  // Site icons: those kept before, and those a capture brings (the same address, the same icon).
  const icons = { ...previous?.icons, ...capture.icons };
  const readFromStart = [previous?.readFromStart, (capture as Partial<StoredArchive>).readFromStart].filter(Boolean).sort().pop();
  const archive: Omit<StoredArchive, "diagnostics"> = {
    schemaVersion: SCHEMA_VERSION,
    provider: capture.provider,
    conversation: keepRename(previous, capture, now),
    messages,
    sources: out.flatMap(item => item.entities.sources),
    attachments: out.flatMap(item => item.entities.attachments),
    artifacts: out.flatMap(item => item.entities.artifacts),
    ...(Object.keys(icons).length ? { icons } : {}),
    key,
    ...(foreign.size ? { foreignMessageIds: [...foreign] } : {}),
    // Once read from its start, an archive holds it whatever it is merged with since.
    ...(readFromStart ? { readFromStart } : {}),
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
    // A message restored is no longer superseded: its revision would hold it twice.
    revisions: restoredIds.size ? revisions.filter(item => item.reason !== "superseded" || !restoredIds.has(item.messageId)) : revisions,
    // Filed and tagged by the user, not by the site: a capture keeps the folder and the tags.
    ...(previous?.folderId ? { folderId: previous.folderId } : {}),
    ...(previous?.tags?.length ? { tags: previous.tags } : {}),
    ...(brins ? { brins } : {}),
    ...(memory ? { memory } : {})
  };
  const kept = new Set(archive.attachments.map(item => item.id));
  const dropped = (previous?.attachments ?? []).filter(item => !kept.has(item.id)).map(item => item.id);
  return {
    archive: { ...archive, diagnostics: buildDiagnostics(capture.provider, archive) },
    added,
    edited,
    superseded,
    refreshed,
    restored,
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
