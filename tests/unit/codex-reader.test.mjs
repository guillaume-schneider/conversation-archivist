import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { codexSessions, codexSessionsDir, handle } from "../../host/archivist-host.mjs";
import { loadModule } from "./bundle.mjs";

const codexModule = await loadModule("src/capture/agents/codex.ts");
const htmlExporter = await loadModule("src/views/export/html-exporter.ts");
const readerRuntime = await loadModule("src/views/export/reader-runtime.ts");

function sampleCodexRollout(id = "019c1111-2222-3333-4444-555555555555") {
  return [
    {
      type: "session_meta",
      timestamp: "2026-12-24T10:00:00.000Z",
      payload: { id, cwd: "D:\\Projects\\brinfolio", git: { branch: "feat/codex" } }
    },
    {
      type: "turn_context",
      timestamp: "2026-12-24T10:00:01.000Z",
      payload: { model: "gpt-5.2-codex", cwd: "D:\\Projects\\brinfolio" }
    },
    {
      type: "response_item",
      timestamp: "2026-12-24T10:00:02.000Z",
      payload: { type: "message", role: "user", content: [{ type: "input_text", text: "<environment_context><cwd>D:\\Projects\\brinfolio</cwd></environment_context>" }] }
    },
    {
      type: "response_item",
      timestamp: "2026-12-24T10:00:03.000Z",
      payload: { type: "message", role: "user", content: [{ type: "input_text", text: "# AGENTS.md instructions for D:\\Projects\\brinfolio\nNe pas toucher dist/." }] }
    },
    {
      type: "response_item",
      timestamp: "2026-12-24T10:00:05.000Z",
      payload: { type: "message", role: "user", content: [{ type: "input_text", text: "Lance les tests unitaires et corrige le bug." }] }
    },
    {
      type: "response_item",
      timestamp: "2026-12-24T10:00:07.000Z",
      payload: { type: "reasoning", summary: [{ type: "summary_text", text: "Je vais lancer npm test." }] }
    },
    {
      type: "response_item",
      timestamp: "2026-12-24T10:00:08.000Z",
      payload: { type: "function_call", name: "shell", call_id: "call_1", arguments: JSON.stringify({ command: "npm test" }) }
    },
    {
      type: "response_item",
      timestamp: "2026-12-24T10:00:10.000Z",
      payload: { type: "function_call_output", call_id: "call_1", output: JSON.stringify({ output: "1 failing test", metadata: { exit_code: 1 } }) }
    },
    {
      type: "event_msg",
      timestamp: "2026-12-24T10:00:12.000Z",
      payload: { type: "context_compacted" }
    },
    {
      type: "response_item",
      timestamp: "2026-12-24T10:00:15.000Z",
      payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Le bug est corrigé et les tests passent." }] }
    }
  ].map(row => JSON.stringify(row)).join("\n");
}

test("readCodexSession parses a Codex CLI rollout into an archive with folded tools and thinking", () => {
  const dom = new JSDOM("<!doctype html><body></body>");
  const archive = codexModule.readCodexSession(sampleCodexRollout(), dom.window.document, "2026-12-24T10:05:00.000Z");
  assert.ok(archive);
  assert.equal(archive.provider, "codex");
  assert.equal(archive.key, "codex:019c1111-2222-3333-4444-555555555555");
  assert.equal(archive.conversation.title, "Lance les tests unitaires et corrige le bug.");
  assert.equal(archive.conversation.project, "brinfolio");
  assert.equal(archive.conversation.branch, "feat/codex");
  assert.equal(archive.messages.length, 2, "boilerplate user prompts skipped");
  assert.equal(archive.messages[0].role, "user");
  assert.equal(archive.messages[1].role, "assistant");
  assert.equal(archive.messages[1].model, "gpt-5.2-codex");
  assert.match(archive.messages[1].html, /class="agent-thinking"/);
  assert.match(archive.messages[1].html, /class="agent-tool failed" data-tool="shell"/);
  assert.match(archive.messages[1].html, /class="agent-output"/);
  assert.match(archive.messages[1].html, /Contexte compacté par Codex/);
  assert.match(archive.messages[1].text, /\[shell : npm test\]/);
  assert.match(archive.messages[1].text, /Le bug est corrigé/);
});

