import { test } from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { build } from "vite";
import { JSDOM } from "jsdom";

const bundle = await build({
  configFile: false, logLevel: "silent",
  plugins: [{
    name: "provider-keys-fixture",
    resolveId(id) { if (id === "fixture") return id; },
    load(id) { if (id === "fixture") return [
      'export * from "/src/engines/api-providers.ts";',
      'export { directApis, isDirectApi } from "/src/engines/engine.ts";',
      'export * from "/src/engines/keys.ts";',
      'export { AnthropicSession } from "/src/views/library/anthropic-session.ts";',
      'export { OpenAiSession } from "/src/views/library/openai-session.ts";'
    ].join("\n"); }
  }],
  build: { write: false, rollupOptions: { input: "fixture", preserveEntrySignatures: "strict",
    output: { format: "es", inlineDynamicImports: true } } }
});
const api = await import("data:text/javascript;base64," + Buffer.from(bundle.output[0].code).toString("base64"));

function installStorage(initial = {}) {
  const stored = structuredClone(initial);
  globalThis.chrome = {
    storage: {
      local: {
        get: async name => ({ [name]: stored[name] }),
        set: async items => { Object.assign(stored, structuredClone(items)); }
      }
    }
  };
  return stored;
}

test("normalized API providers drive directApis and match URLs by origin", () => {
  assert.deepEqual(api.directApis, api.API_PROVIDERS.map(p => p.origin));
  assert.equal(api.apiProviderForUrl("https://api.anthropic.com/v1")?.id, "anthropic");
  assert.equal(api.apiProviderForUrl("https://api.openai.com/v1/")?.id, "openai");
  assert.equal(api.apiProviderForUrl("https://api.mistral.ai/v1/chat/completions")?.id, "mistral");
  assert.equal(api.apiProviderForUrl("https://generativelanguage.googleapis.com/v1beta/openai")?.id, "gemini");
  assert.equal(api.apiProviderForUrl("https://api.together.xyz/v1"), undefined);
  assert.equal(api.apiProviderForUrl("not-a-url"), undefined);
  assert.equal(api.isDirectApi("https://api.mistral.ai/v1"), true);
  assert.equal(api.isDirectApi("https://api.together.xyz/v1"), false);
});

test("provider keys are stored locally, validated, and resolve with per-engine override precedence", async () => {
  const stored = installStorage();
  const mistralA = { id: "own:m1", name: "Mistral Large", kind: "openai", url: "https://api.mistral.ai/v1", model: "mistral-large-latest", usesKey: true };
  const mistralB = { id: "own:m2", name: "Mistral Small", kind: "openai", url: "https://api.mistral.ai/v1", model: "mistral-small-latest", usesKey: true };
  const custom = { id: "own:c1", name: "Custom", kind: "openai", url: "https://api.together.xyz/v1", model: "m", usesKey: true };

  await assert.rejects(api.setProviderKey("mistral", "sk bad"), /un seul mot/);
  await api.setProviderKey("mistral", "  sk-mistral-shared  ");
  assert.equal(await api.providerKey("mistral"), "sk-mistral-shared");
  assert.deepEqual([...await api.keyedProviders()], ["mistral"]);

  assert.equal(await api.resolveEngineKey(mistralA), "sk-mistral-shared");
  assert.equal(await api.resolveEngineKey(mistralB), "sk-mistral-shared");
  assert.equal(await api.resolveEngineKey(custom), undefined);

  await api.setEngineKey(mistralB.id, "sk-mistral-override");
  assert.equal(await api.resolveEngineKey(mistralA), "sk-mistral-shared");
  assert.equal(await api.resolveEngineKey(mistralB), "sk-mistral-override");

  const ownSet = await api.keyedEngines();
  const providerSet = await api.keyedProviders();
  assert.equal(api.engineKeySource(mistralA, ownSet, providerSet), "provider");
  assert.equal(api.engineKeySource(mistralB, ownSet, providerSet), "engine");
  assert.equal(api.engineKeySource(custom, ownSet, providerSet), undefined);

  await api.forgetProviderKey("mistral");
  assert.equal(await api.resolveEngineKey(mistralA), undefined);
  assert.equal(await api.resolveEngineKey(mistralB), "sk-mistral-override");
  assert.deepEqual(stored.providerKeys, {});
});

