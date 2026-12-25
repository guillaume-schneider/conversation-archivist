import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { agentStatus, buildAgentCommand, configureAgentMcp, discoverAgentModels, formatAgentPrompt, parseAgentLine, parseAgyCatalog, startAgentChat, startAgentInstall } from "../../host/agent-runner.mjs";
import { loadModule } from "./bundle.mjs";

const engineCore = await loadModule("src/engines/engine.ts");
const engineData = await loadModule("src/data/engines.ts");
const agentSessionMod = await loadModule("src/views/library/agent-session.ts");
const enginesUi = await loadModule("src/views/library/engines.ts");

test("agent-runner formats prompts, builds read-only/write CLI commands and parses streaming JSONL", () => {
  assert.equal(formatAgentPrompt([{ role: "user", content: "Bonjour" }]), "Bonjour");
  const multi = formatAgentPrompt([
    { role: "system", content: "Sois concis." },
    { role: "user", content: "Q1" },
    { role: "assistant", content: "R1" },
    { role: "user", content: "Q2" }
  ]);
  assert.match(multi, /Instructions :\nSois concis\./);
  assert.match(multi, /Utilisateur :\nQ1/);
  assert.match(multi, /Question actuelle :\nQ2/);

  const claudeRo = buildAgentCommand("claude", { model: "sonnet" });
  assert.equal(claudeRo.command, "claude");
  assert.ok(claudeRo.args.includes("plan"));
  assert.ok(claudeRo.args.includes("--model") && claudeRo.args.includes("sonnet"));

  const claudeRw = buildAgentCommand("claude", { write: true });
  assert.ok(claudeRw.args.includes("acceptEdits"));

  const codexRo = buildAgentCommand("codex", { model: "gpt-5.2-codex" });
  assert.equal(codexRo.command, "codex");
  assert.ok(codexRo.args.includes("read-only"));
  assert.ok(codexRo.args.includes("-m") && codexRo.args.includes("gpt-5.2-codex"));
  assert.equal(codexRo.args[codexRo.args.length - 1], "-");

  assert.deepEqual(
    parseAgentLine("claude", JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: "Salut" } })),
    { delta: "Salut" }
  );
  assert.deepEqual(
    parseAgentLine("claude", JSON.stringify({ type: "result", result: "Final", usage: { input_tokens: 10, output_tokens: 5 } })),
    { finalText: "Final", usage: { input: 10, output: 5 } }
  );
  assert.deepEqual(
    parseAgentLine("codex", JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "Réponse Codex" } })),
    { text: "Réponse Codex" }
  );
  assert.deepEqual(
    parseAgentLine("codex", JSON.stringify({ type: "turn.completed", usage: { input_tokens: 42, output_tokens: 12 } })),
    { usage: { input: 42, output: 12 } }
  );
});

test("startAgentChat streams stdout into chats map and kills child on abort", async () => {
  const chats = new Map();
  let killed = false;
  let receivedStdin = "";
  const fakeSpawn = () => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdin.on("data", chunk => { receivedStdin += chunk.toString("utf8"); });
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => { killed = true; child.emit("close", 0); };
    setTimeout(() => {
      child.stdout.write(JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: "Bonjour " } }) + "\n");
      child.stdout.write(JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: "monde !" } }) + "\n");
      child.stdout.write(JSON.stringify({ type: "result", usage: { input_tokens: 20, output_tokens: 8 } }) + "\n");
      child.emit("close", 0);
    }, 10);
    return child;
  };

  const { chat } = await startAgentChat(chats, () => "c1", {
    cli: "claude",
    messages: [{ role: "user", content: "Dis bonjour" }]
  }, { spawnImpl: fakeSpawn });

  await new Promise(resolve => setTimeout(resolve, 40));
  const job = chats.get(chat);
  assert.equal(job.done, true);
  assert.equal(job.text, "Bonjour monde !");
  assert.deepEqual(job.usage, { input: 20, output: 8 });
  assert.equal(receivedStdin, "Dis bonjour");

  // Abort kills running process.
  const { chat: c2 } = await startAgentChat(chats, () => "c2", {
    cli: "codex",
    messages: [{ role: "user", content: "Long" }]
  }, {
    spawnImpl: () => {
      const child = new EventEmitter();
      child.stdin = new PassThrough();
      child.stdout = new PassThrough();
      child.stderr = new PassThrough();
      child.kill = () => { killed = true; };
      return child;
    }
  });
  chats.get(c2).controller.abort();
  assert.equal(killed, true);
});

