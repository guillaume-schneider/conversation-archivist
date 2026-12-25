import type { RelayChoices } from "../../plugins/contracts";
import { apiPower, isDirectApi, type Engine, type TokenUsage } from "../../engines/engine";
import { engineLedger, type UsageLedger } from "../../data/engine-usage";
import { apiProviderForUrl } from "../../engines/api-providers";
import { missingKey, resolveEngineKey } from "../../engines/keys";
import { counted, refusal, saidOf, streamDeltas, type ChatMessage, type ChatOutcome } from "./openai-session";
import { toAnthropicContent, type MediaAttachment } from "../../shared/media-attachments";
import type { RelayProgress } from "./relay";

/**
 * A moteur speaking Anthropic's Messages API with the person's key (docs/moteurs.md, step 5).
 * Asked from this page, the key read from this device (engines/keys.ts); it keeps no dialogue,
 * so each question goes with the exchanges before it, like a local model.
 */

const VERSION = "2023-06-01";
/** The longest answer asked for: within what every current model can write. */
const MAX_TOKENS = 8192;

type Count = { input_tokens?: unknown; output_tokens?: unknown; cache_creation_input_tokens?: unknown; cache_read_input_tokens?: unknown };
type StreamEvent = {
  type?: string;
  message?: { model?: unknown; usage?: Count };
  delta?: { type?: string; text?: unknown; stop_reason?: unknown };
  usage?: Count;
  error?: { message?: unknown };
};

const tokens = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : 0;
/** What the question cost: its own tokens and those read from or written to the cache. */
const inputOf = (count: Count) => tokens(count.input_tokens) + tokens(count.cache_creation_input_tokens) + tokens(count.cache_read_input_tokens);

export class AnthropicSession {
  private model: string | undefined;
  /** « output_config.effort », when a power was chosen; otherwise the model's own. */
  private effort: string | undefined;
  private stopped = false;
  private abort: (() => void) | undefined;
  private busy = false;

  constructor(readonly engine: Engine, private readonly fetchImpl: typeof fetch = (...args) => fetch(...args),
    private readonly key: (id: string) => Promise<string | undefined> = () => resolveEngineKey(this.engine),
    private readonly ledger: UsageLedger = engineLedger) {
    this.model = engine.model;
  }

  readonly archive = undefined;

  get sending(): boolean {
    return this.busy;
  }

  private async headers(): Promise<Record<string, string>> {
    // The page reaches no server its CSP does not name (directApis).
    if (!isDirectApi(this.engine.url)) throw new Error("« " + this.engine.name + " » : seule l’adresse https://api.anthropic.com/v1 peut être jointe d’ici");
    const key = await this.key(this.engine.id).catch(() => undefined);
    if (!key) throw new Error(missingKey(this.engine.name, apiProviderForUrl(this.engine.url)?.label));
    // Called from an extension page: the API asks that this be said outright.
    return { "x-api-key": key, "anthropic-version": VERSION, "anthropic-dangerous-direct-browser-access": "true" };
  }

  async models(): Promise<RelayChoices> {
    const headers = await this.headers();
    let response: Response;
    try {
      response = await this.fetchImpl(this.engine.url + "/models?limit=100", { headers });
    } catch (error) {
      throw new Error(refusal(this.engine, error));
    }
    if (!response.ok) throw new Error(refusal(this.engine, undefined, response.status, await saidOf(response)));
    const data = await response.json() as { data?: { id?: unknown; display_name?: unknown }[] };
    const models = (data.data ?? []).flatMap(item => typeof item?.id === "string" && item.id
      ? [{ label: item.id, ...(typeof item.display_name === "string" && item.display_name !== item.id ? { detail: item.display_name } : {}), selected: item.id === this.model }]
      : []);
    return { ...(this.model ? { current: this.model } : {}), models };
  }

  async chooseModel(label: string): Promise<string | undefined> {
    this.model = label;
    return label;
  }

  /** How hard the model thinks (« output_config.effort »), by its word. */
  async choosePower(label: string): Promise<string | undefined> {
    const value = apiPower(this.engine, label);
    if (!value) throw new Error("Puissance « " + label + " » inconnue pour « " + this.engine.name + " »");
    this.effort = value;
    return label;
  }

