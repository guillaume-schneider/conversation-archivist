import { SCHEMA_VERSION, type ArchivedMessage, type StoredArchive } from "../../data/schema";
import { renderMarkdown } from "../../shared/markdown-render";
import { escapeHtml } from "../../shared/utils";

/**
 * A Claude Code session, read from its file (~/.claude/projects/<projet>/<session>.jsonl), as
 * an archive: what was asked, and each reply with the work done for it. A reply gathers every
 * step of the agent until the next question: its words, and each tool it called, folded, with
 * what it was given and what came back, cut when long. What the agent thought, when the file
 * holds it, is folded too. The thread is the one the session ended on: a branch left by a
 * rewind is not kept. Subagents' sessions (agent-*.jsonl) are not read.
 */

/** Cut beyond this, in a tool's input and in what it gave back. */
export const TOOL_TEXT = 2000;
const TITLE = 90;

interface Block {
  type?: string;
  text?: string;
  thinking?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
}

interface Row {
  type?: string;
  uuid?: string;
  parentUuid?: string | null;
  logicalParentUuid?: string;
  isSidechain?: boolean;
  isMeta?: boolean;
  isCompactSummary?: boolean;
  isApiErrorMessage?: boolean;
  subtype?: string;
  timestamp?: string;
  sessionId?: string;
  cwd?: string;
  gitBranch?: string;
  aiTitle?: string;
  customTitle?: string;
  summary?: string;
  message?: { id?: string; role?: string; model?: string; content?: string | Block[] };
}

export type AgentPart =
  | { kind: "text"; markdown: string }
  | { kind: "thinking"; markdown: string }
  | { kind: "tool"; id: string; name: string; input: Record<string, unknown>; output?: string; error?: boolean }
  | { kind: "compacted"; agentName?: string };

type Part = AgentPart;

interface Turn {
  id: string;
  role: "user" | "assistant";
  createdAt?: string;
  model?: string;
  parts: Part[];
  messageIds: Set<string>;
}

/** The session read from its file; undefined when it holds no question nor reply. */
export function readClaudeCodeSession(text: string, doc: Document = document, now = new Date().toISOString()): StoredArchive | undefined {
  const rows: Row[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line) as Row;
      if (row && typeof row === "object") rows.push(row);
    } catch {
      // A line cut by a session still being written: the others are read.
    }
  }
  const thread = threadOf(rows);
  const turns = turnsOf(thread);
  if (!turns.length) return undefined;
  const sessionId = (rows.find(row => typeof row.sessionId === "string" && /^[\w-]{1,80}$/.test(row.sessionId))?.sessionId) ?? undefined;
  if (!sessionId) return undefined;
  const cwd = thread.find(row => row.cwd)?.cwd;
  const branch = [...thread].reverse().find(row => row.gitBranch)?.gitBranch;

  const messages: ArchivedMessage[] = turns.map((turn, index) => {
    const markdown = turn.parts.map(part => partMarkdown(part)).filter(Boolean).join("\n\n").trim();
    const plain = turn.parts.map(part => partText(part)).filter(Boolean).join("\n\n").trim();
    return {
      id: turn.id,
      index,
      role: turn.role,
      ...(turn.createdAt ? { createdAt: turn.createdAt } : {}),
      ...(turn.model ? { model: turn.model } : {}),
      text: plain,
      markdown,
      html: turn.parts.map(part => partHtml(part, doc)).join("\n"),
      sourceRefs: [],
      attachmentRefs: [],
      artifactRefs: [],
      warnings: []
    };
  });

  const title = rows.map(row => row.customTitle).filter(Boolean).pop()
    ?? rows.map(row => row.aiTitle).filter(Boolean).pop()
    ?? rows.filter(row => row.type === "summary").map(row => row.summary).filter(Boolean).pop()
    ?? firstLine(messages.find(message => message.role === "user")?.text ?? "Session Claude Code");
  const stamps = thread.map(row => row.timestamp).filter((stamp): stamp is string => typeof stamp === "string" && !Number.isNaN(Date.parse(stamp))).sort();
  const createdAt = stamps[0] ?? now;
  const updatedAt = stamps[stamps.length - 1] ?? now;
  const project = cwd ? cwd.replace(/[\\/]+$/, "").split(/[\\/]/).pop() : undefined;
  return {
    schemaVersion: SCHEMA_VERSION,
    provider: "claude-code",
    key: "claude-code:" + sessionId,
    conversation: {
      id: sessionId,
      title: firstLine(String(title)),
      url: cwd ? fileUrl(cwd) : "",
      createdAt,
      updatedAt,
      exportedAt: now,
      ...(project ? { project } : {}),
      ...(branch && branch !== "HEAD" ? { branch } : {})
    },
    messages,
    sources: [],
    attachments: [],
    artifacts: [],
    diagnostics: {
      status: "complete", provider: "claude-code", messageCount: messages.length,
      sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: []
    },
    createdAt,
    updatedAt,
    revisions: []
  };
}

