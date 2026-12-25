import { getSummary } from "../../data/store";
import { refreshAgentSession } from "../../sync/agent-sessions";
import type { AnalyzeResult, ArchiveSummary, ExportJob, ExportOptions, LibraryUpdate } from "../../data/schema";

/**
 * Updates archives from the archives page: each conversation is opened in a window of its
 * own (the sites only load history in a tab that is shown), updated as the popup's
 * « Mettre à jour l’archive » does, and the window closes once the last one is done.
 */

/** Added to the address of the pages opened behind, so they behave as if seen (capture/page-visible.ts). */
export const RELAY_MARK = "archivist-relay";

export type RefreshOutcome =
  | { status: "updated"; update: LibraryUpdate }
  | { status: "failed"; reason: string }
  | { status: "stopped" };

export type CheckOutcome =
  | { status: "checked"; unarchived: number }
  | { status: "failed"; reason: string }
  | { status: "stopped" };

const OPTIONS: ExportOptions = {
  destination: "library",
  mode: "complete",
  formats: [],
  includeImages: true,
  includeAttachments: true,
  includeSources: true,
  includeArtifacts: true,
  capturePreviews: false
};
const PAGE_TIMEOUT = 45_000;
/** A beat every 40 ms: 25 frames a second for the page behind, enough for text being written. */
const BEAT = 40;
const JOB_TIMEOUT = 10 * 60_000;

/** Read from a file (a Claude Code session), not from a page: no site to open. */
const imported = (summary: ArchiveSummary) => summary.provider === "claude-code" || summary.provider === "codex";
const IMPORTED = "session Claude Code, lue dans son fichier : « Mettre à jour » la relit";
/** Held here (docs/moteurs.md, step 4): no site, no file, nothing to bring up to date. */
export const held = (summary: Pick<ArchiveSummary, "provider">) => summary.provider === "brinfolio";
const HELD = "conversation tenue dans Brinfolio : elle n’a pas de site d’où se mettre à jour";

export class RefreshSession {
  protected windowId: number | undefined;
  protected tabId: number | undefined;
  protected stopped = false;
  private beatTimer: ReturnType<typeof setInterval> | undefined;
  private beatPort: chrome.runtime.Port | undefined;
  private beatTried = 0;
  private beatUsers = 0;

  /** Stops after the current step: an update already saving is left to finish in its tab. */
  stop(): void {
    this.stopped = true;
  }

  /**
   * Only looks: opens the conversation and counts the loaded messages its archive lacks or
   * holds with another text (the newest ones, where a conversation grows). Saves nothing.
   */
  async check(summary: ArchiveSummary, progress: (text: string) => void): Promise<CheckOutcome> {
    if (this.stopped) return { status: "stopped" };
    if (imported(summary)) return { status: "failed", reason: IMPORTED };
    if (held(summary)) return { status: "failed", reason: HELD };
    return this.beating(() => this.checkNow(summary, progress));
  }

  private async checkNow(summary: ArchiveSummary, progress: (text: string) => void): Promise<CheckOutcome> {
    try {
      progress("Ouverture de la conversation…");
      const page = await this.waitForConversation(await this.open(summary.url), summary.key);
      if (!page) return this.stopped ? { status: "stopped" } : { status: "failed", reason: "conversation introuvable ou connexion requise" };
      return { status: "checked", unarchived: page.unarchived ?? 0 };
    } catch (error) {
      return { status: "failed", reason: error instanceof Error ? error.message : String(error) };
    }
  }

  async refresh(summary: ArchiveSummary, progress: (text: string) => void): Promise<RefreshOutcome> {
    if (this.stopped) return { status: "stopped" };
    if (imported(summary)) return this.rereadSession(summary, progress);
    if (held(summary)) return { status: "failed", reason: HELD };
    return this.beating(() => this.refreshNow(summary, progress));
  }

