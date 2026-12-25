import type { RelaySent, RelayState } from "../content/relay";
import type { ArchiveSummary } from "@brinfolio/core/data/schema";
import type { RelayChoices, RelayOutcome, RelayProgress, RelaySessionHandle, RelayTarget } from "@brinfolio/core/plugins/contracts";
import type { MediaAttachment } from "@brinfolio/core/shared/media-attachments";
import { pageReloaded, pause } from "@brinfolio/core/views/library/refresh";
import { WebRefreshSession } from "./web-refresh-session";
import { rememberChoices } from "@brinfolio/core/views/library/site-models";
import { siteHomes } from "@brinfolio/core/shared/web-providers";
import { connectionRedirect, type ConnectionResult } from "@brinfolio/core/shared/provider-connection";

export type { RelayOutcome, RelayProgress, RelayTarget };

/**
 * « Répondre » in the reader: the real conversation opens in a window behind (as for
 * « Mettre à jour »), the message goes into it, the reply is followed as it is written, and
 * the archive is brought up to date once it is done. The window stays open for the next
 * message and closes with the reader.
 */

/** Providers « Répondre » works with, and where each starts a new conversation. */
export const newConversationUrls: Partial<Record<ArchiveSummary["provider"], string>> = siteHomes;
export const relayProviders = new Set(Object.keys(newConversationUrls) as ArchiveSummary["provider"][]);

const FIRST_WORDS_TIMEOUT = 90_000;
const REPLY_TIMEOUT = 15 * 60_000;
/** A look at the page while the reply is awaited, and while it is written (the page shows it at a steady pace between). */
const POLL = 700;
const POLL_WRITING = 350;
/**
 * How long a reply must hold still, the site showing no stop button, before it is taken as done. Agents
 * such as ChatGPT write a line (« Je vais chercher… »), then work, briefly showing no stop button between
 * steps: two looks in a row are not enough to tell that pause from the end.
 */
const SETTLED = 3_000;

export class RelaySession extends WebRefreshSession implements RelaySessionHandle {
  private ready = false;
  private busy = false;

  constructor(readonly archive: RelayTarget) {
    super();
  }

  /** A session starting a new conversation on that site. */
  static fresh(provider: ArchiveSummary["provider"]): RelaySession {
    const url = newConversationUrls[provider];
    if (!url) throw new Error("Ce site ne permet pas encore d’ouvrir une conversation d’ici.");
    return new RelaySession({ url, provider });
  }

  get sending(): boolean {
    return this.busy;
  }

  /** Reads an already loaded page if possible, otherwise opens the same background relay as a reply. */
  async checkConnection(): Promise<ConnectionResult> {
    return this.exclusive(async () => {
      const read = (tabId: number) => this.send<ConnectionResult>(tabId, { type: "ARCHIVIST_RELAY_CONNECTION" }).catch(() => undefined);
      const confirmPerplexity = async (available: ConnectionResult): Promise<ConnectionResult> => {
        // The chat can be used by a guest, so the account page is read in a relay-owned tab
        // only when the composer was found but the signed-in session could not be confirmed.
        if (this.archive.provider !== "perplexity") return available;
        const accountTab = await this.open("https://www.perplexity.ai/account/details").catch(() => undefined);
        if (accountTab === undefined) return available;
        const deadline = Date.now() + 8_000;
        while (Date.now() < deadline && !this.stopped) {
          const tab = await chrome.tabs.get(accountTab).catch(() => undefined);
          if (!tab) return available;
          const redirected = tab.url && connectionRedirect(tab.url);
          if (redirected) return redirected;
          const result = await read(accountTab);
          if (result?.status === "login" || result?.status === "verification") return result;
          if (result?.account || result?.status === "connected") {
            return { status: "connected", detail: "Compte Perplexity reconnu dans ses paramètres et zone de saisie disponible.", ready: true, account: true };
          }
          await pause(700);
        }
        return available;
      };
      // Existing user tabs are only read; their URL, focus and lifetime stay under the user's control.
      const origin = new URL(this.archive.url).origin;
      const existing = await chrome.tabs.query?.({ url: origin + "/*", status: "complete" }).catch(() => []) ?? [];
      let readyInExisting: ConnectionResult | undefined;
      for (const tab of existing) {
        if (tab.id === undefined || tab.discarded) continue;
        const result = await read(tab.id);
        if (result?.status === "connected") return result;
        if (result?.status === "unknown" && result.ready === true) readyInExisting = result;
      }
      if (readyInExisting && this.archive.provider === "perplexity") return confirmPerplexity(readyInExisting);
      const tabId = await this.open(this.archive.url);
      const deadline = Date.now() + 20_000;
      let last: ConnectionResult | undefined;
      let composerSince: number | undefined;
      while (Date.now() < deadline && !this.stopped) {
        const tab = await chrome.tabs.get(tabId).catch(() => undefined);
        if (!tab) return { status: "unavailable", detail: "La fenêtre de vérification a été fermée." };
        const redirect = tab.url && connectionRedirect(tab.url);
        if (redirect) return redirect;
        const result = await read(tabId);
        if (result?.status === "connected" || result?.status === "login" || result?.status === "verification") return result;
        // A usable composer without an account marker is already an answer. Give late account
        // controls a short chance to appear, instead of waiting for the full page-load timeout.
        if (result?.status === "unknown" && result.ready !== false) {
          composerSince ??= Date.now();
          if (Date.now() - composerSince >= 2_000) return confirmPerplexity(result);
        } else composerSince = undefined;
        if (result) last = result;
        await pause(700);
      }
      if (last?.status === "unknown" && last.ready === true) return confirmPerplexity(last);
      return readyInExisting ?? last ?? { status: "unavailable", detail: "Le relais n’a pas pu lire la page du site." };
    });
  }