/** The rows of the thread the session ended on, from its first to its last. */
function threadOf(rows: Row[]): Row[] {
  // Every row with an id is a link of the chain (attachments too): only questions, replies and
  // compactions are kept from it.
  const linked = rows.filter(row => typeof row.uuid === "string" && !row.isSidechain);
  const byId = new Map(linked.map(row => [row.uuid!, row]));
  const leaf = [...linked].reverse().find(row => row.type === "user" || row.type === "assistant");
  if (!leaf) return [];
  const thread: Row[] = [];
  const seen = new Set<string>();
  for (let row: Row | undefined = leaf; row && !seen.has(row.uuid!); row = byId.get(row.parentUuid ?? row.logicalParentUuid ?? "")) {
    seen.add(row.uuid!);
    thread.push(row);
  }
  return thread.reverse().filter(row => row.type === "user" || row.type === "assistant" || row.type === "system");
}

/** Questions and replies: a reply holds every step until the next question. */
function turnsOf(thread: Row[]): Turn[] {
  const turns: Turn[] = [];
  const tools = new Map<string, Extract<Part, { kind: "tool" }>>();
  const reply = (row: Row): Turn => {
    const last = turns[turns.length - 1];
    if (last?.role === "assistant") return last;
    const turn: Turn = { id: row.uuid!, role: "assistant", parts: [], messageIds: new Set(), ...(row.timestamp ? { createdAt: row.timestamp } : {}) };
    turns.push(turn);
    return turn;
  };
  for (const row of thread) {
    if (row.type === "system") {
      if (row.subtype === "compact_boundary" && turns.length) reply(row).parts.push({ kind: "compacted" });
      continue;
    }
    if (row.isMeta || row.isCompactSummary) continue;
    const content = row.message?.content;
    const blocks: Block[] = typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : [];
    if (row.type === "user") {
      for (const block of blocks) {
        if (block.type !== "tool_result" || !block.tool_use_id) continue;
        const tool = tools.get(block.tool_use_id);
        if (!tool) continue;
        tool.output = resultText(block.content);
        if (block.is_error) tool.error = true;
      }
      const words = blocks.flatMap(block => {
        if (block.type === "text") return [cleanPrompt(block.text ?? "")];
        if (block.type === "image") return ["[image jointe]"];
        return [];
      }).filter(Boolean).join("\n\n").trim();
      if (words) turns.push({ id: row.uuid!, role: "user", parts: [{ kind: "text", markdown: words }], messageIds: new Set(), ...(row.timestamp ? { createdAt: row.timestamp } : {}) });
      continue;
    }
    if (row.isApiErrorMessage) continue;
    const turn = reply(row);
    if (row.message?.model && !row.message.model.startsWith("<")) turn.model = row.message.model;
    for (const block of blocks) {
      if (block.type === "text" && block.text?.trim()) turn.parts.push({ kind: "text", markdown: block.text.trim() });
      else if (block.type === "thinking" && block.thinking?.trim()) turn.parts.push({ kind: "thinking", markdown: block.thinking.trim() });
      else if (block.type === "tool_use" && block.id && block.name) {
        const tool: Extract<Part, { kind: "tool" }> = { kind: "tool", id: block.id, name: block.name, input: block.input && typeof block.input === "object" ? block.input : {} };
        tools.set(block.id, tool);
        turn.parts.push(tool);
      }
    }
  }
  return turns.filter(turn => turn.parts.some(part => part.kind !== "compacted"));
}

/** A prompt without what Claude Code adds around it: reminders, the editor's selection, a command's markup. */
export function cleanPrompt(text: string): string {
  let clean = text
    .replace(/<(system-reminder|ide_opened_file|ide_selection|ide_diagnostics|local-command-caveat)>[\s\S]*?<\/\1>/g, "")
    .replace(/<local-command-stdout>([\s\S]*?)<\/local-command-stdout>/g, (_, out: string) => out.trim() ? "```\n" + out.trim() + "\n```" : "");
  const command = /<command-name>([\s\S]*?)<\/command-name>/.exec(clean)?.[1]?.trim();
  if (command) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(clean)?.[1]?.trim();
    clean = clean.replace(/<command-(?:name|message|args)>[\s\S]*?<\/command-(?:name|message|args)>/g, "").trim();
    clean = [(command.startsWith("/") ? command : "/" + command) + (args ? " " + args : ""), clean].filter(Boolean).join("\n\n");
  }
  return clean.trim();
}

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((item: Block) => item?.type === "text" ? item.text ?? "" : item?.type === "image" ? "[image]" : item?.type === "tool_reference" ? "" : "").filter(Boolean).join("\n");
}

function firstLine(text: string): string {
  const line = text.split("\n").map(each => each.trim()).find(Boolean) ?? "Session Claude Code";
  return line.length > TITLE ? line.slice(0, TITLE - 1).trimEnd() + "…" : line;
}