  /** A Claude Code session: read again from its file by the central base's program. */
  private async rereadSession(summary: ArchiveSummary, progress: (text: string) => void): Promise<RefreshOutcome> {
    progress("Lecture du fichier de la session…");
    const before = await getSummary(summary.key);
    const outcome = await refreshAgentSession(summary.key).catch((error: unknown) => ({ status: "failed" as const, reason: error instanceof Error ? error.message : String(error) }));
    if (outcome.status === "failed") return outcome;
    const after = (await getSummary(summary.key)) ?? summary;
    const added = Math.max(0, after.messageCount - (before?.messageCount ?? 0));
    return { status: "updated", update: { created: false, added, edited: 0, superseded: 0, imagesSaved: 0, filesSaved: 0, filesFailed: 0, summary: after } };
  }

  private async refreshNow(summary: ArchiveSummary, progress: (text: string) => void): Promise<RefreshOutcome> {
    try {
      progress("Ouverture de la conversation…");
      const tabId = await this.open(summary.url);
      const page = await this.waitForConversation(tabId, summary.key);
      if (!page) return this.stopped ? { status: "stopped" } : { status: "failed", reason: "conversation introuvable ou connexion requise" };
      if (this.stopped) return { status: "stopped" };
      return await this.update(tabId, progress);
    } catch (error) {
      return { status: "failed", reason: error instanceof Error ? error.message : String(error) };
    }
  }

  /** Brings the archive up to date from the conversation open in this tab. */
  protected async update(tabId: number, progress: (text: string) => void): Promise<RefreshOutcome> {
    try {
      progress("Mise à jour…");
      let job = await this.send<ExportJob>(tabId, { type: "ARCHIVIST_START", options: OPTIONS });
      const deadline = Date.now() + JOB_TIMEOUT;
      while (!job.result && job.phase !== "failed") {
        if (Date.now() > deadline) return { status: "failed", reason: "mise à jour trop longue" };
        await pause(400);
        const next = await this.send<ExportJob | null>(tabId, { type: "ARCHIVIST_STATUS" });
        if (!next) return { status: "failed", reason: "la page a changé pendant la mise à jour" };
        job = next;
        if (job.phase === "collecting") progress(job.count + " messages parcourus…");
      }
      if (job.phase === "failed" || !job.result?.library) return { status: "failed", reason: job.failure ?? "échec de la mise à jour" };
      return { status: "updated", update: job.result.library };
    } catch (error) {
      return { status: "failed", reason: error instanceof Error ? error.message : String(error) };
    }
  }

  /**
   * While `task` runs, beats the page behind (see capture/page-visible.ts): the browser wakes
   * the timers of a page it does not draw once a second at most, and the sites then load and
   * write a reply at that pace. A message to the page is not held back: each one runs its
   * frames and timers due. Only while something is under way, not while the window waits.
   */
  protected async beating<T>(task: () => Promise<T>): Promise<T> {
    if (this.beatUsers++ === 0) this.beatTimer = setInterval(() => this.beat(), BEAT);
    try {
      return await task();
    } finally {
      if (--this.beatUsers === 0) {
        clearInterval(this.beatTimer);
        this.beatTimer = undefined;
        this.beatPort?.disconnect();
        this.beatPort = undefined;
      }
    }
  }

  private beat(): void {
    if (this.tabId === undefined) return;
    if (!this.beatPort) {
      // Its content script comes once the page has loaded: until then, asked twice a second.
      if (Date.now() - this.beatTried < 500) return;
      this.beatTried = Date.now();
      try {
        const port = chrome.tabs.connect(this.tabId, { name: "archivist-beat" });
        port.onDisconnect.addListener(() => {
          void chrome.runtime.lastError; // a page without its script yet: tried again
          if (this.beatPort === port) this.beatPort = undefined;
        });
        this.beatPort = port;
      } catch {
        return;
      }
    }
    try {
      this.beatPort.postMessage(0);
    } catch {
      this.beatPort = undefined;
    }
  }

  /** Closes the window opened for the updates. */
  async close(): Promise<void> {
    const windowId = this.windowId;
    this.windowId = this.tabId = undefined;
    if (windowId !== undefined) await chrome.windows.remove(windowId).catch(() => undefined);
  }

