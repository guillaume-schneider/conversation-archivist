import type { RelayChoices } from "../../plugins/contracts";
import { API_POWERS, agentClis, apiPower, apiPowers, type AgentCli, type ApiPower, type Engine, type TokenUsage } from "../../engines/engine";
import { connectHost, type HostConnection } from "../../sync/central";
import type { ChatMessage, ChatOutcome } from "./openai-session";
import type { RelayProgress } from "./relay";

/** Host version that exposes `agentDetect` and `agentChatStart`. */
export const HOST_AGENT_ENGINE = 9;
const POLL = 300;
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const SUGGESTED_MODELS: Record<AgentCli, { label: string; detail: string; match: RegExp }[]> = {
  claude: [
    { label: "Sonnet", detail: "Rapide et polyvalent", match: /sonnet/i },
    { label: "Opus", detail: "Raisonnement approfondi", match: /opus/i },
    { label: "Haiku", detail: "Ultra-rapide et léger", match: /haiku/i },
    { label: "Fable", detail: "Alias Claude Code", match: /fable/i }
  ],
  codex: [
    { label: "GPT-5.2 Codex", detail: "Modèle de code principal", match: /gpt-5\.2-codex/i },
    { label: "GPT-5.1 Codex", detail: "Rapide et fiable", match: /gpt-5\.1-codex/i },
    { label: "o4-mini", detail: "Léger et économique", match: /o4-mini/i }
  ],
  agy: [
    { label: "Gemini Neon", detail: "Raisonnement avancé (Pro / Ultra / Team)", match: /neon/i },
    { label: "Gemini Helium", detail: "Rapide et efficace (tous forfaits)", match: /helium/i },
    { label: "Gemini Carbon", detail: "Modèle frontier (Pro / Ultra / Team)", match: /carbon/i },
    { label: "Gemini Hydrogen", detail: "Polyvalent (tous forfaits)", match: /hydrogen/i },
    { label: "Orchestrator", detail: "Planificateur + exécuteur rapide", match: /orchestrator/i }
  ]
};

const KNOWN_KEY = (cli: AgentCli) => "archivist.agent.models." + cli;
const CATALOG_KEY = (cli: AgentCli) => "archivist.agent.catalog." + cli;
const CATALOG_TTL_MS = 5 * 60_000;

interface CachedCatalog {
  discovered: string[];
  authoritative: boolean;
  efforts?: Record<string, string[]>;
  fetchedAt: number;
}

const catalogMemory = new Map<AgentCli, CachedCatalog>();
const catalogInflight = new Map<AgentCli, Promise<CachedCatalog>>();

function cleanEffortsMap(raw: unknown): Record<string, string[]> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, string[]> = {};
  let any = false;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (Array.isArray(v)) {
      out[k] = v.filter((item): item is string => typeof item === "string" && !!item);
      any = true;
    }
  }
  return any ? out : undefined;
}

function readStoredCatalog(cli: AgentCli): CachedCatalog | undefined {
  const mem = catalogMemory.get(cli);
  if (mem) return mem;
  try {
    const raw = localStorage.getItem(CATALOG_KEY(cli));
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Partial<CachedCatalog>;
    if (!Array.isArray(parsed.discovered) || typeof parsed.fetchedAt !== "number") return undefined;
    const efforts = cleanEffortsMap(parsed.efforts);
    const entry: CachedCatalog = {
      discovered: parsed.discovered.filter((m): m is string => typeof m === "string" && !!m),
      authoritative: parsed.authoritative === true,
      ...(efforts ? { efforts } : {}),
      fetchedAt: parsed.fetchedAt
    };
    catalogMemory.set(cli, entry);
    return entry;
  } catch {
    return undefined;
  }
}

function writeStoredCatalog(cli: AgentCli, entry: CachedCatalog): void {
  catalogMemory.set(cli, entry);
  try {
    localStorage.setItem(CATALOG_KEY(cli), JSON.stringify(entry));
  } catch {}
}

