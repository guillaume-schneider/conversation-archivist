import { test } from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { build } from "vite";
import { JSDOM } from "jsdom";

const bundle = await build({
  configFile: false, logLevel: "silent",
  plugins: [{
    name: "engine-store",
    resolveId(id) { if (id === "fixture") return id; },
    load(id) { if (id === "fixture") return [
      'export * from "/src/data/engines.ts";',
      'export {getSetting,setSetting} from "/src/data/store.ts";',
      'export {MemoryFolder} from "/src/sync/memory-folder.ts";'
    ].join("\n"); }
  }],
  build: { write: false, rollupOptions: { input: "fixture", preserveEntrySignatures: "strict",
    output: { format: "es", inlineDynamicImports: true } } }
});
const api = await import("data:text/javascript;base64," + Buffer.from(bundle.output[0].code).toString("base64"));

test("each site's relay is there, renamed and set by the person, then restored", async () => {
  assert.deepEqual((await api.listEngines()).map(e => e.id), ["relay:chatgpt", "relay:claude", "relay:gemini"]);
  await api.saveEngine({ id: "relay:claude", name: "Claude perso", kind: "relay", site: "claude", model: "Opus 5.5" });
  assert.equal((await api.siteEngine("claude")).name, "Claude perso");
  assert.equal((await api.siteEngine("claude")).model, "Opus 5.5");
  await assert.rejects(api.saveEngine({ id: "relay:claude", name: "Ailleurs", kind: "relay", site: "gemini" }));
  await api.deleteEngine("relay:claude");
  assert.deepEqual(await api.siteEngine("claude"), { id: "relay:claude", name: "Claude", kind: "relay", site: "claude" });
});

test("the person's engines: created, listed by name, changed, deleted as tombstones", async () => {
  const high = await api.saveEngine({ name: "  Opus · High sur Claude ", kind: "relay", site: "claude", model: "Opus 5.5", power: "High" });
  assert.match(high.id, /^own:/);
  assert.equal(high.name, "Opus · High sur Claude");
  await api.saveEngine({ name: "Gemini rapide", kind: "relay", site: "gemini", model: "Fast" });
  assert.deepEqual((await api.listEngines()).slice(3).map(e => e.name), ["Gemini rapide", "Opus · High sur Claude"]);
  await assert.rejects(api.saveEngine({ name: "", kind: "relay", site: "claude" }));
  await assert.rejects(api.saveEngine({ name: "Sans site", kind: "relay" }));
  await api.saveEngine({ ...high, power: "" });
  assert.equal((await api.findEngine(high.id)).power, undefined);
  await api.deleteEngine(high.id);
  assert.equal(await api.findEngine(high.id), undefined);
  assert.equal((await api.engineRecords()).find(r => r.id === high.id).deleted, true);
});

test("moteurs.json: written, read back, merged; anything odd dropped", async () => {
  const folder = new api.MemoryFolder("sync");
  await api.syncEngineList(folder, "test");
  const text = await (await (await folder.getFileHandle(api.ENGINES_FILE)).getFile()).text();
  const written = api.parseEngines(text);
  assert.deepEqual(written.map(r => r.id).sort(), (await api.engineRecords()).map(r => r.id).sort());
  assert.ok(!/key|secret/i.test(text));
  const later = new Date(Date.now() + 60_000).toISOString();
  const theirs = { id: "own:remote", name: "Venu d’ailleurs", kind: "relay", site: "chatgpt", updatedAt: later };
  const odd = [{ id: "own:x", name: "Sans date", kind: "relay", site: "claude" }, { id: "own:y", name: "Genre", kind: "ftp", updatedAt: later },
    { id: "own:z", name: "Local", kind: "openai", url: "file:///x", updatedAt: later }];
  assert.deepEqual(api.parseEngines(JSON.stringify({ moteurs: [theirs, ...odd] })).map(r => r.id), ["own:remote"]);
  assert.deepEqual(api.parseEngines("pas du JSON"), []);
  const writable = await (await folder.getFileHandle(api.ENGINES_FILE)).createWritable();
  await writable.write(api.serializeEngines([...written, theirs]));
  await writable.close();
  await api.syncEngineList(folder, "test");
  assert.equal((await api.findEngine("own:remote")).name, "Venu d’ailleurs");
});

