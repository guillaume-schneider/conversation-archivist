// Brinfolio — CLI coding agent runner (Claude Code, Codex CLI) for host/archivist-host.mjs.
//
// Lets Brinfolio invoke locally installed coding agents (`claude`, `codex`) as engines
// through the same streaming chat job queue (`chats` + `chatRead` + `chatStop`) as Ollama.
// Runs in read-only / plan mode by default unless `write: true` is explicitly requested.
import { execFile, spawn } from "node:child_process";
import { mkdir, open, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const AGENT_CLIS = ["claude", "codex", "agy"];

const AGENT_PACKAGES = {
  claude: "@anthropic-ai/claude-code",
  codex: "@openai/codex"
};

const AGENT_LABELS = {
  claude: "Claude Code",
  codex: "Codex CLI",
  agy: "Antigravity CLI"
};

async function locateCommand(cmd, execImpl = execFile) {
  const finder = process.platform === "win32" ? "where.exe" : "which";
  const found = await new Promise(done => {
    execImpl(finder, [cmd], { windowsHide: true, timeout: 5000 }, (error, stdout) => {
      if (error || !stdout) return done(undefined);
      const lines = String(stdout).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      if (process.platform === "win32") {
        // On Windows, `where.exe npm` lists extensionless POSIX shims before `.exe`/`.cmd`.
        const winBin = lines.find(l => /\.exe$/i.test(l)) ?? lines.find(l => /\.(?:cmd|bat|com)$/i.test(l));
        return done(winBin ?? lines[0] ?? undefined);
      }
      done(lines[0] || undefined);
    });
  });
  if (found) return found;
  // Fall back to official default install locations when PATH has not been refreshed yet.
  if (cmd === "agy" && execImpl === execFile) {
    const fallback = process.platform === "win32"
      ? join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "agy", "bin", "agy.exe")
      : join(homedir(), ".local", "bin", "agy");
    if (await fileExists(fallback)) return fallback;
  }
  return undefined;
}

/** Checks which supported coding agent CLIs are installed on PATH. */
export async function detectAgents(execImpl = execFile) {
  const agents = await Promise.all(AGENT_CLIS.map(async cli => {
    const path = await locateCommand(cli, execImpl);
    return { cli, available: Boolean(path), ...(path ? { path } : {}) };
  }));
  return { agents };
}