function buildModelChoices(cli: AgentCli, discovered: string[], authoritative: boolean, currentModel?: string): RelayChoices {
  const known = [...new Set([...discovered, ...readRememberedModels(cli)])];
  const list: { label: string; detail: string }[] = [];
  if (authoritative && discovered.length > 0) {
    for (const id of discovered) {
      list.push({ label: formatDetectedLabel(id), detail: "Disponible sur votre compte" });
    }
  } else {
    const consumed = new Set<string>();
    for (const item of SUGGESTED_MODELS[cli]) {
      const latest = known.find(id => item.match.test(id));
      if (latest) {
        consumed.add(latest);
        list.push({ label: formatDetectedLabel(latest), detail: item.detail });
      } else {
        list.push({ label: item.label, detail: item.detail });
      }
    }
    for (const id of known) {
      if (consumed.has(id)) continue;
      const nice = formatDetectedLabel(id);
      if (!list.some(item => item.label.toLowerCase() === nice.toLowerCase())) {
        list.push({ label: nice, detail: "Autre version détectée" });
      }
    }
  }
  if (currentModel && !list.some(item => item.label.toLowerCase() === currentModel.toLowerCase())) {
    list.unshift({ label: currentModel, detail: "Modèle personnalisé" });
  }
  return {
    ...(currentModel ? { current: currentModel } : {}),
    models: list.map(item => ({
      label: item.label,
      detail: item.detail,
      selected: item.label.toLowerCase() === (currentModel ?? "").toLowerCase()
    }))
  };
}

/**
 * Returns the exact reasoning effort levels supported by `model` on `cli` when known from the
 * live CLI catalog (e.g. `agy models`). Returns `undefined` to fall back to the CLI's defaults.
 */
export function availableAgentPowers(cli: AgentCli, model: string | undefined): ApiPower[] | undefined {
  const entry = readStoredCatalog(cli);
  if (!entry?.efforts) return undefined;
  const lookup = (model ?? "").trim().toLowerCase();
  if (!lookup) {
    // No specific model picked yet: union of all efforts available across this CLI's models.
    const union = new Set<string>();
    for (const levels of Object.values(entry.efforts)) {
      for (const level of levels) union.add(level.toLowerCase());
    }
    return union.size ? API_POWERS.anthropic.filter(p => union.has(p.value)) : undefined;
  }
  const matchKey = Object.keys(entry.efforts).find(k => k.toLowerCase() === lookup);
  if (!matchKey) return undefined;
  const allowed = new Set(entry.efforts[matchKey]!.map(v => v.toLowerCase()));
  return API_POWERS.anthropic.filter(p => allowed.has(p.value));
}

/** Synchronous cache lookup for instant 0 ms UI rendering in pickers and engine forms. */
export function peekAgentModels(cli: AgentCli, currentModel?: string): { choices: RelayChoices; stale: boolean } | undefined {
  const entry = readStoredCatalog(cli);
  if (!entry) return undefined;
  return {
    choices: buildModelChoices(cli, entry.discovered, entry.authoritative, currentModel),
    stale: Date.now() - entry.fetchedAt >= CATALOG_TTL_MS || (cli === "agy" && !entry.efforts)
  };
}

