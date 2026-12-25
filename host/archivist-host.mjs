// Brinfolio — native messaging host.
//
// Gives every browser running the extension the same folder on disk: the central base.
// It only reads, writes, lists and removes files under that folder, and keeps index.json
// (conversation key → subfolder and version); the extension does the rest.
//
// Native messaging: each message is a 32-bit little-endian length followed by that many
// bytes of UTF-8 JSON, on stdin and stdout. Replies to the browser may not exceed 1 MB, so
// files are read in base64 chunks.
import { execFile } from "node:child_process";
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { agentStatus, configureAgentMcp, detectAgents, discoverAgentModels, launchAgentLogin, startAgentChat, startAgentInstall } from "./agent-runner.mjs";

/** 2: places, setRoot, browse and copies. 3: agentSessions and agentRead. 4: chatModels, chatStart, chatRead and chatStop. 6: chatStart's reasoningEffort. 7: chatStart's numCtx, Ollama asked by its own API. 8: Codex CLI in agentSessions and agentRead. 9: agentDetect and agentChatStart (CLI agents as engines). 10: agentStatus, agentInstall, agentLogin, agentMcp. */
export const VERSION = 10;
export const FOLDER_NAME = "Conversation Archivist";
const CHUNK = 600 * 1024; // 800 KB once in base64: under the 1 MB reply limit.

export const CONFIG = join(dirname(fileURLToPath(import.meta.url)), "config.json");

async function readConfig(config) {
  return JSON.parse((await readFile(config, "utf8")).replace(/^\uFEFF/, ""));
}

export function loadRoot(config = CONFIG) {
  return readConfig(config).then(settings => settings.root);
}

/**
 * Moves the base to another folder, for every browser of this computer: they share this
 * config. The old folder stays as it is; each browser fills the new one at its next sync.
 */
export async function changeRoot(config, path) {
  if (typeof path !== "string" || !path.trim() || path.includes("\0") || !isAbsolute(path.trim())) {
    throw new Error("Indiquez le chemin complet d’un dossier, par exemple C:\\Users\\vous\\Documents\\Conversation Archivist");
  }
  const root = resolve(path.trim());
  await mkdir(root, { recursive: true });
  const settings = await readConfig(config).catch(() => ({}));
  await writeFile(config, JSON.stringify({ ...settings, root }, null, 2));
  return root;
}

const exists = path => stat(path).then(info => info.isDirectory(), () => false);

/**
 * Where the base can live on this computer: Documents, and the folders the Google Drive,
 * OneDrive and Dropbox desktop apps keep in step with the cloud, when they are installed.
 */
export async function places(config = CONFIG, env = process.env, home = homedir(), drives = driveLetters()) {
  // install.ps1 notes where Windows keeps Documents: OneDrive may have moved it.
  const documents = (await readConfig(config).catch(() => ({}))).documents ?? join(home, "Documents");
  const found = [{ kind: "documents", label: "Documents", path: join(documents, FOLDER_NAME) }];
  const add = async (kind, label, folder) => {
    if (!folder || found.some(place => place.kind === kind && place.base === folder) || !(await exists(folder))) return;
    found.push({ kind, label, base: folder, path: join(folder, FOLDER_NAME) });
  };
  // Google Drive for desktop: a drive letter in streaming mode, a folder in the profile in mirror mode.
  for (const top of [...drives, home, join(home, "Google Drive")]) {
    for (const name of ["Mon Drive", "My Drive"]) await add("gdrive", "Google Drive", join(top, name));
  }
  const cloud = join(home, "Library", "CloudStorage");
  for (const entry of await readdir(cloud).catch(() => [])) {
    if (entry.startsWith("GoogleDrive-")) for (const name of ["Mon Drive", "My Drive"]) await add("gdrive", "Google Drive", join(cloud, entry, name));
    if (entry.startsWith("OneDrive")) await add("onedrive", "OneDrive", join(cloud, entry));
    if (entry.startsWith("Dropbox")) await add("dropbox", "Dropbox", join(cloud, entry));
  }
  await add("onedrive", "OneDrive", env.OneDriveConsumer);
  await add("onedrive", "OneDrive (professionnel)", env.OneDriveCommercial);
  await add("onedrive", "OneDrive", env.OneDrive);
  for (const info of [join(env.APPDATA ?? "", "Dropbox", "info.json"), join(env.LOCALAPPDATA ?? "", "Dropbox", "info.json"), join(home, ".dropbox", "info.json")]) {
    const accounts = await readFile(info, "utf8").then(JSON.parse, () => ({}));
    await add("dropbox", "Dropbox", accounts.personal?.path);
    await add("dropbox", "Dropbox (professionnel)", accounts.business?.path);
  }
  await add("dropbox", "Dropbox", join(home, "Dropbox"));
  return found.map(({ base, ...place }) => place);
}

