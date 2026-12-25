import type { RelayChoices } from "../../capture/relay";
import { agentClis, type AgentCli, type Engine, type TokenUsage } from "../../engines/engine";
import { connectHost, type HostConnection } from "../../sync/central";
import type { ChatMessage, ChatOutcome } from "./openai-session";
import type { RelayProgress } from "./relay";

/** Host version that exposes `agentDetect` and `agentChatStart`. */
export const HOST_AGENT_ENGINE = 9;
const POLL = 300;
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const SUGGESTED_MODELS: Record<AgentCli, string[]> = {
  claude: ["sonnet", "opus", "haiku"],
  codex: ["gpt-5.2-codex", "gpt-5.1-codex", "o4-mini"]
};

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
export class AgentSession {
  private model: string | undefined;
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

  async models(): Promise<RelayChoices> {
    const cli = this.engine.agentCli ?? "claude";
    const list = [...SUGGESTED_MODELS[cli]];
    if (this.model && !list.includes(this.model)) list.unshift(this.model);
    return {
      ...(this.model ? { current: this.model } : {}),
      models: list.map(label => ({ label, selected: label === this.model }))
    };
  }

  async chooseModel(label: string): Promise<string | undefined> {
    this.model = label;
    return label;
  }

  async choosePower(_label: string): Promise<string | undefined> {
    return undefined;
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