test("API sessions resolve shared provider keys automatically and prefer engine overrides", async () => {
  installStorage({
    providerKeys: { anthropic: "sk-ant-shared", openai: "sk-oai-shared" },
    engineKeys: { "own:oai-custom": "sk-oai-override" }
  });
  const seen = [];
  const fetchMock = async (url, init) => {
    seen.push([url, init.headers]);
    return Response.json({ data: [{ id: "m1" }] });
  };

  const claude = { id: "own:ant-1", name: "Claude API", kind: "anthropic", url: "https://api.anthropic.com/v1", usesKey: true };
  await new api.AnthropicSession(claude, fetchMock).models();
  assert.equal(seen[0][1]["x-api-key"], "sk-ant-shared");

  const oaiShared = { id: "own:oai-1", name: "GPT Shared", kind: "openai", url: "https://api.openai.com/v1", usesKey: true };
  await new api.OpenAiSession(oaiShared, async () => undefined, fetchMock).models();
  assert.equal(seen[1][1].authorization, "Bearer sk-oai-shared");

  const oaiOverride = { id: "own:oai-custom", name: "GPT Override", kind: "openai", url: "https://api.openai.com/v1", usesKey: true };
  await new api.OpenAiSession(oaiOverride, async () => undefined, fetchMock).models();
  assert.equal(seen[2][1].authorization, "Bearer sk-oai-override");

  const mistralMissing = { id: "own:m-none", name: "Mistral", kind: "openai", url: "https://api.mistral.ai/v1", usesKey: true };
  await assert.rejects(
    new api.OpenAiSession(mistralMissing, async () => undefined, fetchMock).models(),
    /Clés d’API par fournisseur \(Mistral\)/
  );
});

