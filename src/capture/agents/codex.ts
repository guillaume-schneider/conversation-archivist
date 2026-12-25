import { SCHEMA_VERSION, type ArchivedMessage, type StoredArchive } from "../../data/schema";
import { partHtml, partMarkdown, partText, type AgentPart } from "./claude-code";

/**
 * A Codex CLI session, read from its file (~/.codex/sessions/<year>/<month>/<day>/rollout-*.jsonl),
 * as an archive: what was asked, and each reply with the work done for it.
 *
 * Supports both modern rollout records (`session_meta`, `response_item`, `event_msg`, `turn_context`)
 * and legacy top-level message/session records. Developer/system instructions and injected
 * environment/AGENTS.md preambles are skipped so only the person's questions and Codex's work remain.
 */

const TITLE = 90;

interface ContentBlock {
  type?: string;
  text?: string;
  image_url?: string;
}

interface CodexPayload {
  id?: string;
  type?: string;
  role?: string;
  cwd?: string;
  model?: string;
  title?: string;
  git?: { branch?: string };
  content?: string | ContentBlock[];
  summary?: { type?: string; text?: string }[];
  message?: string;
  text?: string;
  name?: string;
  call_id?: string;
  arguments?: string | Record<string, unknown>;
  input?: string | Record<string, unknown>;
  output?: unknown;
  status?: string;
  action?: { type?: string; command?: string[]; workdir?: string };
}

interface CodexRow {
  type?: string;
  id?: string;
  timestamp?: string;
  cwd?: string;
  git?: { branch?: string };
  model?: string;
  role?: string;
  content?: string | ContentBlock[];
  payload?: CodexPayload;
}

interface Turn {
  id: string;
  role: "user" | "assistant";
  createdAt?: string;
  model?: string;
  parts: AgentPart[];
}