  async reply(text: string, progress: (step: RelayProgress) => void, _history?: unknown, attachments?: MediaAttachment[]): Promise<RelayOutcome> {
    if (this.busy) return { status: "failed", reason: "un message est déjà en cours" };
    return this.beating(() => this.replyNow(text, progress, attachments));
  }

  private async replyNow(text: string, progress: (step: RelayProgress) => void, attachments?: MediaAttachment[]): Promise<RelayOutcome> {
    this.busy = true;
    this.stopped = false;
    let markdown: string | undefined;
    let messageId: string | undefined;
    try {
      const tabId = await this.connect(progress);
      if (tabId === undefined) return this.stopped ? { status: "stopped" } : { status: "failed", reason: "conversation introuvable ou connexion requise" };
      progress({ phase: "sending" });
      const freshPartialThread = ["gemini", "deepseek"].includes(this.archive.provider) && !this.archive.key;
      const { before } = await this.send<RelaySent>(tabId, {
        type: "ARCHIVIST_RELAY_SEND",
        text,
        ...(attachments?.length ? { attachments } : {})
      });
      progress({ phase: "waiting" });
      const started = Date.now();
      let previous: string | undefined;
      let quiet: number | undefined;
      for (;;) {
        await pause(markdown === undefined ? POLL : POLL_WRITING);
        if (this.stopped) return { status: "stopped", ...(markdown ? { markdown } : {}) };
        const state = await this.send<RelayState>(tabId, { type: "ARCHIVIST_RELAY_STATE" });
        if (!this.archive.key && state.conversationKey) {
          // A new conversation got its address: the next messages go there, even after a failure.
          this.archive.key = state.conversationKey;
          this.archive.url = state.url;
        }
        // On a fresh Gemini page the response may be readable before the query is.
        const replyOnly = freshPartialThread && before === 0 && !!state.conversationKey && state.messageCount === 1;
        const answered = (state.messageCount >= before + 2 || replyOnly) && state.last?.role === "assistant";
        if (!answered) {
          // A site still thinking (its stop button showing) is waited for, as long as a reply may take.
          if (state.streaming && Date.now() - started < REPLY_TIMEOUT) continue;
          if (Date.now() - started > FIRST_WORDS_TIMEOUT) return { status: "failed", reason:
            state.last?.role === "user" ? "Question visible, réponse non détectée. Vérifiez la conversation sur le site." :
            "Envoi non confirmé. Vérifiez le site avant de réessayer." };
          continue;
        }
        markdown = state.last!.markdown;
        messageId = state.last!.id;
        progress({ phase: "writing", markdown, html: state.last!.html });
        // Done once the site stops writing and the text has held still for a while.
        if (state.streaming || markdown !== previous || !markdown.trim()) quiet = undefined;
        else if (Date.now() - (quiet ??= Date.now()) >= SETTLED) break;
        previous = markdown;
        if (Date.now() - started > REPLY_TIMEOUT) return { status: "failed", reason: "réponse trop longue à venir", markdown };
      }
      progress({ phase: "saving" });
      const update = await this.update(tabId, () => {});
      if (update.status === "updated") {
        this.archive.key = update.update.summary.key;
        this.archive.url = update.update.summary.url;
      }
      return { status: "done", markdown, update, ...(messageId ? { messageId } : {}) };
    } catch (error) {
      this.ready = false;
      return { status: "failed", reason: error instanceof Error ? error.message : String(error), ...(markdown ? { markdown } : {}) };
    } finally {
      this.busy = false;
    }
  }

