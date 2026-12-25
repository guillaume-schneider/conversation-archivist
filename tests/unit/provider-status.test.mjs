import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "vite";
import { JSDOM } from "jsdom";

const bundle = await build({
  configFile: false, logLevel: "silent",
  build: { write: false, rollupOptions: {
    input: "src/capture/relay.ts", preserveEntrySignatures: "strict",
    output: { format: "iife", name: "api", inlineDynamicImports: true }
  } }
});
const code = bundle.output.find(item => item.type === "chunk").code;

test("the relay distinguishes account, guest, login, challenge and missing composer without sending", () => {
  for (const [provider, url, composer, account] of [
    ["chatgpt", "https://chatgpt.com/", '<textarea id="prompt-textarea"></textarea>', '<button data-testid="profile-button">Compte</button>'],
    ["claude", "https://claude.ai/new", '<div data-testid="chat-input" contenteditable="true"></div>', '<button data-testid="user-menu">Compte</button>'],
    ["gemini", "https://gemini.google.com/app", '<div class="ql-editor" contenteditable="true"></div>', '<a aria-label="Compte Google">Compte</a>']
  ]) {
    const w = new JSDOM("<body></body>", { url, runScripts: "outside-only" }).window;
    try {
      const api = w.eval(code + ";api");
      w.document.body.innerHTML = composer + account;
      assert.equal(api.relayConnection(provider).status, "connected");
      w.document.body.innerHTML = composer;
      assert.equal(api.relayConnection(provider).status, "unknown");
      if (provider === "claude") {
        w.document.body.innerHTML = composer + '<button data-testid="model-selector-dropdown" aria-label="Model: Sonnet">Sonnet</button>';
        assert.equal(api.relayConnection(provider).status, "connected", "Claude's real composer and model picker are enough without a profile button");
      }
      w.document.body.innerHTML = composer + '<header><button>Se connecter</button></header>';
      assert.equal(api.relayConnection(provider).status, "login", "even a guest composer can be available");
      w.document.body.innerHTML = composer + account + '<form id="challenge-form"></form>';
      assert.equal(api.relayConnection(provider).status, "verification");
      w.document.body.innerHTML = '<p>Chargement…</p>';
      assert.equal(api.relayConnection(provider).status, "unavailable");
    } finally { w.close(); }
  }
});

test("an available composer with an unconfirmed account finishes quickly", async () => {
  const built = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, rollupOptions: {
      input: "src/views/library/relay.ts", preserveEntrySignatures: "strict",
      output: { format: "iife", name: "api", inlineDynamicImports: true }
    } }
  });
  const w = new JSDOM("", { url: "https://archivist.test/", runScripts: "outside-only" }).window;
  let closed = false;
  w.chrome = {
    windows: {
      create: async options => {
        assert.equal(options.focused, false);
        return { id: 1, tabs: [{ id: 2 }] };
      },
      remove: async () => { closed = true; }
    },
    tabs: {
      query: async () => [],
      get: async () => ({ id: 2, url: "https://claude.ai/new" }),
      sendMessage: async (_, message) => {
        assert.equal(message.type, "ARCHIVIST_RELAY_CONNECTION");
        return { status: "unknown", detail: "Zone de saisie disponible" };
      }
    }
  };
  const { RelaySession } = w.eval(built.output.find(item => item.type === "chunk").code + ";api");
  const session = RelaySession.fresh("claude");
  try {
    const start = Date.now();
    assert.equal((await session.checkConnection()).status, "unknown");
    assert.ok(Date.now() - start < 8_000, "the full twenty-second load timeout is unnecessary");
  } finally {
    await session.end();
    w.close();
  }
  assert.equal(closed, true);
});