test("host lists Codex CLI sessions recursively and restricts agentRead to its folder", async t => {
  const home = mkdtempSync(join(tmpdir(), "brinfolio-codex-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const prev = process.env.CODEX_HOME;
  process.env.CODEX_HOME = home;
  t.after(() => { if (prev === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = prev; });

  const dayDir = join(codexSessionsDir(), "2026", "12", "24");
  mkdirSync(dayDir, { recursive: true });
  const fileName = "rollout-2026-12-24T10-00-00-019c1111.jsonl";
  writeFileSync(join(dayDir, fileName), sampleCodexRollout());
  writeFileSync(join(dayDir, "notes.txt"), "ignored");

  const { sessions } = await codexSessions();
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].path, "2026/12/24/" + fileName);
  assert.equal(sessions[0].project, "brinfolio");
  assert.equal(sessions[0].cwd, "D:\\Projects\\brinfolio");
  assert.equal(sessions[0].id, "019c1111-2222-3333-4444-555555555555");

  const viaHandle = await handle(home, { op: "agentSessions", agent: "codex" });
  assert.equal(viaHandle.sessions.length, 1);

  const part = await handle(home, { op: "agentRead", agent: "codex", path: "2026/12/24/" + fileName, offset: 0 });
  assert.equal(Buffer.from(part.data, "base64").toString("utf8"), sampleCodexRollout());

  await assert.rejects(handle(home, { op: "agentRead", agent: "codex", path: "../secret.jsonl", offset: 0 }), /Chemin refusé/);
  await assert.rejects(handle(home, { op: "agentRead", agent: "codex", path: "2026/12/24/notes.txt", offset: 0 }), /Chemin refusé/);
});

test("reader shows « Masquer le travail » only for agent sessions and toggles .hide-agent-work", () => {
  const dom = new JSDOM("<!doctype html><body></body>", { url: "https://example.test/" });
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevLS = globalThis.localStorage;
  globalThis.document = dom.window.document;
  globalThis.window = dom.window;
  globalThis.localStorage = dom.window.localStorage;
  try {
    const archive = codexModule.readCodexSession(sampleCodexRollout(), dom.window.document, "2026-12-24T10:05:00.000Z");
    const html = htmlExporter.exportHtml(archive);
    assert.match(html, /\.agent-tool > summary strong/);
    assert.match(html, /\.thread\.hide-agent-work/);

    const view = new JSDOM(html, { url: "https://example.test/" });
    globalThis.document = view.window.document;
    globalThis.window = view.window;
    globalThis.localStorage = view.window.localStorage;

    const main = view.window.document.querySelector("main");
    const thread = view.window.document.querySelector(".thread");
    const controls = readerRuntime.readerControls(main, thread);

    const toggle = thread.querySelector(".toggle-work");
    assert.ok(toggle, "toggle button injected for agent session");
    assert.equal(toggle.textContent, "Masquer le travail");
    assert.equal(toggle.getAttribute("aria-pressed"), "false");
    assert.equal(thread.classList.contains("hide-agent-work"), false);

    toggle.click();
    assert.equal(toggle.textContent, "Afficher le travail");
    assert.equal(toggle.getAttribute("aria-pressed"), "true");
    assert.equal(thread.classList.contains("hide-agent-work"), true);
    assert.equal(view.window.localStorage.getItem("archivist.reader.hide-work"), "true");

    // Switching to a plain conversation (no .agent-tool / .agent-thinking) removes the button.
    thread.querySelectorAll(".agent-tool, .agent-thinking, .agent-compacted").forEach(el => el.remove());
    controls.refresh([]);
    assert.equal(thread.querySelector(".toggle-work"), null);
    assert.equal(thread.classList.contains("hide-agent-work"), false);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.localStorage = prevLS;
  }
});