/** Loads models for a CLI agent with 5-minute in-memory + localStorage caching and request deduplication. */
export async function loadAgentModels(
  cli: AgentCli,
  { force = false, currentModel, hostFn = connectHost }: { force?: boolean; currentModel?: string; hostFn?: () => Promise<HostConnection | undefined> } = {}
): Promise<RelayChoices> {
  const useCache = hostFn === connectHost;
  if (useCache && !force) {
    const cached = readStoredCatalog(cli);
    if (cached && Date.now() - cached.fetchedAt < CATALOG_TTL_MS && (cli !== "agy" || !!cached.efforts)) {
      return buildModelChoices(cli, cached.discovered, cached.authoritative, currentModel);
    }
  }
  const fetchCatalog = async (): Promise<CachedCatalog> => {
    let discovered: string[] = [];
    let authoritative = false;
    let efforts: Record<string, string[]> | undefined;
    const host = await hostFn().catch(() => undefined);
    if (host && host.version >= HOST_AGENT_ENGINE) {
      const reply = await host.request<{ models?: string[]; authoritative?: boolean; efforts?: Record<string, string[]> }>("agentModels", { cli }).catch(() => undefined);
      if (Array.isArray(reply?.models)) {
        discovered = reply.models.filter((m): m is string => typeof m === "string" && !!m);
        authoritative = reply?.authoritative === true && discovered.length > 0;
        efforts = cleanEffortsMap(reply?.efforts);
      }
    }
    const entry: CachedCatalog = {
      discovered,
      authoritative,
      ...(efforts ? { efforts } : {}),
      fetchedAt: Date.now()
    };
    if (useCache && (discovered.length > 0 || !readStoredCatalog(cli))) {
      writeStoredCatalog(cli, entry);
    }
    return entry;
  };
  if (!useCache) {
    const entry = await fetchCatalog();
    return buildModelChoices(cli, entry.discovered, entry.authoritative, currentModel);
  }
  let job = !force ? catalogInflight.get(cli) : undefined;
  if (!job) {
    job = fetchCatalog().finally(() => { catalogInflight.delete(cli); });
    catalogInflight.set(cli, job);
  }
  const entry = await job;
  return buildModelChoices(cli, entry.discovered, entry.authoritative, currentModel);
}

function readRememberedModels(cli: AgentCli): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(KNOWN_KEY(cli)) ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((m): m is string => typeof m === "string" && !!m) : [];
  } catch {
    return [];
  }
}

function rememberAgentModel(cli: AgentCli, model: string | undefined): void {
  if (!model || model.startsWith("<")) return;
  try {
    const next = [model, ...readRememberedModels(cli).filter(each => each !== model)].slice(0, 20);
    localStorage.setItem(KNOWN_KEY(cli), JSON.stringify(next));
  } catch {}
}

export interface DetectedAgent {
  cli: AgentCli;
  available: boolean;
  path?: string;
}

/** Asks the local host which coding agent CLIs (`claude`, `codex`) are installed on PATH. */
export async function detectInstalledAgents(hostFn: () => Promise<HostConnection | undefined> = connectHost): Promise<DetectedAgent[] | undefined> {
  const host = await hostFn().catch(() => undefined);
  if (!host || host.version < HOST_AGENT_ENGINE) return undefined;
  const reply = await host.request<{ agents?: DetectedAgent[] }>("agentDetect").catch(() => undefined);
  return Array.isArray(reply?.agents) ? reply.agents : undefined;
}

/**
 * EngineSession backed by a local coding agent CLI (`claude` or `codex`), executed through
 * `host/archivist-host.mjs` (both in the Chrome extension and in the standalone local web app).
 */
function formatDetectedLabel(id: string): string {
  const claude = /^claude-(sonnet|opus|haiku|fable)-(\d+)-(\d+)(?:-\d+)?$/i.exec(id);
  if (claude) return `${claude[1]![0]!.toUpperCase()}${claude[1]!.slice(1).toLowerCase()} ${claude[2]}.${claude[3]}`;
  const gemini = /^gemini-(\d+(?:\.\d+)?)-(pro|flash|ultra)(?:-(.+))?$/i.exec(id);
  if (gemini) return `Gemini ${gemini[1]} ${gemini[2]![0]!.toUpperCase()}${gemini[2]!.slice(1).toLowerCase()}${gemini[3] ? " " + gemini[3] : ""}`;
  return id;
}

export class AgentSession {
  private model: string | undefined;
  private effort: string | undefined;
  private stopped = false;
  private abort: (() => void) | undefined;
  private busy = false;

  readonly archive = undefined;

  constructor(
    readonly engine: Engine,
    private readonly host: () => Promise<HostConnection | undefined> = connectHost
  ) {
    this.model = engine.model;
  }

