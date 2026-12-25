import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { buildAgentCommand, formatAgentPrompt, parseAgentLine, startAgentChat } from "../../host/agent-runner.mjs";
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