  /** The models the site offers, its window opened if need be. */
  async models(progress: (step: RelayProgress) => void = () => {}): Promise<RelayChoices> {
    return this.exclusive(async () => {
      const tabId = await this.connect(progress);
      if (tabId === undefined) throw new Error(this.stopped ? "arrêté" : "conversation introuvable ou connexion requise");
      // A page that reloads as it opens (ChatGPT's new conversation) is read once more: a read changes nothing.
      const read = () => this.send<RelayChoices>(tabId, { type: "ARCHIVIST_RELAY_MODELS" });
      const choices = await read().catch(async error => {
        if (!pageReloaded(error)) throw error;
        await pause(2000);
        return read();
      });
      rememberChoices(this.archive.provider, choices);
      return choices;
    });
  }

  /** Sets how hard the model thinks, as the site lets you; resolves to the level it then shows. */
  async choosePower(label: string, index: number): Promise<string | undefined> {
    return this.exclusive(async () => {
      const tabId = await this.connect(() => {});
      if (tabId === undefined) throw new Error("conversation introuvable ou connexion requise");
      const { current } = await this.send<{ current: string | null }>(tabId, { type: "ARCHIVIST_RELAY_POWER", label, index });
      return current ?? undefined;
    });
  }

  /** Picks a model on the site; resolves to the one it then shows. */
  async chooseModel(label: string): Promise<string | undefined> {
    return this.exclusive(async () => {
      const tabId = await this.connect(() => {});
      if (tabId === undefined) throw new Error("conversation introuvable ou connexion requise");
      const { current } = await this.send<{ current: string | null }>(tabId, { type: "ARCHIVIST_RELAY_MODEL", label });
      return current ?? undefined;
    });
  }

  /**
   * « Diagnostiquer le site »: what the extension finds in the site's page, as text. Opens the
   * window if need be, and goes on even if the page never gets ready: that is when it is wanted.
   */
  async diagnose(progress: (step: RelayProgress) => void = () => {}): Promise<string> {
    return this.exclusive(async () => {
      let tabId = this.tabId !== undefined && await chrome.tabs.get(this.tabId).catch(() => undefined) ? this.tabId : undefined;
      if (tabId === undefined) {
        progress({ phase: "opening" });
        tabId = await this.open(this.archive.url);
      }
      // Its content script answers once the page has loaded; the composer is waited for a while.
      const deadline = Date.now() + 20_000;
      while (Date.now() < deadline && !this.stopped) {
        const state = await this.send<RelayState>(tabId, { type: "ARCHIVIST_RELAY_STATE" }).catch(() => undefined);
        if (state?.ready) break;
        await pause(700);
      }
      if (this.stopped) throw new Error("arrêté");
      const { report } = await this.send<{ report: string }>(tabId, { type: "ARCHIVIST_RELAY_DIAGNOSE" });
      return report;
    });
  }

  /** One thing at a time in the site's page: a message, or its model menu. */
  private async exclusive<T>(task: () => Promise<T>): Promise<T> {
    if (this.busy) throw new Error("un message est en cours");
    this.busy = true;
    this.stopped = false;
    try {
      return await this.beating(task);
    } finally {
      this.busy = false;
    }
  }

  /** Brings the window forward: for what only the site can do (sign in, a check, a file). */
  async show(): Promise<boolean> {
    if (this.windowId === undefined) return false;
    return chrome.windows.update(this.windowId, { focused: true, state: "normal" }).then(() => true, () => false);
  }

  /** Ends the session: stops following a reply and closes the window. */
  async end(): Promise<void> {
    this.stopped = true;
    this.ready = false;
    await this.close();
  }

  /** The tab with the conversation, opened on the first message. */
  private async connect(progress: (step: RelayProgress) => void): Promise<number | undefined> {
    if (this.ready && this.tabId !== undefined) {
      const tab = await chrome.tabs.get(this.tabId).catch(() => undefined);
      if (tab) return this.tabId;
      this.ready = false; // Closed by hand: open it again.
    }
    progress({ phase: "opening" });
    const tabId = await this.open(this.archive.url);
    this.ready = this.archive.key
      ? await this.waitForConversation(tabId, this.archive.key) !== undefined
      : await this.waitForComposer(tabId);
    return this.ready ? tabId : undefined;
  }

  /** A new conversation's page is ready once its composer is there. */
  private async waitForComposer(tabId: number): Promise<boolean> {
    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline && !this.stopped) {
      await pause(700);
      const state = await this.send<RelayState>(tabId, { type: "ARCHIVIST_RELAY_STATE" }).catch(() => undefined);
      if (state?.ready) return true;
    }
    return false;
  }
}
