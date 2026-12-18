/**
 * Lists of records the user changes in several browsers (folders, brins) and that meet again
 * at a sync. Each record carries the time of its last change; a deleted one stays as a
 * tombstone, so that a browser which has not seen the deletion yet does not bring it back.
 */
export interface ChangedRecord {
  id: string;
  updatedAt: string;
  deleted?: true;
}

/** Two lists of records as one: the later change of each record wins, a deletion on a tie. */
export function mergeRecords<T extends ChangedRecord>(mine: readonly T[], theirs: readonly T[]): T[] {
  const byId = new Map(mine.map(record => [record.id, record]));
  for (const record of theirs) {
    const here = byId.get(record.id);
    if (!here || record.updatedAt > here.updatedAt || (record.updatedAt === here.updatedAt && record.deleted && !here.deleted)) {
      byId.set(record.id, record);
    }
  }
  return [...byId.values()];
}

/** A time later than `previous`, so that a change wins over it in every browser. */
export function later(previous?: string, now = Date.now()): string {
  return new Date(previous ? Math.max(now, Date.parse(previous) + 1) : now).toISOString();
}
