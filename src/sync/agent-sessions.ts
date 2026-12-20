import { getSetting, setSetting, updateSetting } from "../data/store";
import { importSessions, type SessionReport } from "./agent-import";
import { connectHost, type HostConnection } from "./central";

/**
 * Claude Code connected once: the central base's program lists the sessions of
 * ~/.claude/projects and reads them, and each sync takes in the new ones and those that went
 * on since. Nothing is chosen in the browser, no folder access to give.
 */

/** The host version that can list and read Claude Code's sessions. */
export const HOST_AGENTS = 3;
const SETTING = "claudeCode";
/** Size and time of each file when it was last taken in: a file unchanged is not read again. */
const SEEN = "claudeCodeSeen";

export interface AgentSession {
  /** Project folder / file name, under Claude Code's projects folder. */
  path: string;
  project: string;
  /** The project's real path, as Claude Code recorded it; "" when no line says it. */
  cwd: string;
  size: number;
  modified: number;
}

export interface AgentPrefs {
  on: boolean;
  /** Projects (Claude Code's folder names) not followed: a new project is followed. */
  skipped: string[];
}

export interface AgentResult extends SessionReport {
  at: string;
  /** Sessions read this time; the others had not changed. */
  read: number;
}

export async function agentPrefs(): Promise<AgentPrefs> {
  const value = await getSetting<Partial<AgentPrefs>>(SETTING).catch(() => undefined);
  return { on: value?.on === true, skipped: Array.isArray(value?.skipped) ? value.skipped : [] };
}

export function setAgentPrefs(change: Partial<AgentPrefs>): Promise<AgentPrefs> {
  return updateSetting<AgentPrefs>(SETTING, value => ({ on: false, skipped: [], ...value, ...change }));
}

export function lastAgentImport(): Promise<AgentResult | undefined> {
  return getSetting<AgentResult>(SETTING + "Last").catch(() => undefined);
}

export async function listAgentSessions(host: HostConnection): Promise<{ folder: string; sessions: AgentSession[] }> {
  return host.request<{ folder: string; sessions: AgentSession[] }>("agentSessions");
}

/** A session file, read whole in parts. */
export async function readAgentSession(host: HostConnection, path: string): Promise<string> {
  const parts: Uint8Array[] = [];
  let offset = 0;
  for (;;) {
    const chunk = await host.request<{ data: string; size: number; next: number }>("agentRead", { path, offset });
    parts.push(Uint8Array.from(atob(chunk.data), char => char.charCodeAt(0)));
    offset = chunk.next;
    if (offset >= chunk.size || !chunk.data) break;
  }
  return new TextDecoder().decode(await new Blob(parts as BlobPart[]).arrayBuffer());
}

const stamp = (session: AgentSession) => session.size + ":" + Math.round(session.modified);

/** Takes in the sessions given, those whose file changed unless `all`; remembers what was read. */
async function take(host: HostConnection, sessions: AgentSession[], all: boolean, progress?: (done: number, total: number) => void): Promise<AgentResult> {
  const seen = (await getSetting<Record<string, string>>(SEEN).catch(() => undefined)) ?? {};
  const waiting = all ? sessions : sessions.filter(session => seen[session.path] !== stamp(session));
  const result: AgentResult = { at: new Date().toISOString(), read: 0, imported: 0, skipped: 0, failures: [] };
  for (const session of waiting) {
    progress?.(result.read, waiting.length);
    try {
      const text = await readAgentSession(host, session.path);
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
  await updateSetting<Record<string, string>>(SEEN, value => ({ ...value, ...seen }));
  return result;
}

/**
 * At each sync, when Claude Code is connected and the program can read its sessions: the
 * followed projects' new and grown sessions. Undefined when there is nothing to do.
 */
export async function syncAgentSessions(progress?: (done: number, total: number) => void): Promise<AgentResult | undefined> {
  const prefs = await agentPrefs();
  if (!prefs.on) return undefined;
  const host = await connectHost();
  if (!host || host.version < HOST_AGENTS) return undefined;
  const { sessions } = await listAgentSessions(host);
  const result = await take(host, sessions.filter(session => !prefs.skipped.includes(session.project)), false, progress);
  await setSetting(SETTING + "Last", result);
  return result;
}

/** A session read again from its file (« Mettre à jour »), whether it changed or not. */
export async function refreshAgentSession(key: string): Promise<{ status: "updated" | "same" } | { status: "failed"; reason: string }> {
  const id = key.replace(/^claude-code:/, "");
  const host = await connectHost();
  if (!host) return { status: "failed", reason: "session Claude Code : installez la base centrale pour la relire de son fichier, ou réimportez le .jsonl" };
  if (host.version < HOST_AGENTS) return { status: "failed", reason: "session Claude Code : mettez à jour la base centrale (relancez install.ps1) pour la relire de son fichier" };
  const { sessions } = await listAgentSessions(host);
  const session = sessions.find(item => item.path.split("/").pop() === id + ".jsonl");
  if (!session) return { status: "failed", reason: "session Claude Code introuvable sur cet ordinateur : son fichier a été effacé ou elle vient d’ailleurs" };
  const result = await take(host, [session], true);
  if (result.failures.length) return { status: "failed", reason: result.failures[0]! };
  return { status: result.imported ? "updated" : "same" };
}
