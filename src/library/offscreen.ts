import { runCentralSync } from "./central-sync";

/**
 * The service worker's document for syncing with the central base: it has the DOM the
 * exporters need, and keeps going whether or not a popup or the archives page is open.
 */
chrome.runtime.onMessage.addListener((request: { type?: string; keys?: string[] }, sender, respond) => {
  if (request?.type !== "ARCHIVIST_OFFSCREEN_SYNC" || sender.id !== chrome.runtime.id) return;
  void runCentralSync(request.keys).then(
    report => respond({ report }),
    (error: unknown) => respond({ error: error instanceof Error ? error.message : String(error) })
  );
  return true;
});