function driveLetters() {
  return process.platform === "win32" ? "DEFGHIJKLMNOPQRSTUVWXYZ".split("").map(letter => letter + ":\\") : [];
}

/** Windows' own folder chooser, shown by the host since the browser cannot give it a path. */
export function browse(start) {
  if (process.platform !== "win32") return Promise.reject(new Error("Choisir un dossier n’est possible que sous Windows : tapez son chemin."));
  const script = [
    "Add-Type -AssemblyName System.Windows.Forms",
    "$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false }",
    "$dialog = New-Object System.Windows.Forms.FolderBrowserDialog",
    "$dialog.Description = 'Dossier de la base centrale'",
    "$dialog.ShowNewFolderButton = $true",
    "$dialog.SelectedPath = $env:ARCHIVIST_START",
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8",
    "if ($dialog.ShowDialog($owner) -eq 'OK') { [Console]::Out.Write($dialog.SelectedPath) }"
  ].join("; ");
  return new Promise((done, fail) => {
    execFile("powershell.exe", ["-NoProfile", "-STA", "-Command", script], { env: { ...process.env, ARCHIVIST_START: start ?? "" }, windowsHide: true }, (error, stdout) => {
      if (error) fail(new Error("Le sélecteur de dossier de Windows n’a pas pu s’ouvrir"));
      else done(stdout.trim());
    });
  });
}

/**
 * A copy a sync app made of `name` when two computers changed it at once: « index (1).json »
 * (Google Drive), « index-PC.json » (OneDrive), « index (PC's conflicted copy).json » (Dropbox).
 */
export function isCopyOf(file, name) {
  const ext = extname(name);
  const stem = basename(name, ext);
  return file !== name && extname(file) === ext && file.startsWith(stem) && /^[ _-]./.test(file.slice(stem.length, -ext.length || undefined));
}

/** A path inside the base, or an error: nothing outside the base can be reached. */
function inside(root, path = "") {
  if (typeof path !== "string" || path.includes("\0") || isAbsolute(path)) throw new Error("Chemin refusé");
  const target = resolve(root, path);
  const rest = relative(root, target);
  if (rest.startsWith("..") || isAbsolute(rest)) throw new Error("Chemin refusé");
  return target;
}

/**
 * Windows refuses to replace a file while another process has it open: another browser's
 * host reading it, or an antivirus scanning what was just written. That passes quickly.
 */
async function replace(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (!["EPERM", "EACCES", "EBUSY"].includes(error.code) || attempt >= 40) throw error;
      await new Promise(done => setTimeout(done, 50));
    }
  }
}

async function withIndexLock(root, change) {
  const lock = join(root, ".index.lock");
  for (let attempt = 0; ; attempt++) {
    try {
      const handle = await open(lock, "wx");
      await handle.close();
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      // A lock older than 30 s belongs to a host that died: take it over.
      const age = await stat(lock).then(info => Date.now() - info.mtimeMs, () => 0);
      if (age > 30_000 || attempt > 200) await rm(lock, { force: true });
      else await new Promise(done => setTimeout(done, 25));
    }
  }
  try {
    const index = await readIndex(root);
    change(index);
    const temporary = join(root, "index.json.part");
    await writeFile(temporary, JSON.stringify(index, null, 2));
    await replace(temporary, join(root, "index.json"));
    // Their entries are in the index now.
    for (const name of await indexCopies(root)) await rm(join(root, name), { force: true });
    return index;
  } finally {
    await rm(lock, { force: true });
  }
}