  protected async open(address: string): Promise<number> {
    // The mark that lets the page know it is drawn behind: see capture/page-visible.ts.
    const url = address.includes("#") ? address : address + "#" + RELAY_MARK;
    if (this.tabId !== undefined) {
      const tab = await chrome.tabs.update(this.tabId, { url }).catch(() => undefined);
      if (tab?.id !== undefined) return tab.id;
      await this.close(); // Closed by hand meanwhile: open another.
    }
    // Not focused: it opens behind, and may stay there. Not minimized: a minimized window is
    // not drawn, and the sites then stop loading the conversation. Wide as a desktop's: narrower,
    // ChatGPT trades its model picker for a compact one holding only the effort.
    const created = await chrome.windows.create({ url, focused: false, type: "normal", width: 1440, height: 900 });
    const tab = created?.tabs?.[0];
    if (created?.id === undefined || tab?.id === undefined) throw new Error("fenêtre impossible à ouvrir");
    this.windowId = created.id;
    this.tabId = tab.id;
    return tab.id;
  }

  /** Waits until the page shows this conversation's messages; undefined past the timeout. */
  protected async waitForConversation(tabId: number, key: string): Promise<AnalyzeResult | undefined> {
    const deadline = Date.now() + PAGE_TIMEOUT;
    let seen: AnalyzeResult | undefined;
    while (Date.now() < deadline && !this.stopped) {
      await pause(seen ? 1000 : 700);
      const page = await this.send<AnalyzeResult>(tabId, { type: "ARCHIVIST_ANALYZE" }).catch(() => undefined);
      if (page?.conversationKey !== key || !page.messageCount) continue;
      // Loaded once the count holds still between two looks: the page is done rendering.
      if (seen?.messageCount === page.messageCount) return page;
      seen = page;
    }
    return undefined;
  }

  protected async send<T>(tabId: number, message: unknown): Promise<T> {
    let reply;
    try {
      reply = await chrome.tabs.sendMessage(tabId, message);
    } catch (error) {
      // Chrome's words when the page went away while asked: said as what happened.
      if (pageReloaded(error)) throw new PageReloaded();
      throw error;
    }
    if (reply?.error) throw new Error(reply.error);
    return reply as T;
  }
}

/** The site's page reloaded or went to another address while it was asked something. */
export class PageReloaded extends Error {
  constructor() {
    super("la page du site s’est rechargée pendant la lecture");
  }
}

export function pageReloaded(error: unknown): boolean {
  return error instanceof PageReloaded ||
    /message channel closed|Receiving end does not exist|message port closed|Could not establish connection/i.test(error instanceof Error ? error.message : String(error));
}

export function pause(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** One line for an archive's row once checked. */
export function checkText(outcome: CheckOutcome): string {
  if (outcome.status === "stopped") return "Vérification arrêtée.";
  if (outcome.status === "failed") return "Échec : " + outcome.reason + ".";
  const n = outcome.unarchived;
  return n ? n + (n > 1 ? " nouveaux messages" : " nouveau message") + " à archiver." : "Aucun nouveau message.";
}

/** One line for an archive's row once updated. */
export function refreshText(outcome: RefreshOutcome): string {
  if (outcome.status === "stopped") return "Mise à jour arrêtée.";
  if (outcome.status === "failed") return "Échec : " + outcome.reason + ".";
  const { added, edited, superseded, refreshed = 0 } = outcome.update;
  const count = (n: number, one: string, many: string) => n ? n + " " + (n > 1 ? many : one) : "";
  const changes = [
    count(added, "nouveau message", "nouveaux messages"),
    count(edited, "message modifié", "messages modifiés"),
    count(superseded, "message remplacé", "messages remplacés"),
    count(refreshed, "message recapturé (format plus complet)", "messages recapturés (format plus complet)")
  ].filter(Boolean);
  return changes.length ? "Mise à jour : " + changes.join(", ") + "." : "Déjà à jour.";
}