test("Paramètres → Moteurs: a new engine is created from the form", async () => {
  const built = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, rollupOptions: {
      input: "src/views/library/engine-settings.ts", preserveEntrySignatures: "strict",
      output: { format: "iife", name: "api", inlineDynamicImports: true }
    } }
  });
  const w = new JSDOM("<body><div id=card></div></body>", { runScripts: "outside-only" }).window;
  w.indexedDB = indexedDB;
  w.IDBKeyRange = IDBKeyRange;
  w.structuredClone = structuredClone;
  w.navigator.locks = { request: (_, options, callback) => callback({}) };
  w.confirm = () => true;
  // chrome.storage.local, where keys are kept.
  const stored = {};
  w.chrome = { storage: { local: { get: async name => ({ [name]: stored[name] }), set: async items => { Object.assign(stored, structuredClone(items)); } } } };
  const ui = w.eval(built.output.find(item => item.type === "chunk").code + ";api");
  const card = w.document.getElementById("card");
  await ui.renderEngineSettings(card);
  const names = () => [...card.querySelectorAll(".engine-name")].map(n => n.textContent);
  assert.ok(names().includes("ChatGPT") && names().includes("Gemini rapide"));
  const open = () => [...card.querySelectorAll("button")].find(b => b.textContent === "Nouveau moteur").click();
  const control = label => [...card.querySelectorAll("label")].find(l => l.firstChild.textContent === label).querySelector("input, select");
  const shown = label => !control(label).closest("label").hidden;
  const submit = async name => {
    card.querySelector("form").dispatchEvent(new w.Event("submit", { cancelable: true }));
    for (let i = 0; i < 50 && !names().includes(name); i++) await new Promise(r => setTimeout(r, 10));
  };
  open();
  assert.deepEqual(["Site", "Puissance", "Adresse", "Taille de contexte (tokens)"].map(shown), [true, true, false, false], "a relay by default");
  control("Nom").value = "Sonnet sur Claude";
  control("Modèle").value = "Sonnet 5.5";
  control("Site").value = "claude";
  await submit("Sonnet sur Claude");
  assert.ok(names().includes("Sonnet sur Claude"));
  assert.match(card.textContent, /Relais · Claude · Sonnet 5\.5/);

  // A model installed on this computer.
  open();
  const kind = control("Genre");
  kind.value = "local";
  kind.dispatchEvent(new w.Event("change"));
  assert.deepEqual(["Site", "Puissance", "Adresse", "Taille de contexte (tokens)"].map(shown), [false, false, true, true]);
  assert.equal(control("Adresse").value, "http://localhost:11434/v1");
  control("Nom").value = "Qwen3 4B local";
  control("Modèle").value = "qwen3:4b";
  control("Taille de contexte (tokens)").value = "8192";
  await submit("Qwen3 4B local");
  assert.match(card.textContent, /Compatible OpenAI · http:\/\/localhost:11434\/v1 · qwen3:4b · 8\s192 tokens · sur cette machine/);

  // Anthropic's API, its key typed here: kept on this device, never in the engine that travels.
  open();
  control("Genre").value = "anthropic";
  control("Genre").dispatchEvent(new w.Event("change"));
  assert.equal(shown("Clé d’API"), true);
  assert.equal(control("Adresse").value, "https://api.anthropic.com/v1", "its address by default");
  assert.equal(control("Clé d’API").type, "password");
  control("Nom").value = "Claude API";
  control("Modèle").value = "claude-opus-5-5";
  control("Clé d’API").value = " sk-ant-secret ";
  await submit("Claude API");
  assert.deepEqual(Object.values(stored.engineKeys), ["sk-ant-secret"]);
  const records = await api.getSetting("engines");
  assert.doesNotMatch(JSON.stringify(records), /sk-ant-secret/);
  assert.doesNotMatch(api.serializeEngines(records), /sk-ant-secret/, "moteurs.json: never the key");
  assert.equal(records.find(r => r.name === "Claude API").usesKey, true);
  assert.match(card.textContent, /API Anthropic · https:\/\/api\.anthropic\.com\/v1 · claude-opus-5-5 · clé sur cet appareil · hors de cette machine/);

  // Changed with the field left empty: the key stays; forgotten: gone from this device.
  [...card.querySelectorAll(".engine-item")].find(i => /Claude API/.test(i.textContent)).querySelector("button").click();
  assert.match(control("Clé d’API").placeholder, /Enregistrée sur cet appareil/);
  [...card.querySelectorAll("button")].find(b => b.textContent === "Oublier la clé de cet appareil").click();
  card.querySelector("form").dispatchEvent(new w.Event("submit", { cancelable: true }));
  for (let i = 0; i < 50 && !/clé à saisir sur cet appareil/.test(card.textContent); i++) await new Promise(r => setTimeout(r, 10));
  assert.match(card.textContent, /Claude API.*clé à saisir sur cet appareil/s);
  assert.deepEqual(stored.engineKeys, {});
});