async function readIndexFile(path) {
  try {
    const index = JSON.parse(await readFile(path, "utf8"));
    return index && typeof index === "object" && !Array.isArray(index) ? index : {};
  } catch {
    return {};
  }
}

async function indexCopies(root) {
  return (await readdir(root).catch(() => [])).filter(name => isCopyOf(name, "index.json"));
}

/**
 * The index, with what the copies made by a sync app hold: each conversation at its newest
 * version, if its subfolder is still there (one deleted since stays deleted).
 */
async function readIndex(root) {
  const index = await readIndexFile(join(root, "index.json"));
  for (const name of await indexCopies(root)) {
    for (const [key, entry] of Object.entries(await readIndexFile(join(root, name)))) {
      if (!entry || typeof entry.folder !== "string" || (index[key] && index[key].updatedAt >= entry.updatedAt)) continue;
      const folder = (() => { try { return inside(root, entry.folder); } catch { return undefined; } })();
      if (folder && folder !== root && await exists(folder)) index[key] = entry;
    }
  }
  return index;
}

/** Where Claude Code keeps its sessions: one folder per project, one .jsonl per session. */
export function claudeProjects(env = process.env, home = homedir()) {
  return join(env.CLAUDE_CONFIG_DIR || join(home, ".claude"), "projects");
}

/** Where Codex CLI keeps its sessions: ~/.codex/sessions/<year>/<month>/<day>/rollout-*.jsonl. */
export function codexSessionsDir(env = process.env, home = homedir()) {
  return join(env.CODEX_HOME || join(home, ".codex"), "sessions");
}

/** The first "cwd" and optional "id" in the first lines of a session. */
async function sessionMeta(file) {
  const handle = await open(file, "r").catch(() => undefined);
  if (!handle) return { cwd: "", id: "" };
  try {
    const buffer = Buffer.alloc(64 * 1024);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    let cwd = "";
    let id = "";
    for (const line of buffer.subarray(0, bytesRead).toString("utf8").split("\n")) {
      if (!cwd) {
        const foundCwd = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(line);
        if (foundCwd) cwd = JSON.parse('"' + foundCwd[1] + '"');
      }
      if (!id && line.includes("session_meta")) {
        const foundId = /"id":"([\w-]{1,80})"/.exec(line);
        if (foundId) id = foundId[1];
      }
      if (cwd && id) break;
    }
    return { cwd, id };
  } finally {
    await handle.close();
  }
}

/** The first "cwd" in the first lines of a session: the project's real path. */
async function projectPath(file) {
  return (await sessionMeta(file)).cwd;
}

/** Codex CLI's sessions on this computer (recursively under ~/.codex/sessions). */
export async function codexSessions(folder = codexSessionsDir()) {
  const sessions = [];
  async function walk(dir, prefix) {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const full = join(dir, entry.name);
      const rel = prefix ? prefix + "/" + entry.name : entry.name;
      if (entry.isDirectory()) {
        await walk(full, rel);
      } else if (entry.isFile() && entry.name.endsWith(".jsonl") && entry.name.startsWith("rollout-")) {
        const info = await stat(full).catch(() => undefined);
        if (!info?.size) continue;
        const meta = await sessionMeta(full);
        const project = meta.cwd ? meta.cwd.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "codex" : "codex";
        sessions.push({
          path: rel,
          project,
          cwd: meta.cwd,
          ...(meta.id ? { id: meta.id } : {}),
          size: info.size,
          modified: info.mtimeMs
        });
      }
    }
  }
  await walk(folder, "");
  return { folder, sessions };
}

/**
 * Claude Code's sessions on this computer, without their content: what the extension needs
 * to tell the new and the grown ones. Subagents' sessions (agent-*.jsonl, subfolders) are left out.
 */
