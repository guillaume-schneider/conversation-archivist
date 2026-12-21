import type { ArchiveSummary } from "./schema";
import { listArchives, updateArchive } from "./store";
import { listConsultations, updateConsultation, type Consultation } from "./consultations";

/**
 * Tags of the archives page: names an archive carries (StoredArchive.tags), several per
 * archive. There is no list of tags apart from the archives: a tag exists while an archive
 * has it, and travels with the archive to the central base, the backup and ZIP exports.
 * Case and accents aside, « YAML » and « yaml » are the same tag; the first spelling stays.
 */

export const MAX_TAG_LENGTH = 40;
export const MAX_TAGS = 20;

/** A tag as typed, cleaned: no « # », single spaces. Empty when nothing is left. */
export function cleanTag(value: string): string {
  return value.replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, MAX_TAG_LENGTH).trim();
}

export function sameTag(a: string, b: string): boolean {
  return a.localeCompare(b, "fr", { sensitivity: "base" }) === 0;
}

export function hasTag(item: { tags?: string[] }, tag: string): boolean {
  return Boolean(item.tags?.some(each => sameTag(each, tag)));
}

/** Every tag in use, with how many archives (conversations, consultations) carry it, by name. */
export function tagCounts(archives: { tags?: string[] }[]): { name: string; count: number }[] {
  const tags: { name: string; count: number }[] = [];
  for (const summary of archives) {
    for (const tag of summary.tags ?? []) {
      const known = tags.find(item => sameTag(item.name, tag));
      if (known) known.count++;
      else tags.push({ name: tag, count: 1 });
    }
  }
  return tags.sort((a, b) => a.name.localeCompare(b.name, "fr", { numeric: true, sensitivity: "base" }));
}

/** The tags cleaned, each once, at most MAX_TAGS; a tag in use elsewhere keeps its spelling there. */
export function normalizeTags(tags: string[], known: string[] = []): string[] {
  const out: string[] = [];
  for (const raw of tags) {
    const tag = cleanTag(raw);
    if (!tag || out.some(each => sameTag(each, tag))) continue;
    out.push(known.find(each => sameTag(each, tag)) ?? tag);
  }
  return out.slice(0, MAX_TAGS);
}

/** Gives the archive these tags. */
export function setTags(key: string, tags: string[], known: string[] = []): Promise<ArchiveSummary | undefined> {
  const next = normalizeTags(tags, known);
  return updateArchive(key, archive => {
    if (JSON.stringify(archive.tags ?? []) === JSON.stringify(next)) return false;
    if (next.length) archive.tags = next;
    else delete archive.tags;
    return true;
  });
}

/** Gives the consultation these tags. */
export function setConsultationTags(id: string, tags: string[], known: string[] = []): Promise<Consultation | undefined> {
  const next = normalizeTags(tags, known);
  return updateConsultation(id, row => {
    if (JSON.stringify(row.tags ?? []) === JSON.stringify(next)) return false;
    if (next.length) row.tags = next;
    else delete row.tags;
    return true;
  });
}

/** Renames a tag on every archive carrying it (merged with `to` where both are there). Returns how many changed. */
export async function renameTag(from: string, to: string): Promise<number> {
  const name = cleanTag(to);
  if (!name) throw new Error("Donnez un nom au tag.");
  let changed = 0;
  for (const summary of await listArchives()) {
    if (!hasTag(summary, from)) continue;
    const tags = (summary.tags ?? []).map(tag => sameTag(tag, from) ? name : tag);
    const before = JSON.stringify(summary.tags);
    const after = await setTags(summary.key, tags);
    if (after && JSON.stringify(after.tags) !== before) changed++;
  }
  for (const row of await listConsultations()) {
    if (!hasTag(row, from)) continue;
    await setConsultationTags(row.id, (row.tags ?? []).map(tag => sameTag(tag, from) ? name : tag));
    changed++;
  }
  return changed;
}

/** Takes a tag off every archive. Returns how many changed. */
export async function deleteTag(name: string): Promise<number> {
  let changed = 0;
  for (const summary of await listArchives()) {
    if (!hasTag(summary, name)) continue;
    await setTags(summary.key, (summary.tags ?? []).filter(tag => !sameTag(tag, name)));
    changed++;
  }
  for (const row of await listConsultations()) {
    if (!hasTag(row, name)) continue;
    await setConsultationTags(row.id, (row.tags ?? []).filter(tag => !sameTag(tag, name)));
    changed++;
  }
  return changed;
}
