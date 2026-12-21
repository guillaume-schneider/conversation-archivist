import { brinTombstone, editedBrin, liveBrins, newBrin, type BrinInput } from "../../data/brins";
import type { ArchiveSummary, Brin, StoredArchive } from "../../data/schema";
import { readArchive, updateArchive } from "../../data/store";

/**
 * Brins of the library: kept, changed and deleted in the archive they come from, in one
 * transaction each (see updateArchive). The archive's updatedAt moves on, so the change
 * reaches the backup, the central base and the other browsers, where brins are merged one by one.
 */

/** Called inside an archive transaction. Folios can reference an existing passage. */
export function storePassage(archive: StoredArchive, input: BrinInput, reuse = false) {
  const brin = newBrin(input);
  if (reuse) {
    const existing = liveBrins(archive).find(each => each.messageId === brin.messageId &&
      each.quote.exact === brin.quote.exact && each.quote.prefix === brin.quote.prefix && each.quote.suffix === brin.quote.suffix);
    if (existing) return { brin: existing, created: false };
  }
  archive.brins = [...(archive.brins ?? []), brin];
  return { brin, created: true };
}

/** Keeps a passage of the archive as a brin. Undefined if the archive is gone. */
export async function keepBrin(key: string, input: BrinInput): Promise<{ brin: Brin; summary: ArchiveSummary } | undefined> {
  let brin: Brin | undefined;
  let gone = false;
  const summary = await updateArchive(key, archive => {
    // Checked in the transaction: an update may have just replaced the messages.
    gone = !archive.messages.some(message => message.id === input.messageId);
    if (gone) return false;
    brin = storePassage(archive, input).brin;
    return true;
  });
  if (gone) throw new Error("Ce message n’est plus dans l’archive : rouvrez-la pour retenir ce passage.");
  return summary && brin && { brin, summary };
}

/** Gives a brin a new note or labels. Undefined if the archive or the brin is gone. */
export async function editBrin(key: string, id: string, change: { note?: string; labels?: string[] }): Promise<Brin | undefined> {
  let edited: Brin | undefined;
  await updateArchive(key, archive => {
    const brins = archive.brins ?? [];
    const index = brins.findIndex(brin => brin.id === id && !brin.deleted);
    if (index === -1) return false;
    const next = editedBrin(brins[index]!, change);
    if (next.note === brins[index]!.note && JSON.stringify(next.labels) === JSON.stringify(brins[index]!.labels)) return false;
    brins[index] = edited = next;
    return true;
  });
  return edited;
}

/** Deletes a brin, leaving a tombstone for the sync. */
export async function deleteBrin(key: string, id: string): Promise<boolean> {
  let deleted = false;
  await updateArchive(key, archive => {
    const brins = archive.brins ?? [];
    const index = brins.findIndex(brin => brin.id === id && !brin.deleted);
    if (index === -1) return false;
    brins[index] = brinTombstone(brins[index]!);
    deleted = true;
    return true;
  });
  return deleted;
}

/** The archive's brins, oldest first; none if the archive is gone. */
export async function listBrins(key: string): Promise<Brin[]> {
  const archive = await readArchive(key);
  return archive ? liveBrins(archive) : [];
}