export async function agentSessions(folder = claudeProjects()) {
  const sessions = [];
  for (const project of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
    if (!project.isDirectory()) continue;
    let path;
    for (const entry of await readdir(join(folder, project.name), { withFileTypes: true }).catch(() => [])) {
      if (!entry.isFile() || !entry.name.endsWith(".jsonl") || entry.name.startsWith("agent-")) continue;
      const file = join(folder, project.name, entry.name);
      const info = await stat(file).catch(() => undefined);
      if (!info?.size) continue;
      path ||= await projectPath(file);
      sessions.push({ path: project.name + "/" + entry.name, project: project.name, size: info.size, modified: info.mtimeMs });
    }
    // The project's path, read once from one of its sessions.
    for (const session of sessions) if (session.project === project.name) session.cwd = path || "";
  }
  return { folder, sessions };
}

/**
 * Moteurs (docs/moteurs.md): a model served on this computer, such as Ollama or LM Studio, through
 * its OpenAI-compatible API. Asked from here, the request has no Origin, which Ollama refuses from an
 * extension unless OLLAMA_ORIGINS says otherwise. A reply is started, then read as it is written:
 * the host answers one request at a time, and a long reply must not hold the base's writes.
 */
const chats = new Map();
let nextChat = 1;
/** A reply nobody read for this long is forgotten (its page was closed). */
const CHAT_IDLE = 10 * 60_000;

export function engineUrl(url) {
  const parsed = typeof url === "string" ? URL.parse(url) : null;
  if (!parsed || !["http:", "https:"].includes(parsed.protocol)) throw new Error("Adresse du moteur refusée");
  return parsed.href.replace(/\/$/, "");
}

/** An API's key, for one the extension's page may not call itself (version 5): sent with this request only, never kept. */
function keyHeaders(request) {
  if (request.key === undefined) return {};
  if (typeof request.key !== "string" || !request.key || /\s/.test(request.key) || request.key.length > 500) throw new Error("Clé d’API illisible");
  return { authorization: "Bearer " + request.key };
}

export async function chatModels(request, fetchImpl = fetch) {
  const response = await fetchImpl(engineUrl(request.url) + "/models", { signal: AbortSignal.timeout(15_000), headers: keyHeaders(request) });
  if (!response.ok) throw new Error("Le moteur répond " + response.status + " à la liste des modèles");
  const data = await response.json();
  return { models: (Array.isArray(data?.data) ? data.data : []).map(model => String(model?.id ?? "")).filter(Boolean) };
}

/** The text an OpenAI-compatible stream adds, event by event (« data: {...} »). */
export function streamDeltas(buffer, onEvent) {
  const lines = buffer.split("\n");
  const rest = lines.pop() ?? "";
  for (const line of lines) {
    const data = line.trim().startsWith("data:") ? line.trim().slice(5).trim() : "";
    if (!data || data === "[DONE]") continue;
    try { onEvent(JSON.parse(data)); } catch { /* a line cut by the network is joined to the next read */ }
  }
  return rest;
}

/** How hard a model thinks, as OpenAI-compatible APIs and Ollama take it: nothing else is passed on. */
const EFFORTS = new Set(["low", "medium", "high"]);

/** What an Ollama stream adds, one JSON object a line (version 7). */
export function ollamaLines(buffer, onEvent) {
  const lines = buffer.split("\n");
  const rest = lines.pop() ?? "";
  for (const line of lines) {
    if (!line.trim()) continue;
    try { onEvent(JSON.parse(line)); } catch { /* a line cut by the network is joined to the next read */ }
  }
  return rest;
}

/**
 * With numCtx (version 7), the engine is an Ollama: its OpenAI-compatible API ignores the context
 * asked and cuts at the server's, so it is asked by its own (/api/chat), with that context.
 */