  get sending(): boolean {
    return this.busy;
  }

  async models(options?: { force?: boolean }): Promise<RelayChoices> {
    const cli = this.engine.agentCli ?? "claude";
    const choices = await loadAgentModels(cli, {
      ...(options?.force ? { force: true } : {}),
      ...(this.model ? { currentModel: this.model } : {}),
      hostFn: this.host
    });
    const levels = availableAgentPowers(cli, this.model) ?? apiPowers(this.engine);
    return levels.length
      ? { ...choices, power: { levels: levels.map(p => ({ label: p.label, detail: p.detail, selected: p.value === this.effort })) } }
      : choices;
  }

  async chooseModel(label: string): Promise<string | undefined> {
    this.model = label;
    return label;
  }

  async choosePower(label: string): Promise<string | undefined> {
    const value = apiPower(this.engine, label);
    if (!value) throw new Error("Puissance « " + label + " » inconnue pour « " + this.engine.name + " »");
    this.effort = value;
    return label;
  }

  async reply(text: string, progress: (step: RelayProgress) => void, history: ChatMessage[] = []): Promise<ChatOutcome> {
    if (this.busy) return { status: "failed", reason: "un message est déjà en cours" };
    const cli = this.engine.agentCli;
    if (!cli) return { status: "failed", reason: "Aucun agent CLI configuré sur ce moteur." };
    this.busy = true;
    this.stopped = false;
    let markdown = "";
    let model: string | undefined;
    let usage: TokenUsage | undefined;
    const write = (more: string) => {
      if (!more) return;
      markdown += more;
      progress({ phase: "writing", markdown, html: "" });
    };
    try {
      const host = await this.host().catch(() => undefined);
      if (!host) {
        return {
          status: "failed",
          reason: `« ${this.engine.name} » (${agentClis[cli]}) nécessite la base centrale ou l’application locale (npm run app).`
        };
      }
      if (host.version < HOST_AGENT_ENGINE) {
        return {
          status: "failed",
          reason: `« ${this.engine.name} » nécessite la base centrale version ${HOST_AGENT_ENGINE} au moins : relancez host\\install.ps1 ou utilisez l’application locale.`
        };
      }
      progress({ phase: "sending" });
      const messages = [...history, { role: "user" as const, content: text }];
      const { chat } = await host.request<{ chat: string }>("agentChatStart", {
        cli,
        messages,
        ...(this.model ? { model: this.model } : {}),
        ...(this.effort ? { effort: this.effort } : {}),
        ...(this.engine.agentCwd ? { cwd: this.engine.agentCwd } : {}),
        ...(this.engine.agentWrite ? { write: true } : {})
      });
      this.abort = () => void host.request("chatStop", { chat }).catch(() => {});
      progress({ phase: "waiting" });
      for (;;) {
        if (this.stopped) return { status: "stopped", ...(markdown ? { markdown } : {}) };
        const read = await host.request<{ text: string; done: boolean; model?: string; failed?: string; usage?: TokenUsage }>("chatRead", { chat });
        write(read.text.slice(markdown.length));
        model = read.model ?? model;
        if (read.usage) usage = read.usage;
        if (read.failed) return { status: "failed", reason: read.failed, ...(markdown ? { markdown } : {}), ...(usage ? { usage } : {}) };
        if (read.done) break;
        await pause(POLL);
      }
      if (this.stopped) return { status: "stopped", ...(markdown ? { markdown } : {}) };
      if (!markdown.trim()) return { status: "failed", reason: `« ${this.engine.name} » a répondu vide.` };
      const finalModel = model ?? this.model;
      if (model) rememberAgentModel(cli, model);
      return { status: "done", markdown, ...(finalModel ? { model: finalModel } : {}), ...(usage ? { usage } : {}) };
    } catch (error) {
      if (this.stopped) return { status: "stopped", ...(markdown ? { markdown } : {}) };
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
