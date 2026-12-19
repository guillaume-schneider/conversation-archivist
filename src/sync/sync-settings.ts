import type { SyncReport } from "./folder";
import { getSetting, setSetting } from "../data/store";

/**
 * Whether the copy (backup folder or central base) follows the library on its own: after each
 * archiving, at the browser's start, every `every` minutes and when the archives page opens.
 * Off, only « Synchroniser maintenant » syncs.
 */
export interface SyncPrefs {
  auto: boolean;
  every: number;
}

const DEFAULTS: SyncPrefs = { auto: true, every: 30 };

export async function syncPrefs(): Promise<SyncPrefs> {
  const saved = await getSetting<Partial<SyncPrefs>>("syncPrefs").catch(() => undefined);
  return { ...DEFAULTS, ...saved };
}

export async function setSyncPrefs(change: Partial<SyncPrefs>): Promise<SyncPrefs> {
  const prefs = { ...(await syncPrefs()), ...change };
  await setSetting("syncPrefs", prefs);
  return prefs;
}

/** The last sync that reached the folder or the base, shown on the archives page. */
export interface LastSync {
  at: string;
  done: boolean;
  failures: number;
  cancelled?: boolean;
}

export async function noteSync(report: SyncReport): Promise<void> {
  if (!report.folder) return;
  await setSetting("lastSync", { at: new Date().toISOString(), done: report.done, failures: report.failures.length, ...(report.cancelled ? { cancelled: true } : {}) } satisfies LastSync)
    .catch(() => undefined);
}

export function lastSync(): Promise<LastSync | undefined> {
  return getSetting<LastSync>("lastSync").catch(() => undefined);
}