export function chatStart(request, fetchImpl = fetch) {
  const ollama = Number.isSafeInteger(request.numCtx) && request.numCtx > 0 && typeof request.model === "string" && request.model;
  const url = ollama ? engineUrl(request.url).replace(/\/v1$/, "") + "/api/chat" : engineUrl(request.url) + "/chat/completions";
  if (!Array.isArray(request.messages) || !request.messages.length) throw new Error("Aucun message à envoyer");
  const headers = keyHeaders(request);
  for (const [id, job] of chats) if (Date.now() - job.touched > CHAT_IDLE) { job.controller.abort(); chats.delete(id); }
  const job = { text: "", done: false, controller: new AbortController(), touched: Date.now() };
  const id = String(nextChat++);
  chats.set(id, job);
  void (async () => {
    try {
      const response = await fetchImpl(url, {
        method: "POST", signal: job.controller.signal, headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(ollama
          ? { model: request.model, messages: request.messages, stream: true, options: { num_ctx: request.numCtx },
            ...(EFFORTS.has(request.reasoningEffort) ? { think: request.reasoningEffort } : {}) }
          : { ...(request.model ? { model: request.model } : {}), messages: request.messages, stream: true,
            ...(EFFORTS.has(request.reasoningEffort) ? { reasoning_effort: request.reasoningEffort } : {}),
            ...(request.includeUsage === true ? { stream_options: { include_usage: true } } : {}) })
      });
      if (!response.ok) throw new Error("Le moteur répond " + response.status + " : " + (await response.text().catch(() => "")).slice(0, 300));
      const decoder = new TextDecoder();
      let buffer = "";
      for await (const chunk of response.body) {
        const more = buffer + decoder.decode(chunk, { stream: true });
        if (ollama) {
          let said = "";
          buffer = ollamaLines(more, event => {
            if (typeof event?.model === "string") job.model = event.model;
            if (typeof event?.error === "string") said = event.error;
            const delta = event?.message?.content;
            if (typeof delta === "string") job.text += delta;
          });
          if (said) throw new Error(said);
          continue;
        }
        buffer = streamDeltas(more, event => {
          if (typeof event?.model === "string") job.model = event.model;
          const input = event?.usage?.prompt_tokens, output = event?.usage?.completion_tokens;
          if (Number.isSafeInteger(input) && Number.isSafeInteger(output)) job.usage = { input, output };
          const delta = event?.choices?.[0]?.delta?.content;
          if (typeof delta === "string") job.text += delta;
        });
      }
    } catch (error) {
      if (!job.controller.signal.aborted) job.error = error instanceof Error ? error.message : String(error);
    } finally {
      job.done = true;
    }
  })();
  return { chat: id };
}

export function chatRead(request) {
  const job = chats.get(String(request.chat));
  if (!job) throw new Error("Réponse inconnue ou oubliée");
  job.touched = Date.now();
  if (job.done) chats.delete(String(request.chat));
  return { text: job.text, done: job.done, ...(job.model ? { model: job.model } : {}), ...(job.usage ? { usage: job.usage } : {}), ...(job.error ? { failed: job.error } : {}) };
}

export function chatStop(request) {
  const job = chats.get(String(request.chat));
  job?.controller.abort();
  chats.delete(String(request.chat));
  return {};
}

/** One part of a file, in base64: replies may not exceed 1 MB. */
async function readPart(path, offset) {
  const file = await open(path, "r");
  try {
    const { size } = await file.stat();
    const buffer = Buffer.alloc(Math.max(0, Math.min(CHUNK, size - offset)));
    await file.read(buffer, 0, buffer.length, offset);
    return { data: buffer.toString("base64"), size, next: offset + buffer.length };
  } finally {
    await file.close();
  }
}

