/**
 * Timers for the extension's own waits in a site's page.
 *
 * In a hidden page (the window the extension opens behind the others, once covered), the browser
 * fires timers at most once a second, so every wait of 50 ms takes a second, and a conversation
 * read in a hundred small steps takes minutes. There, and only in that window, these timers run
 * on posted messages instead, which the browser does not slow down; everywhere else they are
 * ordinary timers.
 */

/** The mark of the windows the extension opens behind the others: see capture/page-visible.ts. */
const MARK = "archivist-relay";

interface Job {
  at: number;
  run: () => void;
}

const jobs = new Set<Job>();
let channel: MessageChannel | undefined;
let pumping = false;

function behind(): boolean {
  try {
    return typeof document !== "undefined" && document.visibilityState === "hidden" && sessionStorage.getItem(MARK) === "1";
  } catch {
    return false;
  }
}

function pump(): void {
  const now = performance.now();
  for (const job of [...jobs]) {
    if (job.at > now) continue;
    jobs.delete(job);
    job.run();
  }
  if (jobs.size) channel!.port2.postMessage(0);
  else pumping = false;
}

/** Runs `run` after `ms`; returns what cancels it. */
export function later(ms: number, run: () => void): () => void {
  if (typeof MessageChannel !== "function" || !behind()) {
    const id = setTimeout(run, ms);
    return () => clearTimeout(id);
  }
  if (!channel) {
    channel = new MessageChannel();
    channel.port1.onmessage = pump;
  }
  const job = { at: performance.now() + ms, run };
  jobs.add(job);
  if (!pumping) {
    pumping = true;
    channel.port2.postMessage(0);
  }
  return () => { jobs.delete(job); };
}

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => { later(ms, resolve); });
}