test("agent engine validation, capabilities and AgentSession streaming over host", async () => {
  const valid = engineData.cleanEngine({ id: "own:cc", name: "Claude Code", kind: "agent", agentCli: "claude", model: "sonnet" });
  assert.ok(valid);
  assert.equal(valid.agentCli, "claude");
  assert.equal(valid.agentWrite, undefined);
  assert.equal(engineCore.capabilities(valid).background, true);
  assert.equal(engineCore.capabilities(valid).leavesDevice, true);
  assert.equal(enginesUi.canAnswer(valid), true);
  assert.equal(engineData.cleanEngine({ id: "own:bad", name: "Bad", kind: "agent" }), undefined);

  // AgentSession against a mock host (version 9).
  let pollCount = 0;
  const mockHost = {
    version: 9,
    async request(op) {
      if (op === "agentChatStart") return { chat: "42" };
      if (op === "chatRead") {
        pollCount++;
        if (pollCount === 1) return { text: "Analyse ", done: false };
        return { text: "Analyse terminée.", done: true, model: "claude-sonnet", usage: { input: 50, output: 15 } };
      }
      return {};
    }
  };
  const session = new agentSessionMod.AgentSession(valid, async () => mockHost);
  const phases = [];
  const outcome = await session.reply("Vérifie le code", step => phases.push(step.phase));
  assert.equal(outcome.status, "done");
  assert.equal(outcome.markdown, "Analyse terminée.");
  assert.equal(outcome.model, "claude-sonnet");
  assert.deepEqual(outcome.usage, { input: 50, output: 15 });
  assert.ok(phases.includes("writing"));

  // Host too old gives clear upgrade message.
  const oldSession = new agentSessionMod.AgentSession(valid, async () => ({ version: 8, request: async () => ({}) }));
  const failed = await oldSession.reply("Test", () => {});
  assert.equal(failed.status, "failed");
  assert.match(failed.reason, /version 9/);
});

