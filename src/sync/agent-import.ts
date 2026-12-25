import { readClaudeCodeSession } from "../capture/agents/claude-code";
import { readCodexSession } from "../capture/agents/codex";
import type { StoredArchive } from "../data/schema";
import { readArchive, saveArchive } from "../data/store";

/**
 * Agents' sessions taken in from their files: Claude Code's .jsonl, read whole each time. A
 * session already archived is replaced by its new reading only when its messages changed (it
 * went on since): what the person decided about it stays (its folder, tags, title if renamed,
 * brins, merged by saveArchive), its updatedAt moves on so the change reaches the copies.
 */

export interface SessionFile {
  name: string;
  /** Its path in what was picked, to leave subagents' sessions aside. */
  path?: string;
  text(): Promise<string>;
}

export interface SessionReport {
  imported: number;
  skipped: number;
  failures: string[];
}

/** A session file, not a subagent's (agent-*.jsonl, or in a subagents folder). */
export function isSessionFile(path: string): boolean {
  const parts = path.split(/[\\/]/).filter(Boolean);
  const name = parts[parts.length - 1] ?? "";
  return /\.jsonl$/i.test(name) && !/^agent-/i.test(name) && !parts.slice(0, -1).some(part => part.toLowerCase() === "subagents");
}

export async function importSessions(files: SessionFile[], now = () => new Date().toISOString()): Promise<SessionReport> {
  const report: SessionReport = { imported: 0, skipped: 0, failures: [] };
  for (const file of files) {
    if (!isSessionFile(file.path ?? file.name)) continue;
    try {
      const raw = await file.text();
      const stamp = now();
      const read = readClaudeCodeSession(raw, document, stamp) ?? readCodexSession(raw, document, stamp);
      if (!read) {
        report.failures.push(file.name + " — aucune question ni réponse : ce n’est pas une session Claude Code ni Codex CLI");
        continue;
      }
      const existing = await readArchive(read.key);
      if (existing && sameMessages(existing, read)) {
        report.skipped++;
        continue;
      }
      await saveArchive(existing ? keepDecisions(existing, read, now()) : { ...read, updatedAt: now() });
      report.imported++;
    } catch (error) {
      report.failures.push(file.name + " — " + (error instanceof Error ? error.message : String(error)));
    }
  }
  return report;
}

function sameMessages(a: StoredArchive, b: StoredArchive): boolean {
  return a.messages.length === b.messages.length && a.messages.every((message, index) => message.id === b.messages[index]!.id && message.markdown === b.messages[index]!.markdown);
}

/** The new reading, with what the person decided about the archive. */
function keepDecisions(existing: StoredArchive, read: StoredArchive, now: string): StoredArchive {
  const renamed = existing.conversation.providerTitle !== undefined;
  return {
    ...read,
    conversation: renamed ? { ...read.conversation, title: existing.conversation.title, providerTitle: read.conversation.title } : read.conversation,
    ...(existing.folderId ? { folderId: existing.folderId } : {}),
    ...(existing.tags?.length ? { tags: existing.tags } : {}),
    ...(existing.brins ? { brins: existing.brins } : {}),
    ...(existing.memory ? { memory: existing.memory } : {}),
    createdAt: existing.createdAt,
    updatedAt: now > existing.updatedAt ? now : new Date(Date.parse(existing.updatedAt) + 1).toISOString(),
    revisions: existing.revisions ?? []
  };
}
