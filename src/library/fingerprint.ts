import { isOutdated } from "../shared/capture-version";
import type { ArchivedMessage, MessageRole, StoredArchive } from "../shared/schema";

/**
 * What the page and the archive compare to tell new messages: a message's id, role and a
 * hash of its text. Hashes keep the check light: the archive does not travel to the page.
 */
export interface Fingerprint {
  id: string;
  role: MessageRole;
  hash: string;
}

export function fingerprint(message: Pick<ArchivedMessage, "id" | "role" | "text">): Fingerprint {
  // FNV-1a over the text, spaces collapsed as the merge compares it.
  let hash = 0x811c9dc5;
  for (const char of message.text.replace(/\s+/g, " ").trim()) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193);
  }
  return { id: message.id, role: message.role, hash: (hash >>> 0).toString(36) };
}

/**
 * The archive's messages, in the form `unarchived` compares. An outdated one is left out: the
 * page counts it as not archived yet, so that an update captures it again.
 */
export function archivedSet(archive: Pick<StoredArchive, "messages"> & Partial<Pick<StoredArchive, "provider">>): Set<string> {
  const current = archive.messages.filter(message => !archive.provider || !isOutdated(archive.provider, message));
  return new Set(current.map(message => signature(fingerprint(message))));
}

/** Messages of the page the archive lacks, or holds with another text (an edit, a reply unfinished then). */
export function unarchived(archived: Set<string>, page: Fingerprint[]): number {
  return page.filter(item => !archived.has(signature(item))).length;
}

function signature(item: Fingerprint): string {
  return item.role + ":" + item.hash;
}
