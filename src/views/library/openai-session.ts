import type { RelayChoices } from "../../plugins/contracts";
import { apiPower, isDirectApi, ollamaRoot, type Engine, type TokenUsage } from "../../engines/engine";
import { contextSize } from "../../data/memory";
import { engineLedger, type UsageLedger } from "../../data/engine-usage";
import { apiProviderForUrl } from "../../engines/api-providers";
import { missingKey, resolveEngineKey } from "../../engines/keys";
import { connectHost, type HostConnection } from "../../sync/central";
import { toOllamaMessage, toOpenAiContent, type MediaAttachment } from "../../shared/media-attachments";
import type { RelayProgress } from "./relay";

/**
 * A moteur speaking the OpenAI-compatible API (docs/moteurs.md, step 3): Ollama, LM Studio,
 * llama.cpp, vLLM. It keeps no dialogue: each question goes with the exchanges before it. Through
 * the local program when it is there (version 4): its requests carry no Origin, which Ollama
 * refuses from an extension by default. Otherwise from this page, which Ollama accepts once
 * OLLAMA_ORIGINS lets extensions in. An API with a key (OpenAI, Mistral, OpenRouter…, step 5) is
 * asked from this page when its CSP lets it (directApis): its key is not handed to the local
 * program then. Another API can only be reached through the program (version 5), given the key.
 */

export interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
  attachments?: MediaAttachment[];
}

/** `usage`: the tokens, when the API counted them. */
export type ChatOutcome = (
  | { status: "done"; markdown: string; model?: string }
  | { status: "failed"; reason: string; markdown?: string }
  | { status: "stopped"; markdown?: string }
) & { usage?: TokenUsage };

/** Asks an API for its count when it can, then notes it (engine-usage.ts) and gives it with the outcome. */
export async function counted(engine: Engine, ledger: UsageLedger, ask: (count: (usage: TokenUsage) => void) => Promise<ChatOutcome>): Promise<ChatOutcome> {
  let usage: TokenUsage | undefined;
  const outcome = await ask(found => { usage = found; });
  if (!usage) return outcome;
  await ledger.add(engine, usage).catch(() => {});
  return { ...outcome, usage };
}

/** An OpenAI-compatible stream's count, in its last event when asked for. */
type OpenAiUsage = { prompt_tokens?: unknown; completion_tokens?: unknown };
export function openAiUsage(usage: OpenAiUsage | null | undefined): TokenUsage | undefined {
  const input = usage?.prompt_tokens, output = usage?.completion_tokens;
  return Number.isSafeInteger(input) && Number.isSafeInteger(output) ? { input: input as number, output: output as number } : undefined;
}

/** The local program's version that relays chats. */
export const HOST_CHAT = 4;
/** The local program's version that adds an API's key to what it relays. */
export const HOST_KEY = 5;
/** The local program that passes a model's power on (« reasoning_effort »). */
export const HOST_POWER = 6;
/** The local program that asks Ollama by its own API, with the context (« numCtx »). */
export const HOST_OLLAMA = 7;
const POLL = 300;

