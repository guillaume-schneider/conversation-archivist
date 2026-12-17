import { connectCentral } from "./central";
import { runCentralSync } from "./central-sync";
import { syncFolder, type SyncReport } from "./folder";

let syncing: Promise<unknown> = Promise.resolve();

/**
 * Keeps the library and the central base in step, both ways, when the base is installed;
 * otherwise copies the library to the backup folder. `interactive` (a click) may ask
 * Chrome for access to that folder again; `keys` limits a central sync to those archives.
 *
 * A central sync runs in the service worker's offscreen document, where it goes on after
 * the popup or the page is closed. Here only if the service worker cannot run it.
 */
export function syncBackup(interactive: boolean, keys?: string[]): Promise<SyncReport> {
  const run = syncing.catch(() => undefined).then(async () => {
    if (!(await connectCentral())) return syncFolder(interactive);
    const reply = await chrome.runtime.sendMessage({ type: "ARCHIVIST_SYNC", ...(keys ? { keys } : {}) })
      .catch(() => undefined) as { report?: SyncReport } | undefined;
    return reply?.report ?? await runCentralSync(keys) ?? syncFolder(interactive);
  });
  syncing = run;
  return run;
}
