import { baseInUse, remoteBase } from "./base";
import { runCentralSync } from "./central-sync";
import { syncFolder, type SyncReport } from "./folder";
import { driveToken } from "./gdrive";
import { syncPrefs } from "./sync-settings";

let syncing: Promise<unknown> = Promise.resolve();

/**
 * Keeps the library and the central base in step, both ways, when the base is installed;
 * otherwise copies the library to the backup folder. `interactive` (a click) may ask
 * Chrome for access to that folder again; `keys` limits a central sync to those archives.
 * Not interactive, it does nothing while automatic syncing is off.
 *
 * A central sync runs in the service worker's offscreen document, where it goes on after
 * the popup or the page is closed. Here only if the service worker cannot run it.
 */
export function syncBackup(interactive: boolean, keys?: string[]): Promise<SyncReport> {
  const run = syncing.catch(() => undefined).then(async () => {
    // Without a click, only when the person leaves syncing on.
    if (!interactive && !(await syncPrefs()).auto) return { done: false, written: 0, removed: 0, failures: [] };
    if (!(await baseInUse())) return syncFolder(interactive);
    // A click may open Google's window: the service worker can only sign in silently.
    if (interactive && await remoteBase() === "gdrive") await driveToken().catch(() => driveToken("interactive"));
    const sync = async () => {
      const reply = (typeof chrome !== "undefined" && chrome.runtime?.sendMessage
        ? await chrome.runtime.sendMessage({ type: "ARCHIVIST_SYNC", ...(keys ? { keys } : {}) }).catch(() => undefined)
        : undefined) as { report?: SyncReport } | undefined;
      return reply?.report ?? await runCentralSync(keys) ?? syncFolder(interactive);
    };
    const report = await sync();
    // Google ended the sign-in during the pass: on a click, its window, then the pass again.
    if (interactive && report.failures.some(item => /connexion à refaire/.test(item)) && await remoteBase() === "gdrive") {
      await driveToken("interactive");
      return sync();
    }
    return report;
  });
  syncing = run;
  return run;
}
