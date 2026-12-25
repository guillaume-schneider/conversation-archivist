import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "vite";
import { brinfolioPlugins } from "../../scripts/brinfolio-plugins.mjs";

const bundle = await build({
  configFile: false, logLevel: "silent",
  plugins: [
    brinfolioPlugins({ plugins: "web-relay" }),
    {
      name: "engines-fixture",
      resolveId(id) { if (id === "fixture") return id; },
      load(id) {
        if (id === "fixture") return [
          'import "/src/plugins/library-host.ts";',
          'export * from "/src/engines/engine.ts";'
        ].join("\n");
      }
    }
  ],
  build: { write: false, rollupOptions: {
    input: "fixture", preserveEntrySignatures: "strict",
    output: { format: "es", inlineDynamicImports: true }
  } }
});
const api = await import("data:text/javascript;base64," + Buffer.from(bundle.output[0].code).toString("base64"));

test("each site gives a relay engine named as the site", () => {
  assert.deepEqual(api.implicitEngines().map(e => [e.id, e.name, e.kind, e.site]), [
    ["relay:chatgpt", "ChatGPT", "relay", "chatgpt"], ["relay:claude", "Claude", "relay", "claude"], ["relay:gemini", "Gemini", "relay", "gemini"], ["relay:deepseek", "DeepSeek", "relay", "deepseek"], ["relay:perplexity", "Perplexity", "relay", "perplexity"], ["relay:mistral", "Mistral", "relay", "mistral"]
  ]);
});

test("capabilities follow the kind and the address", () => {
  assert.deepEqual(api.capabilities(api.relayEngine("claude")),
    { leavesDevice: true, keepsDialogue: true, structured: false, background: false, cost: false });
  const local = { id: "q", name: "Qwen3 4B local", kind: "openai", url: "http://localhost:11434/v1" };
  assert.deepEqual(api.capabilities(local), { leavesDevice: false, keepsDialogue: false, structured: true, background: true, cost: false });
  assert.equal(api.capabilities({ ...local, url: "http://127.0.0.1:1234/v1" }).leavesDevice, false);
  assert.equal(api.capabilities({ ...local, url: "https://api.mistral.ai/v1" }).leavesDevice, true);
  assert.equal(api.capabilities({ ...local, url: "http://localhost.example.org/v1" }).leavesDevice, true);
  assert.equal(api.capabilities({ id: "a", name: "Sonnet", kind: "anthropic", url: "https://api.anthropic.com" }).cost, true);
});

test("an answer from before engines reads as its site's relay", () => {
  assert.deepEqual(api.answerEngine({ site: "gemini" }), { id: "relay:gemini", name: "Gemini", kind: "relay" });
  assert.equal(api.answerName({ site: "claude", engine: { id: "relay:opus", name: "Opus via claude.ai", kind: "relay" } }), "Opus via claude.ai");
});

test("an engine copy is checked when read", () => {
  assert.ok(api.validEngineRef({ id: "relay:claude", name: "Claude", kind: "relay" }));
  for (const bad of [null, "relay:claude", { id: "relay:claude", name: "", kind: "relay" },
    { id: "relay:claude", name: "Claude", kind: "ftp" }, { id: "a b", name: "Claude", kind: "relay" }]) assert.ok(!api.validEngineRef(bad), JSON.stringify(bad));
});