test("discoverAgentModels scans local sessions and AgentSession.models surfaces real versions", async t => {
  const dir = mkdtempSync(join(tmpdir(), "brinfolio-models-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const proj = join(dir, "D--Projects-demo");
  mkdirSync(proj, { recursive: true });
  writeFileSync(join(proj, "s1.jsonl"), [
    JSON.stringify({ type: "assistant", message: { model: "claude-sonnet-5-6" } }),
    JSON.stringify({ type: "assistant", message: { model: "<synthetic>" } }),
    JSON.stringify({ type: "assistant", message: { model: "claude-opus-5-5" } })
  ].join("\n"));

  const found = await discoverAgentModels("claude", { claudeDir: dir });
  assert.deepEqual(found.models, ["claude-opus-5-5", "claude-sonnet-5-6"]);

  const engine = engineData.cleanEngine({ id: "own:cc", name: "Claude Code", kind: "agent", agentCli: "claude" });
  const session = new agentSessionMod.AgentSession(engine, async () => ({
    version: 9,
    async request(op) {
      if (op === "agentModels") return found;
      return {};
    }
  }));
  const menu = await session.models();
  assert.ok(menu.models.some(m => m.label === "Sonnet 5.6"));
  assert.ok(menu.models.some(m => m.label === "Opus 5.5"));
  assert.equal(menu.models.filter(m => /sonnet/i.test(m.label)).length, 1, "no duplicate Sonnet tile");
  assert.ok(buildAgentCommand("claude", { model: "Sonnet 5.6" }).args.includes("claude-sonnet-5-6"));

  // Antigravity CLI (agy) command, streaming parser, and legacy "gemini" migration.
  const agyCmd = buildAgentCommand("agy", { model: "Gemini Neon", effort: "high", write: true, prompt: "Bonjour" });
  assert.equal(agyCmd.command, "agy");
  assert.ok(agyCmd.args.includes("--output-format") && agyCmd.args.includes("stream-json"));
  assert.ok(agyCmd.args.includes("--disable-slash-commands"));
  assert.ok(agyCmd.args.includes("--mode") && agyCmd.args.includes("accept-edits"));
  assert.ok(agyCmd.args.includes("--dangerously-skip-permissions"));
  assert.ok(agyCmd.args.includes("--model") && agyCmd.args.includes("Gemini Neon (High)"));
  assert.ok(agyCmd.args.includes("-p") && agyCmd.args.includes("Bonjour"));
  const agyRo = buildAgentCommand("agy", { model: "Gemini Helium", prompt: "test" });
  assert.ok(!agyRo.args.includes("plan"), "read-only agy should not trigger /plan slash command");
  const agyCarbonClamp = buildAgentCommand("agy", { model: "Gemini Carbon", effort: "xhigh", prompt: "test" });
  assert.ok(agyCarbonClamp.args.includes("Gemini Carbon (High)"), "xhigh clamps to High on models without XHigh");
  const agyCatalog = parseAgyCatalog([
    "gemini-4-neon-low\tGemini Neon (Low)",
    "gemini-4-neon-xhigh\tGemini Neon (XHigh)",
    "gemini-4-carbon-low\tGemini Carbon (Low)",
    "gemini-4-carbon-high\tGemini Carbon (High)",
    "gemini-pro-orchestrator-neon\tOrchestrator (Neon)"
  ].join("\n"));
  assert.deepEqual(agyCatalog.models, ["Gemini Neon", "Gemini Carbon", "Orchestrator (Neon)"]);
  assert.deepEqual(agyCatalog.efforts["Gemini Neon"], ["low", "xhigh"]);
  assert.deepEqual(agyCatalog.efforts["Gemini Carbon"], ["low", "high"]);
  assert.deepEqual(agyCatalog.efforts["Orchestrator (Neon)"], []);
  assert.deepEqual(
    parseAgentLine("agy", JSON.stringify({ event: "init", init: { model: "Gemini Helium (High)" } })),
    { model: "Gemini Helium (High)" }
  );
  assert.deepEqual(
    parseAgentLine("agy", JSON.stringify({ event: "step_update", step_update: { step_type: "agent_response", text_delta: "Hello" } })),
    { delta: "Hello" }
  );
  assert.deepEqual(
    parseAgentLine("agy", JSON.stringify({ event: "result", result: { status: "SUCCESS", response: "Hello\n", usage: { input_tokens: 15, output_tokens: 7 } } })),
    { finalText: "Hello\n", usage: { input: 15, output: 7 } }
  );
  const agyEngine = engineData.cleanEngine({ id: "own:agy", name: "Antigravity CLI", kind: "agent", agentCli: "agy" });
  assert.ok(agyEngine);
  assert.equal(agyEngine.agentCli, "agy");
  const migrated = engineData.cleanEngine({ id: "own:old-gem", name: "Gemini CLI", kind: "agent", agentCli: "gemini" });
  assert.equal(migrated.agentCli, "agy", "legacy gemini cli engine migrates to agy");
});

test("configureAgentMcp, agentStatus and startAgentInstall manage CLI setup cleanly", async t => {
  const home = mkdtempSync(join(tmpdir(), "brinfolio-home-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const mcpPath = join(home, "brinfolio-mcp.mjs");

  // Configure MCP for all three CLIs in isolated home dir.
  const cRes = await configureAgentMcp({ cli: "claude" }, { home, env: {}, nodePath: "node", mcpPath });
  assert.equal(cRes.configured, true);
  assert.equal(JSON.parse(readFileSync(join(home, ".claude.json"), "utf8")).mcpServers.brinfolio.args[0], mcpPath);

  const xRes = await configureAgentMcp({ cli: "codex" }, { home, env: {}, nodePath: "node", mcpPath });
  assert.equal(xRes.configured, true);
  assert.match(readFileSync(join(home, ".codex", "config.toml"), "utf8"), /\[mcp_servers\.brinfolio\]/);

  const aRes = await configureAgentMcp({ cli: "agy" }, { home, env: {}, nodePath: "node", mcpPath });
  assert.equal(aRes.configured, true);
  assert.equal(JSON.parse(readFileSync(join(home, ".gemini", "config", "mcp_config.json"), "utf8")).mcpServers.brinfolio.args[0], mcpPath);

  // agentStatus detects MCP configured + auth files.
  mkdirSync(join(home, ".codex"), { recursive: true });
  writeFileSync(join(home, ".codex", "auth.json"), '{"token":"ok"}');
  const status = await agentStatus({
    home,
    env: {},
    execImpl: (_bin, args, _opts, cb) => cb(null, args[0] === "codex" ? "C:\\codex.cmd\n" : "", "")
  });
  const codex = status.agents.find(a => a.cli === "codex");
  assert.equal(codex.installed, true);
  assert.equal(codex.loggedIn, true);
  assert.equal(codex.mcpConnected, true);

  // startAgentInstall rejects unknown cli and runs official installer for agy.
  const chats = new Map();
  await assert.rejects(startAgentInstall(chats, () => "x", { cli: "evil" }), /inconnu/);
  let spawnedArgs = [];
  const { chat } = await startAgentInstall(chats, () => "i1", { cli: "agy" }, {
    spawnImpl: (_cmd, args) => {
      spawnedArgs = args;
      const child = new EventEmitter();
      child.stdout = new PassThrough();
      child.stderr = new PassThrough();
      setTimeout(() => { child.stdout.write("agy installed\n"); child.emit("close", 0); }, 5);
      return child;
    }
  });
  assert.ok(spawnedArgs.some(a => /antigravity\.google\/cli\/install/.test(a)));
  await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(chats.get(chat).done, true);
  assert.match(chats.get(chat).text, /agy installed/);
});
