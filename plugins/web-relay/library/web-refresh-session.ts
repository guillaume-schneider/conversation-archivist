import type { AnalyzeResult, ArchiveSummary, ExportJob, ExportOptions } from "@brinfolio/core/data/schema";
import type { CheckOutcome, InspectOutcome, RefreshOutcome, RefreshSessionHandle } from "@brinfolio/core/plugins/contracts";
import { PageReloaded, pageReloaded, pause } from "@brinfolio/core/views/library/refresh";

/**
 * Web-relay window automation for checking, updating and inspecting web conversations:
 * each conversation is opened in a background window marked with `#archivist-relay`
 * (see capture/page-visible.ts), kept alive via `archivist-beat`, and closed when done.
 */

export const RELAY_MARK = "archivist-relay";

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

export class WebRefreshSession implements RefreshSessionHandle {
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

  async check(summary: ArchiveSummary, progress: (text: string) => void): Promise<CheckOutcome> {
    if (this.stopped) return { status: "stopped" };
    return this.beating(() => this.checkNow(summary, progress));
  }

  private async checkNow(summary: ArchiveSummary, progress: (text: string) => void): Promise<CheckOutcome> {
    try {
      progress("Ouverture de la conversation…");
      const page = await this.waitForConversation(await this.open(summary.url), summary.key, progress);
      if (!page) return this.stopped ? { status: "stopped" } : { status: "failed", reason: "conversation introuvable ou connexion requise" };
      return { status: "checked", unarchived: page.unarchived ?? 0 };
    } catch (error) {
      return { status: "failed", reason: error instanceof Error ? error.message : String(error) };
    }
  }

  async refresh(summary: ArchiveSummary, progress: (text: string) => void): Promise<RefreshOutcome> {
    if (this.stopped) return { status: "stopped" };
    return this.beating(() => this.refreshNow(summary, progress));
  }

  async inspect(summary: ArchiveSummary, progress: (text: string) => void): Promise<InspectOutcome> {
    if (this.stopped) return { status: "stopped" };
    return this.beating(() => this.inspectNow(summary, progress));
  }

  private async inspectNow(summary: ArchiveSummary, progress: (text: string) => void): Promise<InspectOutcome> {
    try {
      progress("Ouverture de la conversation…");
      const tabId = await this.open(summary.url);
      const page = await this.waitForConversation(tabId, summary.key, progress);
      if (!page) return this.stopped ? { status: "stopped" } : { status: "failed", reason: "conversation introuvable ou connexion requise" };
      if (this.stopped) return { status: "stopped" };
      progress("Lecture complète sur le site…");
      let job = await this.send<ExportJob>(tabId, {
        type: "ARCHIVIST_START",
        options: { ...OPTIONS, destination: "inspect", includeImages: false, includeAttachments: false }
      });
      const deadline = Date.now() + JOB_TIMEOUT;
      while (!job.result && job.phase !== "failed") {
        if (this.stopped) return { status: "stopped" };
        if (Date.now() > deadline) return { status: "failed", reason: "vérification trop longue" };
        await pause(400);
        const next = await this.send<ExportJob | null>(tabId, { type: "ARCHIVIST_STATUS" });
        if (!next) return { status: "failed", reason: "la page a changé pendant la vérification" };
        job = next;
        if (job.phase === "collecting") progress(job.count + " messages lus…");
      }
      const captured = (job.result as { captured?: import("@brinfolio/core/data/schema").ConversationArchive } | undefined)?.captured;
      if (job.phase === "failed" || !captured) return { status: "failed", reason: job.failure ?? "échec de la lecture sur le site" };
      return { status: "captured", archive: captured };
    } catch (error) {
      return { status: "failed", reason: error instanceof Error ? error.message : String(error) };
    }
  }

  private async refreshNow(summary: ArchiveSummary, progress: (text: string) => void): Promise<RefreshOutcome> {
    try {
      progress("Ouverture…");
      const tabId = await this.open(summary.url);
      const page = await this.waitForConversation(tabId, summary.key, progress);
      if (!page) return this.stopped ? { status: "stopped" } : { status: "failed", reason: "conversation introuvable ou connexion requise" };
      if (this.stopped) return { status: "stopped" };
      return await this.inFront(() => this.update(tabId, progress));
    } catch (error) {
      return { status: "failed", reason: error instanceof Error ? error.message : String(error) };
    }
  }

