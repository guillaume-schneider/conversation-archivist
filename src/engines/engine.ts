import { sites, type Site } from "../data/consultations";
import { pluginRegistry } from "../plugins/registry";
import { API_PROVIDERS } from "./api-providers";

/**
 * A moteur: what answers when Brinfolio asks an AI something. A fiche the person names: a site's
 * relay (the person's own accounts), a local model, an API with a key (docs/moteurs.md).
 */

export type AgentCli = "claude" | "codex" | "agy";
export const agentClis: Record<AgentCli, string> = { claude: "Claude Code", codex: "Codex CLI", agy: "Antigravity CLI" };

export type EngineKind = "relay" | "openai" | "anthropic" | "agent";

export interface Engine {
  id: string;
  /** Chosen by the person: « Opus via claude.ai », « Qwen3 4B local ». */
  name: string;
  kind: EngineKind;
  /** relay: the site written to. */
  site?: Site;
  /** openai, anthropic: where requests go (http://localhost:11434/v1, https://api.mistral.ai/v1…). */
  url?: string;
  /** agent: the local coding agent CLI invoked through the host. */
  agentCli?: AgentCli;
  /** agent: optional working directory on this machine. */
  agentCwd?: string;
  /** agent: allow edits in workspace (default false: read-only / plan mode). */
  agentWrite?: true;
  /** Empty: the engine's own default. */
  model?: string;
  /** The relay's power, an API's effort, Ollama's « think ». */
  power?: string;
  contextTokens?: number;
  /** Asks for an API key: the key itself stays on each device (engines/keys.ts), never here. */
  usesKey?: true;
  /** What the service charges, per million tokens, in its currency (most say dollars): for an estimate. */
  prices?: { input: number; output: number };
  /** No question goes once this many tokens were used this month, on this device. */
  monthlyTokens?: number;
}

/** A level of power an API takes: the word shown, the value sent. */
export interface ApiPower {
  label: string;
  detail: string;
  value: string;
}

/**
 * How hard an API's model thinks, as its request says it: OpenAI-compatible APIs and Ollama take
 * « reasoning_effort », Anthropic's « output_config.effort ». A model that does not think refuses it.
 */
export const API_POWERS: Record<"openai" | "anthropic", ApiPower[]> = {
  openai: [
    { label: "Basse", detail: "Répond vite, réfléchit peu", value: "low" },
    { label: "Moyenne", detail: "L’équilibre", value: "medium" },
    { label: "Haute", detail: "Réfléchit longuement", value: "high" }
  ],
  anthropic: [
    { label: "Basse", detail: "Répond vite, réfléchit peu", value: "low" },
    { label: "Moyenne", detail: "L’équilibre", value: "medium" },
    { label: "Haute", detail: "Réfléchit davantage", value: "high" },
    { label: "Très haute", detail: "Pour le code et les longues tâches", value: "xhigh" },
    { label: "Max", detail: "Sans compter le temps ni les jetons", value: "max" }
  ]
};

/** The levels of power this moteur takes from here: an API's or a CLI agent's; a site's are read on the site. */
export function apiPowers(engine: Engine): ApiPower[] {
  if (engine.kind === "relay") return [];
  if (engine.kind === "agent") {
    return engine.agentCli === "claude"
      ? API_POWERS.anthropic // low, medium, high, xhigh, max
      : API_POWERS.anthropic.slice(0, 4); // low, medium, high, xhigh
  }
  return API_POWERS[engine.kind];
}

/** The value to send for a level chosen by its word, if the moteur takes it. */
export function apiPower(engine: Engine, label: string | undefined): string | undefined {
  return label ? apiPowers(engine).find(each => each.label === label)?.value : undefined;
}

/** The tokens an answer took, as the API counted them: the question with what preceded it, and the reply. */
export interface TokenUsage {
  input: number;
  output: number;
}

export function validUsage(usage: unknown): usage is TokenUsage {
  const { input, output } = (usage ?? {}) as TokenUsage;
  return !!usage && typeof usage === "object" && [input, output].every(n => Number.isSafeInteger(n) && n >= 0);
}

/**
 * The engine as an answer keeps it: a copy, not a pointer, so a record synced to a browser
 * where that engine does not exist still reads.
 */