test("Paramètres → Moteurs: shared provider key slot activates matching API engines and provider dropdown fills URL", async () => {
  const built = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, rollupOptions: {
      input: "src/views/library/engine-settings.ts", preserveEntrySignatures: "strict",
      output: { format: "iife", name: "api", inlineDynamicImports: true }
    } }
  });
  const w = new JSDOM("<body><div id=card></div></body>", { url: "https://archivist.test/", runScripts: "outside-only" }).window;
  w.indexedDB = indexedDB;
  w.IDBKeyRange = IDBKeyRange;
  w.structuredClone = structuredClone;
  w.navigator.locks = { request: (_, options, callback) => callback({}) };
  w.confirm = () => true;
  const stored = {};
  w.chrome = { storage: { local: { get: async name => ({ [name]: stored[name] }), set: async items => { Object.assign(stored, structuredClone(items)); } } } };

  const ui = w.eval(built.output.find(item => item.type === "chunk").code + ";api");
  const card = w.document.getElementById("card");
  await ui.renderEngineSettings(card);

  // Initially 0 / 8 keys: the disclosure section starts collapsed cleanly.
  const disclosure = card.querySelector(".provider-keys-disclosure");
  assert.ok(disclosure, "provider keys section uses a disclosure");
  assert.equal(disclosure.open, false, "collapsed by default when no key is set");

  // Save a shared Mistral key in the dedicated provider card (matching engine-item cards).
  disclosure.open = true;
  const mistralRow = card.querySelector('.provider-key-row[data-provider-id="mistral"]');
  assert.ok(mistralRow, "Mistral has a dedicated slot");
  assert.ok(mistralRow.querySelector(".engine-icon svg.provider-icon"), "Mistral card renders its brand icon");
  assert.ok(card.querySelector('.provider-key-row[data-provider-id="anthropic"] .engine-icon svg.provider-icon'), "Anthropic card renders its brand icon");
  assert.ok(card.querySelector('.provider-key-row[data-provider-id="openai"] .engine-icon svg.provider-icon'), "OpenAI card renders its brand icon");
  mistralRow.querySelector(".engine-edit").click();
  mistralRow.querySelector("input").value = "sk-mistral-shared";
  mistralRow.querySelector("form").dispatchEvent(new w.Event("submit", { cancelable: true }));
  for (let i = 0; i < 50 && !card.querySelector(".engine-status")?.textContent.includes("Mistral"); i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(stored.providerKeys.mistral, "sk-mistral-shared");
  assert.equal(card.querySelector(".provider-keys-disclosure").open, true, "auto-opens when at least one key is stored");

  // Create an API engine using the 3-tile genre selector and the visual provider tile grid.
  [...card.querySelectorAll("button")].find(b => b.textContent === "Nouveau moteur").click();
  assert.equal(card.querySelectorAll(".engine-genre").length, 3, "only 3 simplified genre tiles");
  assert.equal(card.querySelectorAll(".provider-tile").length, 9, "8 normalized providers + Autre API");
  const control = label => [...card.querySelectorAll("label")].find(l => l.firstChild.textContent === label).querySelector("input, select");
  control("Genre").value = "api";
  control("Genre").dispatchEvent(new w.Event("change"));
  card.querySelector('.provider-tile[data-provider-tile="mistral"]').click();
  assert.equal(control("Adresse").value, "https://api.mistral.ai/v1");
  assert.equal(control("Nom").value, "Mistral API", "auto-suggests engine name");
  assert.equal(card.querySelector(".engine-advanced").open, false, "advanced options stay collapsed for known providers");
  assert.equal(card.querySelector(".engine-shared-banner").hidden, false, "reassuring shared key banner is shown");
  assert.match(card.querySelector(".engine-shared-banner").textContent, /Clé partagée Mistral enregistrée/);
  control("Nom").value = "Mistral Large";
  control("Modèle").value = "mistral-large-latest";

  card.querySelector("form").dispatchEvent(new w.Event("submit", { cancelable: true }));
  for (let i = 0; i < 50 && !card.querySelector('[data-group="api"]')?.textContent.includes("Mistral Large"); i++) await new Promise(r => setTimeout(r, 10));
  assert.match(card.querySelector('[data-group="api"]').textContent, /Mistral Large.*clé partagée \(Mistral\)/s);
  assert.equal(stored.engineKeys, undefined, "no per-engine key needed");

  // Forgetting the shared key switches the engine badge to missing.
  card.querySelector('.provider-key-row[data-provider-id="mistral"] .engine-delete').click();
  for (let i = 0; i < 50 && !/clé à saisir sur cet appareil/.test(card.querySelector('[data-group="api"]').textContent); i++) await new Promise(r => setTimeout(r, 10));
  assert.match(card.querySelector('[data-group="api"]').textContent, /Mistral Large.*clé à saisir sur cet appareil/s);

  // Typing a key directly in the new engine form shares it by default with the provider.
  [...card.querySelectorAll("button")].find(b => b.textContent === "Nouveau moteur").click();
  control("Genre").value = "api";
  control("Genre").dispatchEvent(new w.Event("change"));
  card.querySelector('.provider-tile[data-provider-tile="anthropic"]').click();
  assert.equal(control("Adresse").value, "https://api.anthropic.com/v1");
  assert.equal(control("Nom").value, "Claude API");
  assert.equal(card.querySelector(".engine-share-check input").checked, true);
  control("Clé d’API").value = "sk-ant-via-form";
  card.querySelector("form").dispatchEvent(new w.Event("submit", { cancelable: true }));
  for (let i = 0; i < 50 && !card.querySelector('[data-group="api"]')?.textContent.includes("Claude API"); i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(stored.providerKeys.anthropic, "sk-ant-via-form");
  assert.match(card.querySelector('[data-group="api"]').textContent, /Claude API.*clé partagée \(Anthropic \(Claude\)\)/s);
});
