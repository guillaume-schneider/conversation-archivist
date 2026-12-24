import { getSummary } from "../../data/store";
import { refreshAgentSession } from "../../sync/agent-sessions";
import type { ArchiveSummary } from "../../data/schema";
import type { CheckOutcome, InspectOutcome, RefreshOutcome, RefreshSessionHandle } from "../../plugins/contracts";
import { pluginRegistry } from "../../plugins/registry";

/**
 * Core refresh orchestrator: handles native local sources (`claude-code` files, `brinfolio`
 * held conversations) directly, and delegates web-site refreshes to an active SourcePlugin
 * (such as the isolated `web-relay` plugin) without carrying any browser-window automation.
 */

export type { CheckOutcome, InspectOutcome, RefreshOutcome, RefreshSessionHandle };

/** Read from a file (a Claude Code session), not from a page: no site to open. */
const imported = (summary: ArchiveSummary) => summary.provider === "claude-code";
const IMPORTED = "session Claude Code, lue dans son fichier : « Mettre à jour » la relit";
/** Held here (docs/moteurs.md, step 4): no site, no file, nothing to bring up to date. */
export const held = (summary: Pick<ArchiveSummary, "provider">) => summary.provider === "brinfolio";
const HELD = "conversation tenue dans Brinfolio : elle n’a pas de site d’où se mettre à jour";
const NO_PLUGIN = "le plugin de relais web n’est pas actif";

export function canRefreshArchive(summary: ArchiveSummary): boolean {
  if (held(summary)) return false;
  if (imported(summary)) return true;
  return pluginRegistry.sourcePlugins().some(plugin => plugin.canRefresh?.(summary) && plugin.openRefreshSession);
}

export class RefreshSession implements RefreshSessionHandle {
  private stopped = false;
  private readonly delegates = new Map<string, RefreshSessionHandle>();

  stop(): void {
    this.stopped = true;
    for (const delegate of this.delegates.values()) delegate.stop();
  }

  private delegateFor(summary: ArchiveSummary): RefreshSessionHandle | undefined {
    const plugin = pluginRegistry.sourcePlugins().find(each => each.canRefresh?.(summary) && each.openRefreshSession);
    if (!plugin?.openRefreshSession) return undefined;
    let handle = this.delegates.get(plugin.id);
    if (!handle) {
      handle = plugin.openRefreshSession();
      if (this.stopped) handle.stop();
      this.delegates.set(plugin.id, handle);
    }
    return handle;
  }

  async check(summary: ArchiveSummary, progress: (text: string) => void): Promise<CheckOutcome> {
    if (this.stopped) return { status: "stopped" };
    if (imported(summary)) return { status: "failed", reason: IMPORTED };
    if (held(summary)) return { status: "failed", reason: HELD };
    const delegate = this.delegateFor(summary);
    if (!delegate) return { status: "failed", reason: NO_PLUGIN };
    return delegate.check(summary, progress);
  }

  async refresh(summary: ArchiveSummary, progress: (text: string) => void): Promise<RefreshOutcome> {
    if (this.stopped) return { status: "stopped" };
    if (imported(summary)) return this.rereadSession(summary, progress);
    if (held(summary)) return { status: "failed", reason: HELD };
    const delegate = this.delegateFor(summary);
    if (!delegate) return { status: "failed", reason: NO_PLUGIN };
    return delegate.refresh(summary, progress);
  }

  async inspect(summary: ArchiveSummary, progress: (text: string) => void): Promise<InspectOutcome> {
    if (this.stopped) return { status: "stopped" };
    if (imported(summary)) return { status: "failed", reason: IMPORTED };
    if (held(summary)) return { status: "failed", reason: HELD };
    const delegate = this.delegateFor(summary);
    if (!delegate) return { status: "failed", reason: NO_PLUGIN };
    return delegate.inspect(summary, progress);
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

  async close(): Promise<void> {
    const handles = [...this.delegates.values()];
    this.delegates.clear();
    await Promise.all(handles.map(handle => handle.close()));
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
  const restored = (outcome.update as { restored?: number }).restored ?? 0;
  const count = (n: number, one: string, many: string) => n ? n + " " + (n > 1 ? many : one) : "";
  const changes = [
    count(restored, "message récupéré", "messages récupérés"),
    count(added, "nouveau message", "nouveaux messages"),
    count(edited, "message modifié", "messages modifiés"),
    count(superseded, "message remplacé", "messages remplacés"),
    count(refreshed, "message recapturé (format plus complet)", "messages recapturés (format plus complet)")
  ].filter(Boolean);
  return changes.length ? "Mise à jour : " + changes.join(", ") + "." : "Déjà à jour.";
}