export interface EngineRef {
  id: string;
  name: string;
  kind: EngineKind;
}

export interface Capabilities {
  /** What is sent leaves this machine. */
  leavesDevice: boolean;
  /** The engine keeps the dialogue: only the new question is sent. Otherwise the whole dialogue goes each time. */
  keepsDialogue: boolean;
  /** A JSON answer can be required, not only asked for. */
  structured: boolean;
  /** Works with no window shown. */
  background: boolean;
  /** Each call is billed. */
  cost: boolean;
}

export const engineKinds: Record<EngineKind, string> = { relay: "Relais", openai: "Compatible OpenAI", anthropic: "API Anthropic", agent: "Agent CLI" };

/** Where each kind of API answers, unless the person says otherwise. */
export const defaultUrls = { openai: "https://api.openai.com/v1", anthropic: "https://api.anthropic.com/v1", local: "http://localhost:11434/v1" } as const;

/**
 * The APIs the archives page may call itself: listed in its CSP (manifest.json), which lets it
 * reach no other server. Another API is reached through the local program, given the key.
 */
export const directApis: string[] = API_PROVIDERS.map(provider => provider.origin);

export function isDirectApi(url: string | undefined): boolean {
  return directApis.includes(URL.parse(url ?? "")?.origin ?? "");
}

/** An address on this machine. */
export function isLocalUrl(url: string | undefined): boolean {
  const host = URL.parse(url ?? "")?.hostname;
  return host === "localhost" || host === "[::1]" || /^127(\.\d{1,3}){3}$/.test(host ?? "");
}

/**
 * An Ollama, by its port (11434, its own): its OpenAI-compatible API ignores the context asked
 * (num_ctx) and cuts what passes the server's, 4 096 tokens unless OLLAMA_CONTEXT_LENGTH says more.
 * It is asked by its own API (/api/chat), with the context its fiche gives. Its address without « /v1 ».
 */
export function ollamaRoot(engine: Pick<Engine, "kind" | "url" | "usesKey">): string | undefined {
  const parsed = engine.kind === "openai" && !engine.usesKey ? URL.parse(engine.url ?? "") : null;
  if (!parsed || parsed.port !== "11434") return undefined;
  return parsed.href.replace(/\/$/, "").replace(/\/v1$/, "");
}

export function capabilities(engine: Engine): Capabilities {
  if (engine.kind === "relay") return { leavesDevice: true, keepsDialogue: true, structured: false, background: false, cost: false };
  if (engine.kind === "agent") return { leavesDevice: true, keepsDialogue: false, structured: false, background: true, cost: false };
  const local = engine.kind === "openai" && isLocalUrl(engine.url);
  return { leavesDevice: !local, keepsDialogue: false, structured: true, background: true, cost: !local };
}

/** The relay engine each site gives without anything to set up, named as the site. */
export function relayEngine(site: Site): Engine {
  return { id: "relay:" + site, name: sites[site], kind: "relay", site };
}

/** Implicit engines contributed by registered EnginePlugins (empty when none is loaded). */
export function implicitEngines(): Engine[] {
  return pluginRegistry.implicitEngines();
}

export function engineRef(engine: Engine): EngineRef {
  return { id: engine.id, name: engine.name, kind: engine.kind };
}

/** Who wrote an answer: its engine, or, for an answer from before engines, its site's relay. */
type Authored = { site?: Site | undefined; engine?: EngineRef | undefined };

/** Who wrote an answer: its engine, or, for an answer from before engines, its site's relay (a valid record has one or the other). */
export function answerEngine(answer: Authored): EngineRef {
  return answer.engine ?? engineRef(relayEngine(answer.site ?? "claude"));
}

export function answerName(answer: Authored): string {
  return answerEngine(answer).name;
}

export function validEngineRef(ref: unknown): ref is EngineRef {
  if (!ref || typeof ref !== "object") return false;
  const { id, name, kind } = ref as EngineRef;
  return typeof id === "string" && /^[\w:.-]{1,128}$/.test(id) && typeof name === "string" && name.length > 0 &&
    name.length <= 120 && Object.hasOwn(engineKinds, kind);
}