function fileUrl(path: string): string {
  const slashed = path.replace(/\\/g, "/");
  return "file://" + (slashed.startsWith("/") ? "" : "/") + slashed.split("/").map(encodeURIComponent).join("/").replace(/^([A-Za-z])%3A/, "$1:");
}

function cut(text: string, max = TOOL_TEXT): string {
  const flat = text.replace(/\s+$/, "");
  return flat.length > max ? flat.slice(0, max) + `\n… (${(flat.length - max).toLocaleString("fr-FR")} caractères de plus)` : flat;
}

const str = (value: unknown) => typeof value === "string" ? value : "";

/** What the tool was asked, in a few words: the line its fold shows. */
export function toolSummary(name: string, input: Record<string, unknown>): string {
  const asked = Array.isArray(input.questions) ? str((input.questions[0] as { question?: unknown } | undefined)?.question) : "";
  const value = asked || str(input.description) || str(input.file_path) || str(input.path) || str(input.pattern) || str(input.url) || str(input.query)
    || str(input.command) || str(input.prompt) || str(input.skill) || Object.values(input).map(str).find(Boolean) || "";
  const line = value.split("\n")[0]!.trim();
  return line.length > 120 ? line.slice(0, 119) + "…" : line || (name === "TodoWrite" ? "liste de tâches" : "");
}

/** What the tool was given, as shown in its fold: the command, the change, else its fields. */
function toolInput(name: string, input: Record<string, unknown>): { text: string; language: string } {
  if (typeof input.command === "string") return { text: input.command, language: "sh" };
  if (typeof input.old_string === "string" && typeof input.new_string === "string") {
    const lines = (text: string, mark: string) => text.split("\n").map(line => mark + line).join("\n");
    return { text: (str(input.file_path) ? str(input.file_path) + "\n" : "") + lines(input.old_string, "- ") + "\n" + lines(input.new_string, "+ "), language: "diff" };
  }
  if (typeof input.content === "string") return { text: (str(input.file_path) ? str(input.file_path) + "\n\n" : "") + input.content, language: "" };
  if (name === "TodoWrite" && Array.isArray(input.todos)) {
    return { text: (input.todos as { content?: string; status?: string }[]).map(todo => (todo.status === "completed" ? "[x] " : "[ ] ") + (todo.content ?? "")).join("\n"), language: "" };
  }
  return { text: JSON.stringify(input, null, 2), language: "json" };
}

function fence(text: string, language = ""): string {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map(run => run.length));
  const ticks = "`".repeat(longest + 1);
  return ticks + language + "\n" + text + "\n" + ticks;
}

export function partMarkdown(part: Part): string {
  switch (part.kind) {
    case "text": return part.markdown;
    case "thinking": return "<details><summary>Réflexion</summary>\n\n" + part.markdown + "\n\n</details>";
    case "compacted": return `*— Contexte compacté par ${part.agentName ?? "Claude Code"} —*`;
    case "tool": {
      const input = toolInput(part.name, part.input);
      const summary = toolSummary(part.name, part.input);
      return `<details><summary>${part.name}${summary ? " : " + summary.replace(/[<>]/g, "") : ""}${part.error ? " (erreur)" : ""}</summary>\n\n`
        + fence(cut(input.text), input.language)
        + (part.output?.trim() ? "\n\n" + fence(cut(part.output)) : "")
        + "\n\n</details>";
    }
  }
}

/** The text searched and quoted: the words, and one line per tool. */
export function partText(part: Part): string {
  switch (part.kind) {
    case "text": return part.markdown;
    case "thinking": return "";
    case "compacted": return "";
    case "tool": {
      const summary = toolSummary(part.name, part.input);
      return "[" + part.name + (summary ? " : " + summary : "") + "]";
    }
  }
}

export function partHtml(part: Part, doc: Document): string {
  const markdown = (markdown: string) => {
    const box = doc.createElement("div");
    box.append(renderMarkdown(markdown, doc));
    return box.innerHTML;
  };
  switch (part.kind) {
    case "text": return markdown(part.markdown);
    case "thinking": return `<details class="agent-thinking"><summary>Réflexion</summary>${markdown(part.markdown)}</details>`;
    case "compacted": return `<p class="agent-compacted"><em>— Contexte compacté par ${escapeHtml(part.agentName ?? "Claude Code")} —</em></p>`;
    case "tool": {
      const input = toolInput(part.name, part.input);
      const summary = toolSummary(part.name, part.input);
      return `<details class="agent-tool${part.error ? " failed" : ""}" data-tool="${escapeHtml(part.name)}">`
        + `<summary><strong>${escapeHtml(part.name)}</strong>${summary ? " " + escapeHtml(summary) : ""}${part.error ? " <em>(erreur)</em>" : ""}</summary>`
        + `<pre><code${input.language ? ` class="language-${input.language}"` : ""}>${escapeHtml(cut(input.text))}</code></pre>`
        + (part.output?.trim() ? `<pre class="agent-output"><code>${escapeHtml(cut(part.output))}</code></pre>` : "")
        + `</details>`;
    }
  }
}
