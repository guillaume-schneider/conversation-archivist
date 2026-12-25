import { getSetting, setSetting, updateSetting } from "../data/store";
import { importSessions, type SessionReport } from "./agent-import";
import { connectHost, type HostConnection } from "./central";

/**
 * Local coding agents connected once: the central base's program lists the sessions of
 * ~/.claude/projects (Claude Code) and ~/.codex/sessions (Codex CLI) and reads them, and
 * each sync takes in the new ones and those that went on since.
 */

export type AgentKind = "claude-code" | "codex";

/** The host version that can list and read Claude Code's sessions. */
export const HOST_AGENTS = 3;
/** The host version that can also list and read Codex CLI's sessions. */
export const HOST_CODEX = 8;

const KEYS: Record<AgentKind, { setting: string; seen: string; minVersion: number; label: string }> = {
  "claude-code": { setting: "claudeCode", seen: "claudeCodeSeen", minVersion: HOST_AGENTS, label: "Claude Code" },
  codex: { setting: "codexCli", seen: "codexCliSeen", minVersion: HOST_CODEX, label: "Codex CLI" }
};

export interface AgentSession {
  /** Relative path under the agent's sessions folder. */
  path: string;
  project: string;
  /** The project's real path, as recorded by the agent; "" when no line says it. */
  cwd: string;
  /** Session id extracted from metadata when available (Codex CLI). */
  id?: string;
  size: number;
  modified: number;
}

export interface AgentPrefs {
  on: boolean;
  /** Projects not followed: a new project is followed. */
  skipped: string[];
}

export interface AgentResult extends SessionReport {
  at: string;
  /** Sessions read this time; the others had not changed. */
  read: number;
}

export async function agentPrefs(agent: AgentKind = "claude-code"): Promise<AgentPrefs> {
  const value = await getSetting<Partial<AgentPrefs>>(KEYS[agent].setting).catch(() => undefined);
  return { on: value?.on === true, skipped: Array.isArray(value?.skipped) ? value.skipped : [] };
}

export function setAgentPrefs(change: Partial<AgentPrefs>, agent: AgentKind = "claude-code"): Promise<AgentPrefs> {
  return updateSetting<AgentPrefs>(KEYS[agent].setting, value => ({ on: false, skipped: [], ...value, ...change }));
}

export function lastAgentImport(agent: AgentKind = "claude-code"): Promise<AgentResult | undefined> {
  return getSetting<AgentResult>(KEYS[agent].setting + "Last").catch(() => undefined);
}

export async function listAgentSessions(host: HostConnection, agent: AgentKind = "claude-code"): Promise<{ folder: string; sessions: AgentSession[] }> {
  return host.request<{ folder: string; sessions: AgentSession[] }>("agentSessions", agent === "claude-code" ? undefined : { agent });
}

/** A session file, read whole in parts. */
export async function readAgentSession(host: HostConnection, path: string, agent: AgentKind = "claude-code"): Promise<string> {
  const parts: Uint8Array[] = [];
  let offset = 0;
  for (;;) {
    const chunk = await host.request<{ data: string; size: number; next: number }>("agentRead", { path, offset, ...(agent === "claude-code" ? {} : { agent }) });
    parts.push(Uint8Array.from(atob(chunk.data), char => char.charCodeAt(0)));
    offset = chunk.next;
    if (offset >= chunk.size || !chunk.data) break;
  }
  return new TextDecoder().decode(await new Blob(parts as BlobPart[]).arrayBuffer());
}

const stamp = (session: AgentSession) => session.size + ":" + Math.round(session.modified);

/** Takes in the sessions given, those whose file changed unless `all`; remembers what was read. */
async function take(host: HostConnection, sessions: AgentSession[], all: boolean, agent: AgentKind, progress?: (done: number, total: number) => void): Promise<AgentResult> {
  const seenKey = KEYS[agent].seen;
  const seen = (await getSetting<Record<string, string>>(seenKey).catch(() => undefined)) ?? {};
  const waiting = all ? sessions : sessions.filter(session => seen[session.path] !== stamp(session));
  const result: AgentResult = { at: new Date().toISOString(), read: 0, imported: 0, skipped: 0, failures: [] };
  for (const session of waiting) {
    progress?.(result.read, waiting.length);
    try {
      const text = await readAgentSession(host, session.path, agent);
      const report = await importSessions([{ name: session.path.split("/").pop()!, path: session.path, text: async () => text }]);
      result.imported += report.imported;
      result.skipped += report.skipped;
      result.failures.push(...report.failures);
      // A file that is not a session is not read again either, until it changes.
      seen[session.path] = stamp(session);
    } catch (error) {
      result.failures.push(session.path + " — " + (error instanceof Error ? error.message : String(error)));
    }
    result.read++;
  }
  await updateSetting<Record<string, string>>(seenKey, value => ({ ...value, ...seen }));
  return result;
}

/** Syncs a single connected agent's sessions. */
export async function syncOneAgent(agent: AgentKind, progress?: (done: number, total: number) => void): Promise<AgentResult | undefined> {
  const prefs = await agentPrefs(agent);
  if (!prefs.on) return undefined;
  const host = await connectHost();
  if (!host || host.version < KEYS[agent].minVersion) return undefined;
  const { sessions } = await listAgentSessions(host, agent);
  const result = await take(host, sessions.filter(session => !prefs.skipped.includes(session.project)), false, agent, progress);
  await setSetting(KEYS[agent].setting + "Last", result);
  return result;
}

/**
 * At each sync: the followed projects' new and grown sessions for every connected agent
 * (Claude Code, Codex CLI). Undefined when there is nothing to do.
 */
export async function syncAgentSessions(progress?: (done: number, total: number) => void): Promise<AgentResult | undefined> {
  const results: AgentResult[] = [];
  for (const agent of ["claude-code", "codex"] as const) {
    const res = await syncOneAgent(agent, progress);
    if (res) results.push(res);
  }
  if (!results.length) return undefined;
  if (results.length === 1) return results[0];
  return {
    at: results[results.length - 1]!.at,
    read: results.reduce((sum, r) => sum + r.read, 0),
    imported: results.reduce((sum, r) => sum + r.imported, 0),
    skipped: results.reduce((sum, r) => sum + r.skipped, 0),
    failures: results.flatMap(r => r.failures)
  };
}

/** A session read again from its file (« Mettre à jour »), whether it changed or not. */
export async function refreshAgentSession(key: string): Promise<{ status: "updated" | "same" } | { status: "failed"; reason: string }> {
  const agent: AgentKind = key.startsWith("codex:") ? "codex" : "claude-code";
  const meta = KEYS[agent];
  const id = key.replace(/^(?:claude-code|codex):/, "");
  const host = await connectHost();
  if (!host) return { status: "failed", reason: `session ${meta.label} : installez la base centrale pour la relire de son fichier, ou réimportez le .jsonl` };
  if (host.version < meta.minVersion) return { status: "failed", reason: `session ${meta.label} : mettez à jour la base centrale (relancez install.ps1) pour la relire de son fichier` };
  const { sessions } = await listAgentSessions(host, agent);
  const session = agent === "codex"
    ? sessions.find(item => item.id === id || item.path.includes(id))
    : sessions.find(item => item.path.split("/").pop() === id + ".jsonl");
  if (!session) return { status: "failed", reason: `session ${meta.label} introuvable sur cet ordinateur : son fichier a été effacé ou elle vient d’ailleurs` };
  const result = await take(host, [session], true, agent);
  if (result.failures.length) return { status: "failed", reason: result.failures[0]! };
  return { status: result.imported ? "updated" : "same" };
}
