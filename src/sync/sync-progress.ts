/**
 * How far a sync has gone, and its cancellation. A sync runs in the offscreen document (the
 * shared bases) or in the archives page (the backup folder); progress goes to every page,
 * and « Annuler » reaches whichever context runs it. A cancelled pass stops between two
 * conversations: what it copied stays, the rest waits for the next sync.
 */
export const SYNC_PROGRESS = "ARCHIVIST_SYNC_PROGRESS";
export const SYNC_CANCEL = "ARCHIVIST_SYNC_CANCEL";

export interface SyncProgress {
  done: number;
  total: number;
  /** Where to: the base or the folder. */
  label: string;
  finished?: boolean;
}

let cancelled = false;
let listening = false;
const watchers = new Set<(progress: SyncProgress) => void>();

function listen(): void {
  if (listening || typeof chrome === "undefined" || !chrome.runtime?.onMessage) return;
  listening = true;
  chrome.runtime.onMessage.addListener((message: { type?: string; progress?: SyncProgress }) => {
    if (message?.type === SYNC_CANCEL) cancelled = true;
    if (message?.type === SYNC_PROGRESS && message.progress) watchers.forEach(watch => watch(message.progress!));
  });
}
listen();

/** At the start of a pass: an earlier « Annuler » does not stop it. */
export function startSync(): void {
  cancelled = false;
}

export function syncCancelled(): boolean {
  return cancelled;
}

/** Stops the pass running here, and the one the offscreen document runs. */
export function cancelSync(): void {
  cancelled = true;
  if (typeof chrome !== "undefined") void chrome.runtime?.sendMessage?.({ type: SYNC_CANCEL })?.catch(() => undefined);
}

export function reportProgress(progress: SyncProgress): void {
  watchers.forEach(watch => watch(progress));
  if (typeof chrome !== "undefined") void chrome.runtime?.sendMessage?.({ type: SYNC_PROGRESS, progress })?.catch(() => undefined);
}

export function onSyncProgress(watch: (progress: SyncProgress) => void): void {
  watchers.add(watch);
}