/** Reads a Codex CLI rollout JSONL file into a StoredArchive; undefined if not a Codex session. */
export function readCodexSession(text: string, doc: Document = document, now = new Date().toISOString()): StoredArchive | undefined {
  const rows: CodexRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line) as CodexRow;
      if (row && typeof row === "object") rows.push(row);
    } catch {
      // Ignore a trailing half-written line while a session is still running.
    }
  }
  if (!rows.length) return undefined;

  let sessionId: string | undefined;
  let cwd: string | undefined;
  let branch: string | undefined;
  let model: string | undefined;
  let explicitTitle: string | undefined;

  // Detect whether this rollout uses modern response_item messages (to avoid duplicating event_msg).
  const hasResponseMessages = rows.some(row => row.type === "response_item" && row.payload?.type === "message");
  const isCodexFormat = rows.some(row =>
    row.type === "session_meta" || row.type === "response_item" || row.type === "event_msg" || row.type === "turn_context"
  );
  if (!isCodexFormat) return undefined;

  const turns: Turn[] = [];
  const tools = new Map<string, Extract<AgentPart, { kind: "tool" }>>();
  const stamps: string[] = [];
  let seq = 0;

  const recordStamp = (value?: string) => {
    if (typeof value === "string" && !Number.isNaN(Date.parse(value))) stamps.push(value);
  };

  const ensureAssistant = (timestamp?: string, currentModel?: string): Turn => {
    const last = turns[turns.length - 1];
    if (last?.role === "assistant") {
      if (currentModel && !last.model) last.model = currentModel;
      return last;
    }
    const turn: Turn = {
      id: "codex-a-" + (++seq),
      role: "assistant",
      parts: [],
      ...(timestamp ? { createdAt: timestamp } : {}),
      ...(currentModel ? { model: currentModel } : {})
    };
    turns.push(turn);
    return turn;
  };

  const addUserTurn = (raw: string, timestamp?: string) => {
    const cleaned = cleanCodexPrompt(raw);
    if (!cleaned) return;
    turns.push({
      id: "codex-u-" + (++seq),
      role: "user",
      parts: [{ kind: "text", markdown: cleaned }],
      ...(timestamp ? { createdAt: timestamp } : {})
    });
  };

  for (const row of rows) {
    recordStamp(row.timestamp);
    const payload = row.payload;

    if (row.type === "session_meta") {
      const id = payload?.id ?? row.id;
      if (typeof id === "string" && /^[\w-]{1,80}$/.test(id)) sessionId = id;
      if (typeof payload?.cwd === "string" && payload.cwd) cwd = payload.cwd;
      if (typeof payload?.git?.branch === "string" && payload.git.branch) branch = payload.git.branch;
      if (typeof payload?.title === "string" && payload.title.trim()) explicitTitle = payload.title.trim();
      if (typeof payload?.model === "string" && payload.model) model = payload.model;
      continue;
    }

    if (row.type === "turn_context") {
      if (typeof payload?.cwd === "string" && payload.cwd && !cwd) cwd = payload.cwd;
      if (typeof payload?.model === "string" && payload.model) model = payload.model;
      continue;
    }

    if (row.type === "event_msg" && payload) {
      if (payload.type === "context_compacted" && turns.length) {
        ensureAssistant(row.timestamp, model).parts.push({ kind: "compacted", agentName: "Codex" });
      } else if (!hasResponseMessages && payload.type === "user_message" && typeof payload.message === "string") {
        addUserTurn(payload.message, row.timestamp);
      } else if (!hasResponseMessages && payload.type === "agent_message" && typeof payload.message === "string" && payload.message.trim()) {
        ensureAssistant(row.timestamp, model).parts.push({ kind: "text", markdown: payload.message.trim() });
      } else if (!hasResponseMessages && payload.type === "agent_reasoning" && typeof payload.text === "string" && payload.text.trim()) {
        ensureAssistant(row.timestamp, model).parts.push({ kind: "thinking", markdown: payload.text.trim() });
      }
      continue;
    }

    if (row.type === "response_item" && payload) {
      if (payload.type === "message") {
        if (payload.role === "user") {
          addUserTurn(extractContent(payload.content), row.timestamp);
        } else if (payload.role === "assistant") {
          const textOut = extractContent(payload.content).trim();
          if (textOut) ensureAssistant(row.timestamp, model).parts.push({ kind: "text", markdown: textOut });
        }
      } else if (payload.type === "reasoning") {
        const thought = (payload.summary ?? []).map(item => item.text ?? "").filter(Boolean).join("\n\n").trim();
        if (thought) ensureAssistant(row.timestamp, model).parts.push({ kind: "thinking", markdown: thought });
      } else if (payload.type === "function_call" || payload.type === "custom_tool_call") {
        const name = payload.name || "Tool";
        const callId = payload.call_id || "call-" + (++seq);
        const rawInput = payload.type === "function_call" ? payload.arguments : payload.input;
        const input = parseToolInput(rawInput);
        const tool: Extract<AgentPart, { kind: "tool" }> = { kind: "tool", id: callId, name, input };
        tools.set(callId, tool);
        ensureAssistant(row.timestamp, model).parts.push(tool);
      } else if (payload.type === "local_shell_call") {
        const callId = payload.call_id || "shell-" + (++seq);
        const cmd = Array.isArray(payload.action?.command) ? payload.action.command.join(" ") : "";
        const tool: Extract<AgentPart, { kind: "tool" }> = {
          kind: "tool", id: callId, name: "Shell", input: cmd ? { command: cmd } : {}
        };
        tools.set(callId, tool);
        ensureAssistant(row.timestamp, model).parts.push(tool);
      } else if (payload.type === "function_call_output" || payload.type === "custom_tool_call_output") {
        const tool = payload.call_id ? tools.get(payload.call_id) : undefined;
        if (tool) {
          const parsed = parseToolOutput(payload.output);
          tool.output = parsed.text;
          if (parsed.error) tool.error = true;
        }
      }
    }
  }

  const keptTurns = turns.filter(turn => turn.parts.some(part => part.kind !== "compacted"));
  if (!keptTurns.length || !sessionId) return undefined;

  const messages: ArchivedMessage[] = keptTurns.map((turn, index) => {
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

  const title = explicitTitle ?? firstLine(messages.find(message => message.role === "user")?.text ?? "Session Codex");
  stamps.sort();
  const createdAt = stamps[0] ?? now;
  const updatedAt = stamps[stamps.length - 1] ?? now;
  const project = cwd ? cwd.replace(/[\\/]+$/, "").split(/[\\/]/).pop() : undefined;

  return {
    schemaVersion: SCHEMA_VERSION,
    provider: "codex",
    key: "codex:" + sessionId,
    conversation: {
      id: sessionId,
      title: firstLine(title),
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
      status: "complete", provider: "codex", messageCount: messages.length,
      sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: []
    },
    createdAt,
    updatedAt,
    revisions: []
  };
}

/** Strips Codex CLI injected environment and instruction wrappers from user turns. */
export function cleanCodexPrompt(text: string): string {
  const trimmed = text
    .replace(/<(environment_context|permissions instructions|INSTRUCTIONS|turn_aborted)>[\s\S]*?<\/\1>/gi, "")
    .trim();
  if (!trimmed || /^#\s*AGENTS\.md instructions\b/i.test(trimmed)) return "";
  return trimmed;
}

function extractContent(content: string | ContentBlock[] | undefined): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.flatMap(block => {
    if (typeof block?.text === "string" && (block.type === "input_text" || block.type === "output_text" || block.type === "text" || !block.type)) {
      return [block.text];
    }
    if (block?.type === "input_image" || block?.type === "image") return ["[image jointe]"];
    return [];
  }).filter(Boolean).join("\n\n");
}

function parseToolInput(raw: string | Record<string, unknown> | undefined): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === "object") return raw;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj.cmd)) return { ...obj, command: (obj.cmd as unknown[]).map(String).join(" ") };
      return obj;
    }
  } catch {
    // Plain text tool input (e.g. apply_patch diff).
  }
  return { content: raw };
}

function parseToolOutput(raw: unknown): { text: string; error: boolean } {
  if (typeof raw !== "string") return { text: raw ? JSON.stringify(raw, null, 2) : "", error: false };
  try {
    const parsed = JSON.parse(raw) as { output?: unknown; metadata?: { exit_code?: number } };
    if (parsed && typeof parsed === "object" && typeof parsed.output === "string") {
      const exitCode = parsed.metadata?.exit_code;
      return { text: parsed.output, error: typeof exitCode === "number" && exitCode !== 0 };
    }
  } catch {
    // Raw text output.
  }
  const exitMatch = /Exit code:\s*(\d+)/i.exec(raw);
  return { text: raw, error: Boolean(exitMatch && Number(exitMatch[1]) !== 0) };
}

function firstLine(text: string): string {
  const line = text.split("\n").map(each => each.trim()).find(Boolean) ?? "Session Codex";
  return line.length > TITLE ? line.slice(0, TITLE - 1).trimEnd() + "…" : line;
}

function fileUrl(path: string): string {
  const slashed = path.replace(/\\/g, "/");
  return "file://" + (slashed.startsWith("/") ? "" : "/") + slashed.split("/").map(encodeURIComponent).join("/").replace(/^([A-Za-z])%3A/, "$1:");
}