export async function handle(root, request, config = CONFIG) {
  switch (request.op) {
    case "hello":
      await mkdir(root, { recursive: true });
      return { version: VERSION, root };
    case "places":
      return { places: await places(config) };
    case "browse":
      return { path: await browse(request.start ?? root) };
    case "setRoot":
      return { root: await changeRoot(config, request.root) };
    case "copies": {
      // Copies of each conversation's files that a sync app made: the JSON ones are returned
      // to be merged; the others are written again from the merge, so they go.
      const found = [];
      for (const folder of await readdir(root, { withFileTypes: true }).catch(() => [])) {
        if (!folder.isDirectory() || folder.name.startsWith(".")) continue;
        for (const name of await readdir(join(root, folder.name)).catch(() => [])) {
          if (isCopyOf(name, "conversation.json")) found.push(folder.name + "/" + name);
          else if (isCopyOf(name, "conversation.md") || isCopyOf(name, "conversation.html")) await rm(join(root, folder.name, name), { force: true });
        }
      }
      return { copies: found };
    }
    case "index":
      return { index: await readIndex(root) };
    case "indexSet":
      if (typeof request.key !== "string" || !request.entry) throw new Error("Entrée invalide");
      return { index: await withIndexLock(root, index => { index[request.key] = request.entry; }) };
    case "indexRemove":
      return { index: await withIndexLock(root, index => { delete index[request.key]; }) };
    case "list": {
      const entries = await readdir(inside(root, request.path), { withFileTypes: true }).catch(error => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (!entries) return { entries: null };
      return {
        entries: entries
          .filter(entry => !entry.name.endsWith(".part") && !entry.name.startsWith("."))
          .map(entry => ({ name: entry.name, kind: entry.isDirectory() ? "directory" : "file" }))
      };
    }
    case "read":
      return readPart(inside(root, request.path), Number(request.offset) || 0);
    case "agentSessions":
      return request.agent === "codex" ? codexSessions() : agentSessions();
    case "agentRead": {
      // Only a session file of Claude Code's or Codex's folder: nothing else of the disk.
      if (typeof request.path !== "string" || !request.path.endsWith(".jsonl")) throw new Error("Chemin refusé");
      const baseDir = request.agent === "codex" ? codexSessionsDir() : claudeProjects();
      return readPart(inside(baseDir, request.path), Number(request.offset) || 0);
    }
    case "write": {
      // Parts accumulate in a .part file, renamed over the target by the last one.
      const path = inside(root, request.path);
      const temporary = path + ".part";
      await mkdir(dirname(path), { recursive: true });
      const data = Buffer.from(String(request.data ?? ""), "base64");
      if (request.append) await writeFile(temporary, data, { flag: "a" });
      else await writeFile(temporary, data);
      if (request.final) await replace(temporary, path);
      return {};
    }
    case "chatModels":
      return chatModels(request);
    case "chatStart":
      return chatStart(request);
    case "agentDetect":
      return detectAgents();
    case "agentStatus":
      return agentStatus();
    case "agentModels":
      return discoverAgentModels(request.cli);
    case "agentInstall":
      return startAgentInstall(chats, () => String(nextChat++), request);
    case "agentLogin":
      return launchAgentLogin(request);
    case "agentMcp":
      return configureAgentMcp(request);
    case "agentChatStart":
      return startAgentChat(chats, () => String(nextChat++), request, { defaultRoot: root });
    case "chatRead":
      return chatRead(request);
    case "chatStop":
      return chatStop(request);
    case "remove":
      if (!request.path) throw new Error("Chemin refusé");
      await rm(inside(root, request.path), { recursive: Boolean(request.recursive), force: true });
      return {};
    default:
      throw new Error("Opération inconnue : " + request.op);
  }
}

/** Splits stdin into native messages. */
export function messages(stream, onMessage) {
  let pending = Buffer.alloc(0);
  stream.on("data", chunk => {
    pending = Buffer.concat([pending, chunk]);
    while (pending.length >= 4) {
      const length = pending.readUInt32LE(0);
      if (pending.length < 4 + length) break;
      const body = pending.subarray(4, 4 + length);
      pending = pending.subarray(4 + length);
      onMessage(JSON.parse(body.toString("utf8")));
    }
  });
}

export function frame(message) {
  const body = Buffer.from(JSON.stringify(message), "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  return Buffer.concat([header, body]);
}

async function main() {
  let root = resolve(await loadRoot());
  // Requests run one after the other, so a file's parts are written in order.
  let queue = Promise.resolve();
  messages(process.stdin, request => {
    queue = queue.then(async () => {
      let reply;
      try {
        const result = await handle(root, request);
        // This host now serves the new folder; the browser's other hosts start on it.
        if (request.op === "setRoot") root = result.root;
        reply = { id: request.id, ...result };
      } catch (error) {
        reply = { id: request.id, error: error instanceof Error ? error.message : String(error) };
      }
      process.stdout.write(frame(reply));
    });
  });
  process.stdin.on("end", () => queue.then(() => process.exit(0)));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main();
