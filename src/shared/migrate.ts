import { SCHEMA_VERSION, type ConversationArchive } from "./schema";

/**
 * Archives are read in whatever schema they were written with (SCHEMA_VERSION, docs/architecture.md):
 * one from an older Brinfolio is brought up to date as it is read; one from a newer Brinfolio,
 * whose data this one would not keep, is refused rather than written back poorer.
 *
 * 1 → 2: the capture is the page's markup (message.markup, message.page) and what is shown is
 * rendered from it; site icons are kept once for the archive (archive.icons), no longer in each
 * message. An archive from before the markup was kept is shown as stored until captured again.
 */
const CURRENT = major(SCHEMA_VERSION);

function major(version: unknown): number {
  const found = typeof version === "string" ? /^(\d+)\./.exec(version) : null;
  return found ? Number(found[1]) : 1;
}

/** Whether a Brinfolio newer than this one wrote it. */
export function writtenByNewer(archive: Pick<ConversationArchive, "schemaVersion">): boolean {
  return major(archive.schemaVersion) > CURRENT;
}

/** Brings `archive` up to date, in place, and returns it. Throws when a newer Brinfolio wrote it. */
export function migrateArchive<T extends ConversationArchive>(archive: T): T {
  if (writtenByNewer(archive)) {
    throw new Error("écrite par une version plus récente de Brinfolio (schéma " + archive.schemaVersion + ") : mettez l'extension à jour");
  }
  if (major(archive.schemaVersion) < 2) {
    const icons: Record<string, string> = { ...archive.icons };
    for (const message of archive.messages ?? []) {
      const legacy = (message as { icons?: unknown }).icons;
      if (legacy && typeof legacy === "object") {
        for (const [address, data] of Object.entries(legacy)) if (typeof data === "string") icons[address] ??= data;
      }
      delete (message as { icons?: unknown }).icons;
    }
    if (Object.keys(icons).length) archive.icons = icons;
    archive.schemaVersion = SCHEMA_VERSION;
  }
  return archive;
}