/** What an Ollama stream adds, one JSON object a line; what is left of an unfinished line. */
export function ollamaLines(buffer: string, onEvent: (event: { model?: unknown; message?: { content?: unknown }; error?: unknown }) => void): string {
  const lines = buffer.split("\n");
  const rest = lines.pop() ?? "";
  for (const line of lines) {
    if (!line.trim()) continue;
    try { onEvent(JSON.parse(line)); } catch { /* a line cut by the network is joined to the next read */ }
  }
  return rest;
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** The text an OpenAI-compatible stream adds, event by event (« data: {...} »); what is left of an unfinished line. */
export function streamDeltas<T = { model?: unknown; choices?: { delta?: { content?: unknown } }[]; usage?: OpenAiUsage | null }>(buffer: string, onEvent: (event: T) => void): string {
  const lines = buffer.split("\n");
  const rest = lines.pop() ?? "";
  for (const line of lines) {
    const data = line.trim().startsWith("data:") ? line.trim().slice(5).trim() : "";
    if (!data || data === "[DONE]") continue;
    try { onEvent(JSON.parse(data)); } catch { /* a line cut by the network is joined to the next read */ }
  }
  return rest;
}

/** Why a request from this page failed, said so that the person knows what to do. */
export function refusal(engine: Engine, error: unknown, status?: number, said = ""): string {
  const detail = said ? " : " + said.replace(/\.$/, "") : "";
  if (engine.usesKey) {
    if (status === 401 || status === 403) return "« " + engine.name + " » refuse la clé d’API (" + status + ")" + detail;
    if (status === 429) return "« " + engine.name + " » limite les demandes pour le moment (429)" + detail;
    if (status) return "« " + engine.name + " » répond " + status + detail;
    const text = error instanceof Error ? error.message : String(error);
    return /fetch|network|Failed/i.test(text) ? "« " + engine.name + " » ne répond pas à " + engine.url + " : vérifiez l’adresse et la connexion" : text;
  }
  if (status === 403) return "« " + engine.name + " » refuse les demandes de l’extension. Lancez Ollama avec OLLAMA_ORIGINS=chrome-extension://*, ou installez la base centrale, qui lui parle directement";
  if (status) return "« " + engine.name + " » répond " + status + detail;
  const text = error instanceof Error ? error.message : String(error);
  return /fetch|network|Failed/i.test(text)
    ? "« " + engine.name + " » ne répond pas à " + engine.url + " : est-il lancé ? (S’il l’est, il refuse peut-être l’extension : OLLAMA_ORIGINS=chrome-extension://*)"
    : text;
}

/** What an API says of its refusal, when it says it in JSON (« { error: { message } } »). */
export async function saidOf(response: Response): Promise<string> {
  try {
    const data = await response.json() as { error?: { message?: unknown } | string; message?: unknown };
    const said = typeof data.error === "string" ? data.error : data.error?.message ?? data.message;
    return typeof said === "string" ? said.slice(0, 300) : "";
  } catch {
    return "";
  }
}

export class OpenAiSession {
  /** A model chosen for this session, in place of the engine's own. */
  private model: string | undefined;
  /** « reasoning_effort », when a power was chosen. */
  private effort: string | undefined;
  private stopped = false;
  private abort: (() => void) | undefined;
  private busy = false;

  constructor(readonly engine: Engine, private readonly host: () => Promise<HostConnection | undefined> = connectHost,
    private readonly fetchImpl: typeof fetch = (...args) => fetch(...args),
    private readonly key: (id: string) => Promise<string | undefined> = () => resolveEngineKey(this.engine),
    private readonly ledger: UsageLedger = engineLedger) {
    this.model = engine.model;
  }

  /**
   * An API with a key is asked for its count (stream_options), except Mistral's, which refuses
   * fields it does not know and gives its count anyway; a local model is not asked.
   */
  private get countAsked(): boolean {
    return !!this.engine.usesKey && URL.parse(this.engine.url ?? "")?.host !== "api.mistral.ai";
  }

  get sending(): boolean {
    return this.busy;
  }

  /** No conversation on a site: the exchanges are kept by Brinfolio. */
  readonly archive = undefined;

  /** The key's header, for an engine that uses one. */
  private async headers(): Promise<Record<string, string>> {
    if (!this.engine.usesKey) return {};
    const key = await this.key(this.engine.id).catch(() => undefined);
    if (!key) throw new Error(missingKey(this.engine.name, apiProviderForUrl(this.engine.url)?.label));
    return { authorization: "Bearer " + key };
  }

  private async via(): Promise<HostConnection | undefined> {
    if (this.engine.usesKey && isDirectApi(this.engine.url)) return undefined;
    const host = await this.host().catch(() => undefined);
    if (this.engine.usesKey && !(host && host.version >= HOST_KEY)) {
      throw new Error("« " + this.engine.name + " » (" + (URL.parse(this.engine.url ?? "")?.host ?? this.engine.url) +
        ") ne peut être joint que par la base centrale, version " + HOST_KEY + " au moins : installez-la ou mettez-la à jour (Paramètres → Base centrale)");
    }
    return host && host.version >= HOST_CHAT ? host : undefined;
  }

  /** The key, for the local program to add: only for an API this page may not call itself. */
  private async hostKey(): Promise<{ key?: string }> {
    if (!this.engine.usesKey) return {};
    const key = await this.key(this.engine.id).catch(() => undefined);
    if (!key) throw new Error(missingKey(this.engine.name, apiProviderForUrl(this.engine.url)?.label));
    return { key };
  }

  async models(): Promise<RelayChoices> {
    const host = await this.via();
    let ids: string[];
    if (host) ids = (await host.request<{ models: string[] }>("chatModels", { url: this.engine.url, ...await this.hostKey() })).models;
    else {
      const headers = await this.headers();
      let response: Response;
      try {
        response = await this.fetchImpl(this.engine.url + "/models", { headers });
      } catch (error) {
        throw new Error(refusal(this.engine, error));
      }
      if (!response.ok) throw new Error(refusal(this.engine, undefined, response.status, await saidOf(response)));
      const data = await response.json() as { data?: { id?: unknown }[] };
      ids = (data.data ?? []).map(model => String(model?.id ?? "")).filter(Boolean);
    }
    return { ...(this.model ? { current: this.model } : {}), models: ids.map(label => ({ label, selected: label === this.model })) };
  }

  async chooseModel(label: string): Promise<string | undefined> {
    this.model = label;
    return label;
  }

  /** How hard the model thinks (« reasoning_effort »), by its word; undefined: the model's own. */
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
    this.busy = true;
    this.stopped = false;
    let markdown = "";
    let model: string | undefined;
    const write = (more: string) => {
      if (!more) return;
      markdown += more;
      progress({ phase: "writing", markdown, html: "" });
    };
    try {
      await this.ledger.check(this.engine);
      progress({ phase: "sending" });
      const rawMessages: ChatMessage[] = [...history, { role: "user", content: text, ...(attachments.length ? { attachments } : {}) }];
      // An Ollama with a model named is asked by its own API, given the context Brinfolio counts on;
      // an older local program only knows the OpenAI-compatible one, where Ollama cuts at its own.
      const ollama = this.model ? ollamaRoot(this.engine) : undefined;
      const host = await this.via();
      if (host && this.effort && host.version < HOST_POWER) {
        throw new Error("La puissance d’un modèle passe par la base centrale, version " + HOST_POWER + " au moins : mettez-la à jour (Paramètres → Base centrale), ou laissez la puissance par défaut");
      }
      const useOllamaNative = Boolean(ollama && (!host || host.version >= HOST_OLLAMA));
      const messages = useOllamaNative
        ? rawMessages.map(each => toOllamaMessage(each.role, each.content, each.attachments))
        : rawMessages.map(each => ({ role: each.role, content: toOpenAiContent(each.content, each.attachments) }));
      const body = { ...(this.model ? { model: this.model } : {}), messages };
      const numCtx = contextSize(this.engine, true);
      if (host) {
        const native = ollama && host.version >= HOST_OLLAMA ? { numCtx } : {};
        const { chat } = await host.request<{ chat: string }>("chatStart", { url: this.engine.url, ...body, ...native, ...(this.effort ? { reasoningEffort: this.effort } : {}), ...await this.hostKey(), ...(this.countAsked ? { includeUsage: true } : {}) });
        this.abort = () => void host.request("chatStop", { chat }).catch(() => {});
        progress({ phase: "waiting" });
        for (;;) {
          if (this.stopped) return { status: "stopped", ...(markdown ? { markdown } : {}) };
          const read = await host.request<{ text: string; done: boolean; model?: string; failed?: string; usage?: TokenUsage }>("chatRead", { chat });
          write(read.text.slice(markdown.length));
          model = read.model ?? model;
          if (read.usage) count(read.usage);
          if (read.failed) return { status: "failed", reason: read.failed, ...(markdown ? { markdown } : {}) };
          if (read.done) break;
          await pause(POLL);
        }
      } else {
        const headers = await this.headers();
        const controller = new AbortController();
        this.abort = () => controller.abort();
        let response: Response;
        try {
          response = ollama
            ? await this.fetchImpl(ollama + "/api/chat", {
              method: "POST", signal: controller.signal, headers: { "content-type": "application/json" },
              body: JSON.stringify({ ...body, stream: true, options: { num_ctx: numCtx }, ...(this.effort ? { think: this.effort } : {}) })
            })
            : await this.fetchImpl(this.engine.url + "/chat/completions", {
              method: "POST", signal: controller.signal, headers: { "content-type": "application/json", ...headers },
              body: JSON.stringify({ ...body, ...(this.effort ? { reasoning_effort: this.effort } : {}), stream: true, ...(this.countAsked ? { stream_options: { include_usage: true } } : {}) })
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
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            const more = buffer + decoder.decode(value, { stream: true });
            if (ollama) {
              let said = "";
              buffer = ollamaLines(more, event => {
                if (typeof event.model === "string") model = event.model;
                if (typeof event.error === "string") said = event.error;
                const delta = event.message?.content;
                if (typeof delta === "string") write(delta);
              });
              if (said) return { status: "failed", reason: "« " + this.engine.name + " » : " + said, ...(markdown ? { markdown } : {}) };
            } else buffer = streamDeltas(more, event => {
              if (typeof event.model === "string") model = event.model;
              const usage = openAiUsage(event.usage);
              if (usage) count(usage);
              const delta = event.choices?.[0]?.delta?.content;
              if (typeof delta === "string") write(delta);
            });
          }
        } catch (error) {
          if (this.stopped) return { status: "stopped", ...(markdown ? { markdown } : {}) };
          return { status: "failed", reason: refusal(this.engine, error), ...(markdown ? { markdown } : {}) };
        }
      }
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