/** Wraps a Windows .cmd/.bat invocation safely for cmd.exe even when paths contain spaces (e.g. Program Files). */
function windowsBatchCommand(batchPath, args) {
  const quote = value => {
    const s = String(value);
    return /[\s"&|<>^]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s;
  };
  const line = [quote(batchPath), ...args.map(quote)].join(" ");
  return {
    cmd: process.env.ComSpec || "cmd.exe",
    args: ["/d", "/s", "/c", `"${line}"`],
    options: { windowsVerbatimArguments: true }
  };
}

function readVersion(cmdPath, execImpl = execFile) {
  return new Promise(done => {
    const isBatch = process.platform === "win32" && /\.(?:cmd|bat)$/i.test(cmdPath);
    const wrapped = isBatch ? windowsBatchCommand(cmdPath, ["--version"]) : undefined;
    const bin = wrapped ? wrapped.cmd : cmdPath;
    const args = wrapped ? wrapped.args : ["--version"];
    execImpl(bin, args, { windowsHide: true, timeout: 8000, ...(wrapped ? wrapped.options : {}) }, (error, stdout) => {
      if (error || !stdout) return done(undefined);
      const line = String(stdout).split(/\r?\n/).map(s => s.trim()).find(Boolean);
      const match = line && /(\d+\.\d+(?:\.\d+)?(?:-[\w.]+)?)/.exec(line);
      done(match ? match[1] : line?.slice(0, 32));
    });
  });
}

async function fileExists(path) {
  return stat(path).then(info => info.isFile() && info.size > 0, () => false);
}

async function readJsonSafe(path) {
  try {
    return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
  } catch {
    return undefined;
  }
}

async function checkAuth(cli, env = process.env, home = homedir(), execImpl = execFile) {
  if (cli === "claude") {
    if (env.ANTHROPIC_API_KEY) return true;
    const configDir = env.CLAUDE_CONFIG_DIR || join(home, ".claude");
    if (await fileExists(join(configDir, ".credentials.json"))) return true;
    const claudeJson = await readJsonSafe(join(home, ".claude.json"));
    return Boolean(claudeJson?.oauthAccount || claudeJson?.primaryApiKey);
  }
  if (cli === "codex") {
    if (env.OPENAI_API_KEY) return true;
    const codexDir = env.CODEX_HOME || join(home, ".codex");
    return fileExists(join(codexDir, "auth.json"));
  }
  if (cli === "agy") {
    if (env.AGY_ADC_AUTH === "true") return true;
    const bin = await locateCommand("agy", execImpl);
    if (!bin) return false;
    return new Promise(done => {
      execImpl(bin, ["login", "--status"], { windowsHide: true, timeout: 4000 }, error => done(!error));
    });
  }
  return false;
}

async function checkMcp(cli, env = process.env, home = homedir()) {
  if (cli === "claude") {
    const claudeJson = await readJsonSafe(join(home, ".claude.json"));
    return Boolean(claudeJson?.mcpServers?.brinfolio);
  }
  if (cli === "codex") {
    const codexDir = env.CODEX_HOME || join(home, ".codex");
    const toml = await readFile(join(codexDir, "config.toml"), "utf8").catch(() => "");
    return /^\s*\[mcp_servers\.brinfolio\]/m.test(toml);
  }
  if (cli === "agy") {
    const config = await readJsonSafe(join(home, ".gemini", "config", "mcp_config.json"));
    return Boolean(config?.mcpServers?.brinfolio);
  }
  return false;
}

/** Full status for all supported CLI agents: installed, version, loggedIn, mcpConnected. */
export async function agentStatus({ execImpl = execFile, env = process.env, home = homedir() } = {}) {
  const agents = await Promise.all(AGENT_CLIS.map(async cli => {
    const path = await locateCommand(cli, execImpl);
    const [version, loggedIn, mcpConnected] = await Promise.all([
      path ? readVersion(path, execImpl) : Promise.resolve(undefined),
      checkAuth(cli, env, home, execImpl),
      checkMcp(cli, env, home)
    ]);
    return {
      cli,
      label: AGENT_LABELS[cli],
      installed: Boolean(path),
      ...(path ? { path } : {}),
      ...(version ? { version } : {}),
      loggedIn,
      mcpConnected
    };
  }));
  return { agents };
}

/** Installs or updates one of the allowlisted CLI agents in the background `chats` queue. */
export async function startAgentInstall(chats, allocateId, request, { spawnImpl = spawn } = {}) {
  const cli = request?.cli;
  if (!AGENT_CLIS.includes(cli)) throw new Error("Agent CLI inconnu : " + cli);
  const pkg = AGENT_PACKAGES[cli];

  // If Claude Code is already installed as a native binary and an update was requested, run `claude update`.
  const existing = request?.update === true && cli === "claude" && spawnImpl === spawn ? await locateCommand("claude") : undefined;
  const useNativeClaudeUpdate = Boolean(existing && /\.exe$/i.test(existing));

  let execCmd;
  let execArgs;
  let execExtra = {};
  let heading;
  if (cli === "agy") {
    const existingAgy = request?.update === true && spawnImpl === spawn ? await locateCommand("agy") : undefined;
    if (existingAgy) {
      execCmd = existingAgy;
      execArgs = ["update"];
      heading = "Mise à jour d’Antigravity CLI (agy update)…\n";
    } else if (process.platform === "win32") {
      execCmd = "powershell.exe";
      execArgs = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "irm https://antigravity.google/cli/install.ps1 | iex"];
      heading = "Installation d’Antigravity CLI (agy)…\n";
    } else {
      execCmd = "bash";
      execArgs = ["-c", "curl -fsSL https://antigravity.google/cli/install.sh | bash"];
      heading = "Installation d’Antigravity CLI (agy)…\n";
    }
  } else if (useNativeClaudeUpdate) {
    execCmd = existing;
    execArgs = ["update"];
    heading = `Mise à jour de Claude Code (claude update)…\n`;
  } else {
    const npmBin = spawnImpl === spawn ? await locateCommand("npm") : "npm";
    if (!npmBin) throw new Error("npm est introuvable sur cet ordinateur. Installez Node.js pour installer les agents CLI.");
    const isBatch = process.platform === "win32" && /\.(?:cmd|bat)$/i.test(npmBin);
    const args = ["install", "-g", pkg];
    const wrapped = isBatch ? windowsBatchCommand(npmBin, args) : undefined;
    execCmd = wrapped ? wrapped.cmd : npmBin;
    execArgs = wrapped ? wrapped.args : args;
    if (wrapped) execExtra = wrapped.options;
    heading = `${request?.update ? "Mise à jour" : "Installation"} de ${AGENT_LABELS[cli]} (${pkg})…\n`;
  }

  const controller = new AbortController();
  const job = { text: heading, done: false, controller, touched: Date.now() };
  const id = allocateId();
  chats.set(id, job);

  let child;
  try {
    child = spawnImpl(execCmd, execArgs, { stdio: ["ignore", "pipe", "pipe"], shell: false, windowsHide: true, ...execExtra });
  } catch (error) {
    job.error = error instanceof Error ? error.message : String(error);
    job.done = true;
    return { chat: id };
  }

  controller.signal.addEventListener("abort", () => {
    try { child.kill(); } catch {}
  }, { once: true });

  const append = chunk => {
    job.text += chunk.toString("utf8");
    if (job.text.length > 12_000) job.text = job.text.slice(-12_000);
  };
  child.stdout?.on("data", append);
  child.stderr?.on("data", append);
  child.on("error", error => {
    if (!controller.signal.aborted) job.error = error instanceof Error ? error.message : String(error);
    job.done = true;
  });
  child.on("close", code => {
    if (!controller.signal.aborted && code !== 0 && !job.error) {
      job.error = `Échec de l’installation de ${AGENT_LABELS[cli]} (code ${code}).`;
    }
    job.done = true;
  });

  return { chat: id };
}