  reply(text: string, progress: (step: RelayProgress) => void, history: ChatMessage[] = [], attachments: MediaAttachment[] = []): Promise<ChatOutcome> {
    return counted(this.engine, this.ledger, count => this.exchange(text, progress, history, attachments, count));
  }

  private async exchange(text: string, progress: (step: RelayProgress) => void, history: ChatMessage[], attachments: MediaAttachment[], count: (usage: TokenUsage) => void): Promise<ChatOutcome> {
    if (this.busy) return { status: "failed", reason: "un message est déjà en cours" };
    if (!this.model) return { status: "failed", reason: "Aucun modèle choisi pour « " + this.engine.name + " » : choisissez-en un dans Paramètres → Moteurs, ou dans le menu du modèle" };
    this.busy = true;
    this.stopped = false;
    let markdown = "";
    let model: string | undefined;
    // Its message_start says the question's tokens, its message_delta the reply's, as they add up.
    const usage = { input: 0, output: 0 };
    const note = (found: Count | undefined, start: boolean) => {
      if (!found) return;
      if (start || found.input_tokens !== undefined) usage.input = Math.max(usage.input, inputOf(found));
      usage.output = Math.max(usage.output, tokens(found.output_tokens));
      count({ ...usage });
    };
    try {
      await this.ledger.check(this.engine);
      progress({ phase: "sending" });
      const system = history.filter(each => each.role === "system").map(each => each.content).join("\n\n");
      const messages = [
        ...history.filter(each => each.role !== "system").map(each => ({ role: each.role, content: toAnthropicContent(each.content, each.attachments) })),
        { role: "user" as const, content: toAnthropicContent(text, attachments) }
      ];
      const headers = await this.headers();
      const controller = new AbortController();
      this.abort = () => controller.abort();
      let response: Response;
      try {
        response = await this.fetchImpl(this.engine.url + "/messages", {
          method: "POST", signal: controller.signal, headers: { "content-type": "application/json", ...headers },
          body: JSON.stringify({ model: this.model, max_tokens: MAX_TOKENS, ...(system ? { system } : {}), messages, ...(this.effort ? { output_config: { effort: this.effort } } : {}), stream: true })
        });
      } catch (error) {
        if (this.stopped) return { status: "stopped" };
        return { status: "failed", reason: refusal(this.engine, error) };
      }
      if (!response.ok || !response.body) return { status: "failed", reason: refusal(this.engine, undefined, response.status, response.ok ? "" : await saidOf(response)) };
      progress({ phase: "waiting" });
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let failed = "";
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer = streamDeltas<StreamEvent>(buffer + decoder.decode(value, { stream: true }), event => {
            if (event.type === "message_start" && typeof event.message?.model === "string") model = event.message.model;
            if (event.type === "message_start") note(event.message?.usage, true);
            if (event.type === "message_delta") note(event.usage, false);
            if (event.type === "content_block_delta" && event.delta?.type === "text_delta" && typeof event.delta.text === "string" && event.delta.text) {
              markdown += event.delta.text;
              progress({ phase: "writing", markdown, html: "" });
            }
            if (event.type === "error") failed = typeof event.error?.message === "string" ? event.error.message : "erreur de l’API";
          });
          if (failed) break;
        }
      } catch (error) {
        if (this.stopped) return { status: "stopped", ...(markdown ? { markdown } : {}) };
        return { status: "failed", reason: refusal(this.engine, error), ...(markdown ? { markdown } : {}) };
      }
      if (failed) return { status: "failed", reason: "« " + this.engine.name + " » s’est interrompu : " + failed, ...(markdown ? { markdown } : {}) };
      if (this.stopped) return { status: "stopped", ...(markdown ? { markdown } : {}) };
      if (!markdown.trim()) return { status: "failed", reason: "« " + this.engine.name + " » n’a rien répondu" };
      return { status: "done", markdown, ...(model ? { model } : {}) };
    } catch (error) {
      return { status: "failed", reason: error instanceof Error ? error.message : String(error), ...(markdown ? { markdown } : {}) };
    } finally {
      this.busy = false;
      this.abort = undefined;
    }
  }

  stop(): void {
    this.stopped = true;
    this.abort?.();
  }

  async close(): Promise<void> {
    this.stop();
  }
}
