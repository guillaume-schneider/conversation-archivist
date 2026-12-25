// Brinfolio — CLI coding agent runner (Claude Code, Codex CLI) for host/archivist-host.mjs.
//
// Lets Brinfolio invoke locally installed coding agents (`claude`, `codex`) as engines
// through the same streaming chat job queue (`chats` + `chatRead` + `chatStop`) as Ollama.
// Runs in read-only / plan mode by default unless `write: true` is explicitly requested.
import { execFile, spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";

export const AGENT_CLIS = ["claude", "codex"];

function locateCommand(cmd, execImpl = execFile) {
  const finder = process.platform === "win32" ? "where.exe" : "which";
  return new Promise(done => {
    execImpl(finder, [cmd], { windowsHide: true, timeout: 5000 }, (error, stdout) => {
      if (error || !stdout) return done(undefined);
      const first = String(stdout).split(/\r?\n/).map(line => line.trim()).find(Boolean);
      done(first || undefined);
    });
  });
}

/** Checks which supported coding agent CLIs are installed on PATH. */
export async function detectAgents(execImpl = execFile) {
  const agents = await Promise.all(AGENT_CLIS.map(async cli => {
    const path = await locateCommand(cli, execImpl);
    return { cli, available: Boolean(path), ...(path ? { path } : {}) };
  }));
  return { agents };
}

/** Formats a ChatMessage[] history into a single prompt sent on stdin to a CLI agent. */
export function formatAgentPrompt(messages) {
  const list = Array.isArray(messages) ? messages : [];
  if (list.length === 1 && list[0]?.role === "user") return String(list[0].content ?? "");
  const sections = [];
  const system = list.filter(m => m?.role === "system" && m.content).map(m => String(m.content).trim());
  if (system.length) sections.push("Instructions :\n" + system.join("\n\n"));
  const exchanges = list.filter(m => m?.role === "user" || m?.role === "assistant");
  if (exchanges.length > 1) {
    const prior = exchanges.slice(0, -1).map(m => (m.role === "user" ? "Utilisateur" : "Assistant") + " :\n" + String(m.content ?? "").trim());
    sections.push("Échanges précédents :\n" + prior.join("\n\n---\n\n"));
  }
  const last = exchanges[exchanges.length - 1];
  if (last) sections.push((sections.length ? "Question actuelle :\n" : "") + String(last.content ?? "").trim());
  return sections.join("\n\n");
}

/** Builds the CLI command and arguments for a non-interactive streaming run. */
export function buildAgentCommand(cli, { model, write = false } = {}) {
  const cleanModel = typeof model === "string" && /^[\w.:/-]{1,80}$/.test(model.trim()) ? model.trim() : undefined;
  if (cli === "claude") {
    const args = ["-p", "--output-format", "stream-json", "--verbose", "--permission-mode", write ? "acceptEdits" : "plan"];
    if (cleanModel) args.push("--model", cleanModel);
    return { command: "claude", args };
  }
  if (cli === "codex") {
    const args = ["exec", "--json", "--sandbox", write ? "workspace-write" : "read-only", "--skip-git-repo-check"];
    if (cleanModel) args.push("-m", cleanModel);
    args.push("-");
    return { command: "codex", args };
  }
  throw new Error("Agent CLI inconnu : " + cli);
}

/** Parses one JSONL stdout line emitted by Claude Code (`stream-json`) or Codex (`exec --json`). */
export function parseAgentLine(cli, rawLine) {
  const line = String(rawLine ?? "").trim();
  if (!line) return undefined;
  let event;
  try {
    event = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (!event || typeof event !== "object") return undefined;

  if (cli === "claude") {
    if (event.type === "content_block_delta" && event.delta?.type === "text_delta" && typeof event.delta.text === "string") {
      return { delta: event.delta.text };
    }
    if (event.type === "assistant" && event.message) {
      const blocks = Array.isArray(event.message.content) ? event.message.content : [];
      const text = blocks.filter(b => b?.type === "text" && typeof b.text === "string").map(b => b.text).join("\n\n");
      const model = typeof event.message.model === "string" ? event.message.model : undefined;
      if (text || model) return { ...(text ? { text } : {}), ...(model ? { model } : {}) };
    }
    if (event.type === "result") {
      const input = event.usage?.input_tokens;
      const output = event.usage?.output_tokens;
      const usage = Number.isSafeInteger(input) && Number.isSafeInteger(output) ? { input, output } : undefined;
      if (event.is_error) {
        return { error: typeof event.result === "string" && event.result ? event.result : "Claude Code a renvoyé une erreur." };
      }
      return {
        ...(typeof event.result === "string" && event.result ? { finalText: event.result } : {}),
        ...(usage ? { usage } : {})
      };
    }
    return undefined;
  }

  if (cli === "codex") {
    if (event.type === "response.output_text.delta" && typeof event.delta === "string") {
      return { delta: event.delta };
    }
    if (event.type === "item.completed" && event.item) {
      const item = event.item;
      if ((item.type === "agent_message" || item.type === "message") && typeof item.text === "string" && item.text.trim()) {
        return { text: item.text };
      }
      if (item.type === "message" && item.role === "assistant" && Array.isArray(item.content)) {
        const text = item.content.filter(c => typeof c?.text === "string").map(c => c.text).join("\n\n");
        if (text.trim()) return { text };
      }
    }
    if (event.type === "turn.completed" && event.usage) {
      const input = event.usage.input_tokens;
      const output = event.usage.output_tokens;
      if (Number.isSafeInteger(input) && Number.isSafeInteger(output)) return { usage: { input, output } };
    }
    if (event.type === "error" || event.type === "turn.failed") {
      const msg = event.message ?? event.error?.message ?? "Codex CLI a renvoyé une erreur.";
      return { error: String(msg) };
    }
    return undefined;
  }
  return undefined;
}

/**
 * Starts a CLI coding agent job in the shared `chats` map (read via `chatRead`, cancelled via `chatStop`).
 */
export async function startAgentChat(chats, allocateId, request, { defaultRoot, spawnImpl = spawn } = {}) {
  const cli = request?.cli;
  if (!AGENT_CLIS.includes(cli)) throw new Error("Agent CLI inconnu : " + cli);
  if (!Array.isArray(request.messages) || !request.messages.length) throw new Error("Aucun message à envoyer");

  let cwd = defaultRoot || homedir();
  if (typeof request.cwd === "string" && request.cwd.trim()) {
    const candidate = request.cwd.trim();
    if (candidate.includes("\0") || !isAbsolute(candidate)) {
      throw new Error("Indiquez le chemin absolu du dossier de travail.");
    }
    const resolved = resolve(candidate);
    const ok = await stat(resolved).then(info => info.isDirectory(), () => false);
    if (!ok) throw new Error("Dossier de travail introuvable : " + resolved);
    cwd = resolved;
  }

  const { command, args } = buildAgentCommand(cli, { model: request.model, write: request.write === true });
  const prompt = formatAgentPrompt(request.messages);

  const controller = new AbortController();
  const job = { text: "", done: false, controller, touched: Date.now() };
  const id = allocateId();
  chats.set(id, job);

  let child;
  try {
    child = spawnImpl(command, args, {
      cwd,
      stdio: ["pipe", "pipe", "pipe"],
      shell: process.platform === "win32",
      windowsHide: true
    });
  } catch (error) {
    job.error = error instanceof Error ? error.message : String(error);
    job.done = true;
    return { chat: id };
  }

  controller.signal.addEventListener("abort", () => {
    try { child.kill(); } catch {}
  }, { once: true });

  let stdoutBuf = "";
  let stderrBuf = "";
  let sawDelta = false;
  let lastBlockText = "";

  const handleLine = line => {
    const parsed = parseAgentLine(cli, line);
    if (!parsed) return;
    if (parsed.model) job.model = parsed.model;
    if (parsed.usage) job.usage = parsed.usage;
    if (parsed.error) job.error = parsed.error;
    if (parsed.delta) {
      sawDelta = true;
      job.text += parsed.delta;
    } else if (parsed.text && !sawDelta) {
      if (parsed.text !== lastBlockText) {
        job.text = job.text ? job.text + "\n\n" + parsed.text : parsed.text;
        lastBlockText = parsed.text;
      }
    } else if (parsed.finalText && !job.text.trim()) {
      job.text = parsed.finalText;
    }
  };

  child.stdout?.on("data", chunk => {
    stdoutBuf += chunk.toString("utf8");
    const lines = stdoutBuf.split(/\r?\n/);
    stdoutBuf = lines.pop() ?? "";
    for (const line of lines) handleLine(line);
  });

  child.stderr?.on("data", chunk => {
    stderrBuf += chunk.toString("utf8");
    if (stderrBuf.length > 4000) stderrBuf = stderrBuf.slice(-4000);
  });

  child.on("error", error => {
    if (!controller.signal.aborted) {
      const code = error?.code;
      job.error = code === "ENOENT"
        ? `Commande « ${command} » introuvable sur cet ordinateur. Installez ${cli === "claude" ? "Claude Code" : "Codex CLI"} et vérifiez votre PATH.`
        : (error instanceof Error ? error.message : String(error));
    }
    job.done = true;
  });

  child.on("close", code => {
    if (stdoutBuf.trim()) handleLine(stdoutBuf);
    if (!controller.signal.aborted && code !== 0 && !job.error) {
      const detail = stderrBuf.trim().split(/\r?\n/).slice(-3).join(" · ");
      job.error = `${cli === "claude" ? "Claude Code" : "Codex CLI"} s’est arrêté avec le code ${code}${detail ? " : " + detail.slice(0, 260) : ""}`;
    }
    job.done = true;
  });

  try {
    child.stdin?.end(prompt, "utf8");
  } catch {
    // Process may have exited immediately.
  }

  return { chat: id };
}