/** Opens an interactive terminal window running the agent's OAuth login command. */
export async function launchAgentLogin(request, { spawnImpl = spawn } = {}) {
  const cli = request?.cli;
  if (!AGENT_CLIS.includes(cli)) throw new Error("Agent CLI inconnu : " + cli);
  const resolved = spawnImpl === spawn ? await locateCommand(cli) : undefined;
  const bin = resolved ? `"${resolved}"` : cli;
  const sub = cli === "claude" ? "auth login" : "login";
  const cmd = `${bin} ${sub}`;
  if (process.platform === "win32") {
    const child = spawnImpl(
      process.env.ComSpec || "cmd.exe",
      ["/c", "start", `Connexion ${AGENT_LABELS[cli]}`, "cmd.exe", "/k", cmd],
      { detached: true, stdio: "ignore", shell: false, windowsHide: false }
    );
    child.unref?.();
    return { launched: true, command: cmd };
  }
  if (process.platform === "darwin") {
    const child = spawnImpl("osascript", ["-e", `tell application "Terminal" to do script "${cmd.replace(/"/g, '\\"')}"`], { detached: true, stdio: "ignore" });
    child.unref?.();
    return { launched: true, command: cmd };
  }
  return { launched: false, command: cmd };
}

/** Registers host/brinfolio-mcp.mjs in the chosen CLI agent's user configuration. */
export async function configureAgentMcp(request, {
  env = process.env,
  home = homedir(),
  nodePath = process.execPath,
  mcpPath = resolve(dirname(fileURLToPath(import.meta.url)), "brinfolio-mcp.mjs")
} = {}) {
  const cli = request?.cli;
  if (!AGENT_CLIS.includes(cli)) throw new Error("Agent CLI inconnu : " + cli);

  if (cli === "claude") {
    const file = join(home, ".claude.json");
    const data = (await readJsonSafe(file)) ?? {};
    const mcpServers = data.mcpServers && typeof data.mcpServers === "object" ? data.mcpServers : {};
    mcpServers.brinfolio = { type: "stdio", command: nodePath, args: [mcpPath] };
    data.mcpServers = mcpServers;
    await writeFile(file, JSON.stringify(data, null, 2) + "\n", "utf8");
    return { configured: true, file };
  }

  if (cli === "codex") {
    const dir = env.CODEX_HOME || join(home, ".codex");
    await mkdir(dir, { recursive: true });
    const file = join(dir, "config.toml");
    const current = await readFile(file, "utf8").catch(() => "");
    const block = `[mcp_servers.brinfolio]\ncommand = ${JSON.stringify(nodePath)}\nargs = [${JSON.stringify(mcpPath)}]\n`;
    const next = /^\s*\[mcp_servers\.brinfolio\]/m.test(current)
      ? current.replace(/^\s*\[mcp_servers\.brinfolio\][\s\S]*?(?=\n\[|\s*$)/m, block.trimEnd())
      : (current.trimEnd() ? current.trimEnd() + "\n\n" + block : block);
    await writeFile(file, next, "utf8");
    return { configured: true, file };
  }

  const dir = join(home, ".gemini", "config");
  await mkdir(dir, { recursive: true });
  const file = join(dir, "mcp_config.json");
  const data = (await readJsonSafe(file)) ?? {};
  const mcpServers = data.mcpServers && typeof data.mcpServers === "object" ? data.mcpServers : {};
  mcpServers.brinfolio = { command: nodePath, args: [mcpPath] };
  data.mcpServers = mcpServers;
  await writeFile(file, JSON.stringify(data, null, 2) + "\n", "utf8");
  return { configured: true, file };
}

async function scanModelsInFile(file) {
  const found = [];
  const handle = await open(file, "r").catch(() => undefined);
  if (!handle) return found;
  try {
    const { size } = await handle.stat();
    const readSize = Math.min(size, 96 * 1024);
    const buffer = Buffer.alloc(readSize);
    // Read from the tail of large session files so we catch the latest models used.
    const offset = Math.max(0, size - readSize);
    const { bytesRead } = await handle.read(buffer, 0, readSize, offset);
    const chunk = buffer.subarray(0, bytesRead).toString("utf8");
    for (const match of chunk.matchAll(/"model"\s*:\s*"([\w.:/-]{3,80})"/g)) {
      const id = match[1];
      if (id && !id.startsWith("<") && id !== "default") found.push(id);
    }
  } finally {
    await handle.close();
  }
  return found;
}

const AGY_EFFORT_ORDER = ["low", "medium", "high", "xhigh", "max"];

/** Parses the tab-separated output of `agy models` into deduplicated base model names + per-model available efforts. */
export function parseAgyCatalog(output) {
  const models = [];
  const seen = new Set();
  const effortSets = new Map();
  for (const raw of String(output ?? "").split(/\r?\n/)) {
    const clean = raw.replace(/\x1B\[[0-9;]*m/g, "").trim();
    if (!clean || /^fetching|^available|^models|^name|^[-=]+$/i.test(clean)) continue;
    const tabParts = clean.split("\t").map(s => s.trim()).filter(Boolean);
    const display = tabParts.length >= 2 ? tabParts[1] : clean;
    const effortMatch = /\s+\((Low|Medium|High|XHigh|Max)\)$/i.exec(display);
    const base = effortMatch ? display.slice(0, effortMatch.index).trim() : display;
    if (!base) continue;
    const key = base.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      models.push(base);
      effortSets.set(base, new Set());
    }
    if (effortMatch) {
      const canonical = models.find(m => m.toLowerCase() === key);
      if (canonical) effortSets.get(canonical).add(effortMatch[1].toLowerCase());
    }
  }
  const efforts = {};
  for (const name of models) {
    const set = effortSets.get(name);
    efforts[name] = AGY_EFFORT_ORDER.filter(level => set.has(level));
  }
  return { models, efforts };
}

/** Parses the tab-separated output of `agy models` into deduplicated base model names. */
export function parseAgyModels(output) {
  return parseAgyCatalog(output).models;
}

function listAgyCliCatalog(execImpl = execFile) {
  return new Promise(async done => {
    const bin = await locateCommand("agy", execImpl);
    if (!bin) return done({ models: [], efforts: {} });
    execImpl(bin, ["models"], { windowsHide: true, timeout: 8000 }, (error, stdout) => {
      done(error || !stdout ? { models: [], efforts: {} } : parseAgyCatalog(stdout));
    });
  });
}

/**
 * Discovers real model versions recently used in local Claude Code (~/.claude/projects)
 * or Codex CLI (~/.codex/sessions) session files, or directly from `agy models`.
 */
export async function discoverAgentModels(cli, { claudeDir, codexDir, execImpl = execFile, env = process.env, home = homedir() } = {}) {
  if (!AGENT_CLIS.includes(cli)) throw new Error("Agent CLI inconnu : " + cli);
  if (cli === "agy") {
    const { models, efforts } = await listAgyCliCatalog(execImpl);
    return { models, ...(models.length ? { authoritative: true, efforts } : {}) };
  }
  const files = [];
  if (cli === "claude") {
    const root = claudeDir ?? join(env.CLAUDE_CONFIG_DIR || join(home, ".claude"), "projects");
    for (const project of await readdir(root, { withFileTypes: true }).catch(() => [])) {
      if (!project.isDirectory()) continue;
      for (const entry of await readdir(join(root, project.name), { withFileTypes: true }).catch(() => [])) {
        if (!entry.isFile() || !entry.name.endsWith(".jsonl") || entry.name.startsWith("agent-")) continue;
        const full = join(root, project.name, entry.name);
        const info = await stat(full).catch(() => undefined);
        if (info?.size) files.push({ full, mtime: info.mtimeMs });
      }
    }
  } else if (cli === "codex") {
    const root = codexDir ?? join(env.CODEX_HOME || join(home, ".codex"), "sessions");
    async function walk(dir) {
      for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) await walk(full);
        else if (entry.isFile() && entry.name.endsWith(".jsonl") && entry.name.startsWith("rollout-")) {
          const info = await stat(full).catch(() => undefined);
          if (info?.size) files.push({ full, mtime: info.mtimeMs });
        }
      }
    }
    await walk(root);
  }
  files.sort((a, b) => b.mtime - a.mtime);
  const seen = new Set();
  for (const file of files.slice(0, 15)) {
    const models = await scanModelsInFile(file.full);
    for (let i = models.length - 1; i >= 0; i--) seen.add(models[i]);
  }
  return { models: [...seen] };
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