  /** Brings the archive up to date from the conversation open in this tab. */
  protected async update(tabId: number, progress: (text: string) => void): Promise<RefreshOutcome> {
    try {
      progress("Lecture…");
      let job = await this.send<ExportJob>(tabId, { type: "ARCHIVIST_START", options: OPTIONS });
      const deadline = Date.now() + JOB_TIMEOUT;
      while (!job.result && job.phase !== "failed") {
        if (this.stopped) {
          await this.send(tabId, { type: "ARCHIVIST_STOP", id: job.id }).catch(() => undefined);
          return { status: "stopped" };
        }
        if (Date.now() > deadline) return { status: "failed", reason: "mise à jour trop longue" };
        await pause(400);
        const next = await this.send<ExportJob | null>(tabId, { type: "ARCHIVIST_STATUS" });
        if (!next) return { status: "failed", reason: "la page a changé pendant la mise à jour" };
        job = next;
        if (job.phase === "collecting") progress(job.count ? job.count + " messages…" : "Lecture…");
        else if (job.phase === "saving") progress("Enregistrement…");
        else if (job.phase === "stopping") progress("Arrêt…");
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
   * write a reply at that pace.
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
      if (Date.now() - this.beatTried < 500) return;
      this.beatTried = Date.now();
      try {
        const port = chrome.tabs.connect(this.tabId, { name: "archivist-beat" });
        port.onDisconnect.addListener(() => {
          void chrome.runtime.lastError;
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

  protected async inFront<T>(task: () => Promise<T>): Promise<T> {
    const windowId = this.windowId;
    let home: number | undefined;
    try {
      home = (await chrome.windows.getCurrent()).id;
      if (windowId !== undefined) await chrome.windows.update(windowId, { focused: true });
    } catch {
      // Not brought in front: the read goes on behind, as before.
    }
    try {
      return await task();
    } finally {
      if (home !== undefined && home !== windowId) await chrome.windows.update(home, { focused: true }).catch(() => undefined);
    }
  }

  /** Closes the window opened for the updates. */
  async close(): Promise<void> {
    const windowId = this.windowId;
    this.windowId = this.tabId = undefined;
    if (windowId !== undefined) await chrome.windows.remove(windowId).catch(() => undefined);
  }

  protected async open(address: string): Promise<number> {
    const url = address.includes("#") ? address : address + "#" + RELAY_MARK;
    if (this.tabId !== undefined) {
      const tab = await chrome.tabs.update(this.tabId, { url }).catch(() => undefined);
      if (tab?.id !== undefined) return tab.id;
      await this.close();
    }
    const created = await chrome.windows.create({ url, focused: false, type: "normal", width: 1440, height: 900 });
    const tab = created?.tabs?.[0];
    if (created?.id === undefined || tab?.id === undefined) throw new Error("fenêtre impossible à ouvrir");
    this.windowId = created.id;
    this.tabId = tab.id;
    return tab.id;
  }

  /** Waits until the page shows this conversation's messages; undefined past the timeout. */
  protected async waitForConversation(tabId: number, key: string, progress?: (text: string) => void): Promise<AnalyzeResult | undefined> {
    const deadline = Date.now() + PAGE_TIMEOUT;
    let seen: AnalyzeResult | undefined;
    while (Date.now() < deadline && !this.stopped) {
      await pause(seen ? 1000 : 700);
      const page = await this.send<AnalyzeResult>(tabId, { type: "ARCHIVIST_ANALYZE" }).catch(() => undefined);
      if (page?.conversationKey !== key || !page.messageCount) continue;
      if (seen?.messageCount === page.messageCount) return page;
      progress?.("Chargée (" + page.messageCount + " msg)…");
      seen = page;
    }
    return undefined;
  }

  protected async send<T>(tabId: number, message: unknown): Promise<T> {
    let reply;
    try {
      reply = await chrome.tabs.sendMessage(tabId, message);
    } catch (error) {
      if (pageReloaded(error)) throw new PageReloaded();
      throw error;
    }
    if (reply?.error) throw new Error(reply.error);
    return reply as T;
  }
}
