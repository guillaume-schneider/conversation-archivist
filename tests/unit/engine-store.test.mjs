import { test } from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { build } from "vite";
import { JSDOM } from "jsdom";
import { brinfolioPlugins } from "../../scripts/brinfolio-plugins.mjs";

const bundle = await build({
  configFile: false, logLevel: "silent",
  plugins: [
    brinfolioPlugins({ plugins: "web-relay" }),
    {
      name: "engine-store",
      resolveId(id) { if (id === "fixture") return id; },
      load(id) { if (id === "fixture") return [
        'import "/src/plugins/library-host.ts";',
        'export * from "/src/data/engines.ts";',
        'export {getSetting,setSetting} from "/src/data/store.ts";',
        'export {MemoryFolder} from "/src/sync/memory-folder.ts";',
        'export * from "/src/data/engine-usage.ts";'
      ].join("\n"); }
    }
  ],
  build: { write: false, rollupOptions: { input: "fixture", preserveEntrySignatures: "strict",
    output: { format: "es", inlineDynamicImports: true } } }
});
const api = await import("data:text/javascript;base64," + Buffer.from(bundle.output[0].code).toString("base64"));

test("each site's relay is there, renamed and set by the person, then restored", async () => {
  assert.deepEqual((await api.listEngines()).map(e => e.id), ["relay:chatgpt", "relay:claude", "relay:gemini", "relay:deepseek", "relay:perplexity", "relay:mistral"]);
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
  assert.deepEqual((await api.listEngines()).filter(e => e.id.startsWith("own:")).map(e => e.name), ["Gemini rapide", "Opus · High sur Claude"]);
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

test("an API's prices and monthly cap are kept with it; its tokens counted by month, on this device", async () => {
  const claude = { id: "own:usage", name: "Claude API", kind: "anthropic", url: "https://api.anthropic.com/v1", model: "m" };
  assert.deepEqual(api.cleanEngine({ ...claude, prices: { input: 3, output: 15 }, monthlyTokens: 1000 }),
    { ...claude, usesKey: true, prices: { input: 3, output: 15 }, monthlyTokens: 1000 });
  assert.equal(api.cleanEngine({ ...claude, prices: { input: -1, output: 15 }, monthlyTokens: 0.5 }).prices, undefined, "odd prices dropped");
  assert.equal(api.cleanEngine({ ...claude, monthlyTokens: 0.5 }).monthlyTokens, undefined);
  assert.equal(api.cleanEngine({ id: "own:r", name: "R", kind: "relay", site: "claude", monthlyTokens: 10 }).monthlyTokens, undefined, "only an API's");
  const dec = new Date(2026, 11, 21), nov = new Date(2026, 10, 3);
  await api.addUsage(claude.id, { input: 100, output: 20 }, dec);
  await api.addUsage(claude.id, { input: 50, output: 5 }, dec);
  await api.addUsage(claude.id, { input: 7, output: 3 }, nov);
  assert.deepEqual(await api.usageOf(claude.id), [["2026-12", { input: 150, output: 25, calls: 2 }], ["2026-11", { input: 7, output: 3, calls: 1 }]]);
  assert.equal(api.monthOf(dec), "2026-12");
  assert.equal(api.costOf({ input: 1e6, output: 2e6 }, { input: 3, output: 15 }), 33);
  // This month's count against the cap: only what this month used.
  await api.addUsage("own:cap", { input: 900, output: 100 });
  await assert.rejects(api.engineLedger.check({ ...claude, id: "own:cap", monthlyTokens: 1000 }), /a atteint son plafond de 1\s000 tokens ce mois-ci/);
  await api.engineLedger.check({ ...claude, id: "own:cap", monthlyTokens: 1001 });
  await api.engineLedger.add({ id: "own:local", name: "Q", kind: "openai", url: "http://localhost:1/v1" }, { input: 1, output: 1 });
  assert.deepEqual(await api.usageOf("own:local"), [], "a local model's tokens are not counted");
  // Never in moteurs.json: the usage is the device's own.
  assert.doesNotMatch(api.serializeEngines(await api.engineRecords()), /calls/);
});

test("Paramètres → Moteurs: a new engine is created from the form", async () => {
  const built = await build({
    configFile: false, logLevel: "silent",
    plugins: [
      brinfolioPlugins({ plugins: "web-relay" }),
      {
        name: "engine-settings-fixture",
        resolveId(id) { if (id === "fixture") return id; },
        load(id) {
          if (id === "fixture") return [
            'import "/src/plugins/library-host.ts";',
            'export * from "/src/views/library/engine-settings.ts";'
          ].join("\n");
        }
      }
    ],
    build: { write: false, rollupOptions: {
      input: "fixture", preserveEntrySignatures: "strict",
      output: { format: "iife", name: "api", inlineDynamicImports: true }
    } }
  });
  const w = new JSDOM("<body><div id=card></div></body>", { url: "https://archivist.test/", runScripts: "outside-only" }).window;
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
  assert.ok(["DeepSeek", "Perplexity", "Mistral"].every(name => names().includes(name)));
  const windows = new Map();
  const opened = [];
  let nextWindow = 0;
  w.chrome.windows = {
    create: async ({ url, focused }) => {
      assert.equal(focused, false);
      const id = ++nextWindow;
      windows.set(id, url);
      return { id, tabs: [{ id }] };
    },
    remove: async id => { windows.delete(id); }
  };
  w.chrome.tabs = {
    get: async id => ({ id, url: windows.get(id) }),
    sendMessage: async (id, message) => {
      assert.equal(message.type, "ARCHIVIST_RELAY_CONNECTION");
      const url = windows.get(id);
      return { status: url.includes("claude.ai") || url.includes("perplexity.ai") ? "login" : url.includes("gemini.google") ? "verification" : "connected", detail: "Test" };
    },
    create: async ({ url }) => { opened.push(url); }
  };
  const statusFor = site => card.querySelector('.provider-status-label[data-connection-site="' + site + '"]');
  assert.equal(statusFor("claude").textContent, "Non vérifié");
  [...card.querySelectorAll("button")].find(b => b.textContent === "Vérifier toutes les connexions").click();
  for (let i = 0; i < 100 && !card.querySelector(".engine-status").textContent.includes("terminée"); i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(nextWindow, 6, "one relay per provider, including providers with several engine cards");
  assert.equal(windows.size, 0);
  assert.equal(statusFor("claude").textContent, "Connexion requise");
  assert.equal(statusFor("chatgpt").textContent, "Connecté");
  assert.equal(statusFor("gemini").textContent, "Vérification requise");
  assert.equal(statusFor("deepseek").textContent, "Connecté");
  assert.equal(statusFor("perplexity").textContent, "Connexion requise");
  assert.equal(statusFor("mistral").textContent, "Connecté");
  statusFor("claude").click();
  assert.deepEqual(opened, ["https://claude.ai/new"]);
  const openClaudeTab = 100;
  w.chrome.tabs.query = async ({ url }) => url.startsWith("https://claude.ai/") ? [{ id: openClaudeTab, status: "complete" }] : [];
  const readTab = w.chrome.tabs.sendMessage;
  w.chrome.tabs.sendMessage = async (id, message) => {
    if (id !== openClaudeTab) return readTab(id, message);
    assert.equal(message.type, "ARCHIVIST_RELAY_CONNECTION");
    return { status: "connected", detail: "Claude déjà ouvert" };
  };
  [...card.querySelectorAll("button")].find(b => b.textContent === "Vérifier toutes les connexions").click();
  for (let i = 0; i < 100 && !card.querySelector(".engine-status").textContent.includes("terminée"); i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(statusFor("claude").textContent, "Connecté");
  assert.equal(nextWindow, 11, "the loaded Claude tab was read directly, with no extra window");
  await ui.renderEngineSettings(card);
  assert.equal(statusFor("chatgpt").textContent, "Connecté", "status survives a redraw");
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
  assert.match(card.querySelector("[data-group=site]").textContent, /Sonnet sur Claude.*Claude · Sonnet 5\.5/s, "with the sites");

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
  assert.match(card.querySelector("[data-group=local]").textContent, /Qwen3 4B local.*sur cette machine.*http:\/\/localhost:11434\/v1 · qwen3:4b · 8\s192 tokens/s, "on this machine");

  // Anthropic's API, its key typed here: saved as shared by default, or engine-specific when unchecked.
  open();
  control("Genre").value = "anthropic";
  control("Genre").dispatchEvent(new w.Event("change"));
  assert.equal(shown("Clé d’API"), true);
  assert.equal(control("Adresse").value, "https://api.anthropic.com/v1", "its address by default");
  assert.equal(control("Clé d’API").type, "password");
  const shareBox = card.querySelector(".engine-share-check input");
  assert.equal(shareBox.checked, true, "shared by default");
  shareBox.checked = false;
  control("Nom").value = "Claude API";
  control("Modèle").value = "claude-opus-5-5";
  control("Clé d’API").value = " sk-ant-secret ";
  control("Prix en entrée ($ par million de tokens)").value = "3";
  control("Prix en sortie ($ par million de tokens)").value = "15";
  control("Plafond par mois (tokens)").value = "2000000";
  await submit("Claude API");
  assert.deepEqual(Object.values(stored.engineKeys), ["sk-ant-secret"]);
  const records = await api.getSetting("engines");
  assert.doesNotMatch(JSON.stringify(records), /sk-ant-secret/);
  assert.doesNotMatch(api.serializeEngines(records), /sk-ant-secret/, "moteurs.json: never the key");
  assert.equal(records.find(r => r.name === "Claude API").usesKey, true);
  assert.deepEqual(records.find(r => r.name === "Claude API").prices, { input: 3, output: 15 });
  assert.match(card.textContent, /: 0 tokens, ≈ 0,00 \$, plafond 2\s000\s000/, "this month's count, its estimate and its cap");
  assert.match(card.querySelector("[data-group=api]").textContent, /Claude API.*clé sur cet appareil.*hors de cette machine.*https:\/\/api\.anthropic\.com\/v1 · claude-opus-5-5/s, "with a key");

  // Changed with the field left empty: the key stays; forgotten: gone from this device.
  [...card.querySelectorAll(".engine-item")].find(i => /Claude API/.test(i.textContent)).querySelector("button").click();
  assert.match(control("Clé d’API").placeholder, /Enregistrée sur cet appareil/);
  [...card.querySelectorAll("button")].find(b => b.textContent === "Oublier la clé de cet appareil").click();
  card.querySelector("form").dispatchEvent(new w.Event("submit", { cancelable: true }));
  for (let i = 0; i < 50 && !/clé à saisir sur cet appareil/.test(card.textContent); i++) await new Promise(r => setTimeout(r, 10));
  assert.match(card.textContent, /Claude API.*clé à saisir sur cet appareil/s);
  assert.deepEqual(stored.engineKeys, {});
});