const MODEL_ALIASES = {
  auto: "auto",
  sonnet: "sonnet",
  opus: "opus",
  haiku: "haiku",
  fable: "fable",
  "gpt-5.2 codex": "gpt-5.2-codex",
  "gpt-5.1 codex": "gpt-5.1-codex",
  "gemini 2.5 pro": "gemini-2.5-pro",
  "gemini 2.5 flash": "gemini-2.5-flash",
  "gemini 3 pro": "gemini-3-pro",
  "gemini 3 flash": "gemini-3-flash"
};
const AGENT_EFFORTS = new Set(["low", "medium", "high", "xhigh", "max"]);

const AGY_EFFORT_LABEL = { low: "Low", medium: "Medium", high: "High", xhigh: "XHigh", max: "XHigh" };

/** Builds the CLI command and arguments for a non-interactive streaming run. */
export function buildAgentCommand(cli, { model, effort, write = false, prompt } = {}) {
  const rawModel = typeof model === "string" ? model.trim() : "";
  const versionedClaude = /^(sonnet|opus|haiku|fable)\s+(\d+)[.-](\d+)$/i.exec(rawModel);
  const mappedModel = versionedClaude
    ? `claude-${versionedClaude[1].toLowerCase()}-${versionedClaude[2]}-${versionedClaude[3]}`
    : (MODEL_ALIASES[rawModel.toLowerCase()] ?? rawModel);
  const cleanModel = mappedModel && /^[\w.:/-]{1,80}$/.test(mappedModel) ? mappedModel : undefined;
  const cleanEffort = typeof effort === "string" && AGENT_EFFORTS.has(effort.trim()) ? effort.trim() : undefined;
  if (cli === "claude") {
    const args = ["-p", "--output-format", "stream-json", "--verbose", "--permission-mode", write ? "acceptEdits" : "plan"];
    if (cleanModel) args.push("--model", cleanModel);
    if (cleanEffort) args.push("--effort", cleanEffort);
    return { command: "claude", args };
  }
  if (cli === "codex") {
    const args = ["exec", "--json", "--sandbox", write ? "workspace-write" : "read-only", "--skip-git-repo-check"];
    if (cleanModel) args.push("-m", cleanModel);
    if (cleanEffort && cleanEffort !== "max") args.push("-c", `model_reasoning_effort=${cleanEffort}`);
    args.push("-");
    return { command: "codex", args };
  }
  if (cli === "agy") {
    // Do NOT pass `--mode plan` in read-only mode: agy expands it as the `/plan` slash command,
    // which triggers interactive `ask_question` prompts and yields empty output in `-p` mode.
    // Default mode (`request-review`) keeps file edits disabled while answering directly.
    const args = ["--output-format", "stream-json", "--disable-slash-commands"];
    if (write) args.push("--mode", "accept-edits", "--dangerously-skip-permissions");
    if (rawModel && /^[\w .:/()-]{1,80}$/.test(rawModel)) {
      const hasParen = /\([^)]+\)$/.test(rawModel);
      const isSlug = !/\s/.test(rawModel) && rawModel.includes("-");
      // Clamp xhigh/max -> high on models known to top out at High (e.g. Gemini Carbon, Claude 5.5 via agy).
      const noXHigh = /\b(?:carbon|claude)\b/i.test(rawModel);
      const effectiveEffort = noXHigh && (cleanEffort === "xhigh" || cleanEffort === "max") ? "high" : (cleanEffort ?? "high");
      const effortWord = AGY_EFFORT_LABEL[effectiveEffort] ?? "High";
      const agyModel = hasParen || isSlug ? rawModel : `${rawModel} (${effortWord})`;
      args.push("--model", agyModel);
    } else if (cleanEffort) {
      args.push("--effort", cleanEffort);
    }
    args.push("-p", typeof prompt === "string" ? prompt : "");
    return { command: "agy", args };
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
      if (event.message.model === "<synthetic>" || event.error) return undefined;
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

  if (cli === "agy") {
    // Native agy stream-json format: {"event":"init",...}, {"event":"step_update",...}, {"event":"result",...}
    if (event.event === "init" && typeof event.init?.model === "string" && event.init.model) {
      return { model: event.init.model };
    }
    if (event.event === "step_update" && event.step_update) {
      const su = event.step_update;
      const out = {};
      if (su.step_type === "agent_response" && typeof su.text_delta === "string" && su.text_delta) {
        out.delta = su.text_delta;
      }
      if (su.usage && Number.isSafeInteger(su.usage.input_tokens) && Number.isSafeInteger(su.usage.output_tokens)) {
        out.usage = { input: su.usage.input_tokens, output: su.usage.output_tokens };
      }
      return Object.keys(out).length ? out : undefined;
    }
    if (event.event === "result" && event.result) {
      const res = event.result;
      if (res.status === "ERROR" || res.error) {
        return { error: String(res.error || "Antigravity CLI a renvoyé une erreur.") };
      }
      const usage = res.usage && Number.isSafeInteger(res.usage.input_tokens) && Number.isSafeInteger(res.usage.output_tokens)
        ? { input: res.usage.input_tokens, output: res.usage.output_tokens }
        : undefined;
      const finalText = typeof res.response === "string" && res.response ? res.response : undefined;
      return { ...(finalText ? { finalText } : {}), ...(usage ? { usage } : {}) };
    }
    if (event.type === "error" || event.event === "error") {
      const msg = event.message ?? event.error?.message ?? "Antigravity CLI a renvoyé une erreur.";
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

  const prompt = formatAgentPrompt(request.messages);
  const { command, args } = buildAgentCommand(cli, { model: request.model, effort: request.effort, write: request.write === true, prompt });

  const controller = new AbortController();
  const job = { text: "", done: false, controller, touched: Date.now() };
  const id = allocateId();
  chats.set(id, job);

  let child;
  try {
    const resolvedCmd = spawnImpl === spawn ? await locateCommand(command) : undefined;
    const isBatch = process.platform === "win32" && /\.(?:cmd|bat)$/i.test(resolvedCmd ?? "");
    const wrapped = isBatch ? windowsBatchCommand(resolvedCmd, args) : undefined;
    const execCmd = wrapped ? wrapped.cmd : (resolvedCmd ?? command);
    const execArgs = wrapped ? wrapped.args : args;
    child = spawnImpl(execCmd, execArgs, {
      cwd,
      stdio: ["pipe", "pipe", "pipe"],
      shell: false,
      windowsHide: true,
      ...(wrapped ? wrapped.options : {})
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

  const cliLabel = AGENT_LABELS[cli] ?? cli;

  child.on("error", error => {
    if (!controller.signal.aborted) {
      const code = error?.code;
      job.error = code === "ENOENT"
        ? `Commande « ${command} » introuvable sur cet ordinateur. Installez ${cliLabel} et vérifiez votre PATH.`
        : (error instanceof Error ? error.message : String(error));
    }
    job.done = true;
  });

  child.on("close", code => {
    if (stdoutBuf.trim()) handleLine(stdoutBuf);
    if (!controller.signal.aborted && code !== 0 && !job.error) {
      const detail = stderrBuf.trim().split(/\r?\n/).slice(-3).join(" · ");
      job.error = `${cliLabel} s’est arrêté avec le code ${code}${detail ? " : " + detail.slice(0, 260) : ""}`;
    }
    job.done = true;
  });

  try {
    if (cli === "agy") child.stdin?.end();
    else child.stdin?.end(prompt, "utf8");
  } catch {
    // Process may have exited immediately.
  }

  return { chat: id };
}
