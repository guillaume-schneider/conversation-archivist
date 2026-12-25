import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { JSDOM } from "jsdom";
import "fake-indexeddb/auto";
import { build } from "vite";
import {
  brinfolioPlugins,
  discoverPlugins,
  loadPlugins,
  mergeManifest,
  pluginDirs,
  pluginModuleCode,
  readPlugin,
  selectPlugins
} from "../../scripts/brinfolio-plugins.mjs";
import { bundleCode } from "./bundle.mjs";

test("plugin discovery finds web-relay and public mode excludes all plugins", () => {
  const found = discoverPlugins(pluginDirs());
  const webRelay = found.find(plugin => plugin.id === "web-relay");
  assert.ok(webRelay, "plugins/web-relay is discovered");
  assert.deepEqual(webRelay.provides, ["engine", "source"]);
  assert.ok(webRelay.entries.library?.endsWith("plugins\\web-relay\\library\\index.ts") || webRelay.entries.library?.endsWith("plugins/web-relay/library/index.ts"));
  assert.ok(webRelay.entries.content?.endsWith("plugins\\web-relay\\content\\index.ts") || webRelay.entries.content?.endsWith("plugins/web-relay/content/index.ts"));

  assert.deepEqual(selectPlugins(found, "none"), []);
  assert.deepEqual(selectPlugins(found, ""), []);
  assert.deepEqual(selectPlugins(found, "web-relay").map(p => p.id), ["web-relay"]);
  assert.throws(() => selectPlugins(found, "does-not-exist"), /Unknown Brinfolio plugin/);

  assert.deepEqual(loadPlugins({ mode: "public", env: {} }), []);
  assert.deepEqual(loadPlugins({ mode: "public", env: { BRINFOLIO_PLUGINS: "web-relay" } }).map(p => p.id), ["web-relay"]);
  assert.ok(loadPlugins({ mode: "production", env: {} }).some(p => p.id === "web-relay"));
});

test("readPlugin validates manifests and discovers external plugin directories", t => {
  const root = mkdtempSync(join(tmpdir(), "brinfolio-plugins-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const valid = join(root, "ext-sample");
  mkdirSync(valid, { recursive: true });
  writeFileSync(join(valid, "index.ts"), "export default { id: 'ext-sample', name: 'Sample', provides: ['pack'], setup() {} };\n");
  writeFileSync(join(valid, "plugin.json"), JSON.stringify({
    id: "ext-sample",
    name: "Sample",
    provides: ["pack"],
    entries: { library: "./index.ts" },
    manifest: { permissions: ["alarms", "storage"] }
  }));

  const parsed = readPlugin(valid);
  assert.equal(parsed.id, "ext-sample");
  const merged = mergeManifest({ permissions: ["alarms"] }, [parsed]);
  assert.deepEqual(merged.permissions, ["alarms", "storage"]);
  assert.match(pluginModuleCode([parsed], "library"), /export default \[plugin0\]/);
  assert.equal(pluginModuleCode([parsed], "content"), "export default [];\n");

  const dirs = pluginDirs({ env: { BRINFOLIO_PLUGIN_DIRS: root } });
  const discovered = discoverPlugins(dirs);
  assert.ok(discovered.some(p => p.id === "ext-sample"));

  const escaping = join(root, "bad-escape");
  mkdirSync(escaping, { recursive: true });
  writeFileSync(join(escaping, "plugin.json"), JSON.stringify({
    id: "bad-escape",
    name: "Escape",
    provides: ["engine"],
    entries: { library: "../ext-sample/index.ts" }
  }));
  assert.throws(() => readPlugin(escaping), /leaves the plugin's folder/);

  const badId = join(root, "bad-id");
  mkdirSync(badId, { recursive: true });
  writeFileSync(join(badId, "plugin.json"), JSON.stringify({ id: "BAD_ID", name: "Bad" }));
  assert.throws(() => readPlugin(badId), /id must match/);
});

test("architectural boundary: core src/ never imports from plugins/", () => {
  const srcRoot = resolve("src");
  const pluginsRoot = resolve("plugins");
  const offenders = [];
  const walk = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|js|mjs)$/.test(entry.name)) {
        const text = readFileSync(full, "utf8");
        for (const match of text.matchAll(/(?:from|import)\s+["']([^"']+)["']/g)) {
          const spec = match[1];
          if (spec.startsWith(".")) {
            const target = resolve(dir, spec);
            if (target.startsWith(pluginsRoot) && !target.startsWith(srcRoot)) {
              offenders.push(`${full} -> ${spec}`);
            }
          } else if (spec.includes("plugins/web-relay")) {
            offenders.push(`${full} -> ${spec}`);
          }
        }
      }
    }
  };
  walk(srcRoot);
  assert.deepEqual(offenders, [], "src/ must never import from top-level plugins/");
});

test("public build (plugins=none) isolates core from web-relay completely", async () => {
  const built = await build({
    configFile: false,
    logLevel: "silent",
    plugins: [
      brinfolioPlugins({ plugins: "none" }),
      {
        name: "public-fixture",
        resolveId(id) { if (id === "fixture") return id; },
        load(id) {
          if (id === "fixture") return [
            'import "/src/plugins/library-host.ts";',
            'export { pluginRegistry } from "/src/plugins/registry.ts";',
            'export { implicitEngines, relayEngine } from "/src/engines/engine.ts";',
            'export { canAnswer } from "/src/views/library/engines.ts";',
            'export { hasRelayPlugin, relayProviders, newConversationUrls, openRelaySession, freshRelaySession } from "/src/views/library/relay.ts";',
            'export { canRefreshArchive, RefreshSession } from "/src/views/library/refresh.ts";'
          ].join("\n");
        }
      }
    ],
    build: {
      write: false,
      rollupOptions: {
        input: "fixture",
        preserveEntrySignatures: "strict",
        output: { format: "es", inlineDynamicImports: true }
      }
    }
  });
  const code = built.output[0].code;
  assert.doesNotMatch(code, /ARCHIVIST_RELAY_SEND/, "public bundle contains no web-relay protocol");
  assert.doesNotMatch(code, /archivist-beat/, "public bundle contains no web-relay window beat");

  const api = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
  assert.deepEqual(api.pluginRegistry.listPlugins(), []);
  assert.deepEqual(api.implicitEngines(), []);
  assert.equal(api.hasRelayPlugin(), false);
  assert.equal(api.relayProviders.size, 0);
  assert.deepEqual(Object.keys(api.newConversationUrls), []);
  assert.equal(api.canAnswer(api.relayEngine("claude")), false);
  assert.throws(() => api.freshRelaySession("claude"), /Aucun plugin de relais web/);
  const sample = { key: "claude:1", provider: "claude", url: "https://claude.ai/chat/1", title: "Test", messageCount: 2, createdAt: "", updatedAt: "" };
  assert.equal(api.canRefreshArchive(sample), false);
  const refreshSession = new api.RefreshSession();
  const outcome = await refreshSession.refresh(sample, () => {});
  assert.equal(outcome.status, "failed");
  assert.match(outcome.reason, /plugin de relais web/);

  const contentCode = await bundleCode("capture/content-script", "iife", { plugins: "none" });
  assert.doesNotMatch(contentCode, /ARCHIVIST_RELAY_DIAGNOSE/, "public content script excludes web-relay handlers");
});

test("web-relay plugin registers cleanly through the plugin registry and supports all 5 contracts", async () => {
  const built = await build({
    configFile: false,
    logLevel: "silent",
    plugins: [
      brinfolioPlugins({ plugins: "web-relay" }),
      {
        name: "relay-fixture",
        resolveId(id) { if (id === "fixture") return id; },
        load(id) {
          if (id === "fixture") return [
            'import "/src/plugins/library-host.ts";',
            'export { pluginRegistry } from "/src/plugins/registry.ts";',
            'export { implicitEngines, relayEngine } from "/src/engines/engine.ts";',
            'export { canAnswer } from "/src/views/library/engines.ts";',
            'export { hasRelayPlugin, relayProviders, newConversationUrls } from "/src/views/library/relay.ts";'
          ].join("\n");
        }
      }
    ],
    build: {
      write: false,
      rollupOptions: {
        input: "fixture",
        preserveEntrySignatures: "strict",
        output: { format: "es", inlineDynamicImports: true }
      }
    }
  });
  const api = await import("data:text/javascript;base64," + Buffer.from(built.output[0].code).toString("base64"));

  assert.deepEqual(api.pluginRegistry.listPlugins().map(p => p.id), ["web-relay"]);
  assert.equal(api.hasRelayPlugin(), true);
  assert.equal(api.relayProviders.size, 6);
  assert.equal(api.relayProviders.has("claude"), true);
  assert.equal(api.newConversationUrls.claude, "https://claude.ai/new");
  assert.deepEqual(api.implicitEngines().map(e => e.id), [
    "relay:chatgpt", "relay:claude", "relay:gemini", "relay:deepseek", "relay:perplexity", "relay:mistral"
  ]);
  assert.equal(api.canAnswer(api.relayEngine("claude")), true);

  // Verify the other 4 contracts register and list cleanly on the same registry.
  api.pluginRegistry.registerSourcePlugin({ id: "src-demo", name: "Demo IN" });
  api.pluginRegistry.registerOutputPlugin({
    id: "out-demo",
    name: "Demo OUT",
    publish: async () => ({ targetId: "1", publishedAt: "2026-12-24T00:00:00.000Z" })
  });
  api.pluginRegistry.registerPackPlugin({ id: "pack-demo", name: "Demo Pack", analystProfiles: [] });
  api.pluginRegistry.registerUIPlugin({ id: "ui-demo", name: "Demo UI", themeCss: ":root {}" });
  assert.equal(api.pluginRegistry.sourcePlugins().length, 2, "web-relay source + src-demo");
  assert.equal(api.pluginRegistry.outputPlugins().length, 1);
  assert.equal(api.pluginRegistry.packPlugins().length, 1);
  assert.equal(api.pluginRegistry.uiPlugins().length, 1);
});

test("engine settings hide web-relay UI when no relay plugin is active", async () => {
  const built = await build({
    configFile: false,
    logLevel: "silent",
    plugins: [brinfolioPlugins({ plugins: "none" })],
    build: {
      write: false,
      rollupOptions: {
        input: "src/views/library/engine-settings.ts",
        preserveEntrySignatures: "strict",
        output: { format: "iife", name: "api", inlineDynamicImports: true }
      }
    }
  });
  const dom = new JSDOM("<!doctype html><div id='card'></div>", { runScripts: "outside-only" });
  const w = dom.window;
  w.indexedDB = indexedDB;
  w.IDBKeyRange = IDBKeyRange;
  w.chrome = {
    storage: {
      local: {
        async get() { return {}; },
        async set() {}
      }
    }
  };
  w.eval(built.output[0].code);
  const card = w.document.getElementById("card");
  await w.api.renderEngineSettings(card);

  assert.equal(card.querySelector("[data-group='site']"), null, "site group is hidden without relay plugin");
  assert.doesNotMatch(card.textContent, /Vérifier toutes les connexions/, "relay verification button is hidden");
  card.querySelector(".engine-new").click();
  const options = [...card.querySelectorAll("select option")].map(o => o.value);
  assert.ok(!options.includes("relay"), "relay option is not offered without relay plugin");
  dom.window.close();
});

test("Paramètres → Plugins: toggles web-relay at runtime and imports/applies declarative Packs and CSS Themes", async () => {
  const built = await build({
    configFile: false,
    logLevel: "silent",
    plugins: [
      brinfolioPlugins({ plugins: "web-relay" }),
      {
        name: "plugin-settings-fixture",
        resolveId(id) { if (id === "fixture") return id; },
        load(id) {
          if (id === "fixture") return [
            'import "/src/plugins/library-host.ts";',
            'export { renderPluginSettings } from "/src/views/library/plugin-settings.ts";',
            'export { parsePackJson, parseThemeCss, saveImportedPack, saveImportedTheme, removeImportedPlugin, setPluginEnabled, hydratePlugins } from "/src/data/plugins.ts";',
            'export { pluginRegistry } from "/src/plugins/registry.ts";',
            'export { hasRelayPlugin } from "/src/views/library/relay.ts";',
            'export { implicitEngines } from "/src/engines/engine.ts";'
          ].join("\n");
        }
      }
    ],
    build: {
      write: false,
      rollupOptions: {
        input: "fixture",
        preserveEntrySignatures: "strict",
        output: { format: "iife", name: "api", inlineDynamicImports: true }
      }
    }
  });
  const dom = new JSDOM("<!doctype html><html><head></head><body><div id='card'></div></body></html>", { runScripts: "outside-only" });
  const w = dom.window;
  w.indexedDB = indexedDB;
  w.IDBKeyRange = IDBKeyRange;
  w.confirm = () => true;
  w.eval(built.output[0].code);
  const card = w.document.getElementById("card");
  let changes = 0;
  await w.api.renderPluginSettings(card, () => { changes++; });

  // Built-in web-relay appears and is enabled initially.
  assert.ok(card.querySelector("[data-plugin-id='web-relay']"), "web-relay listed in Paramètres → Plugins");
  assert.equal(w.api.hasRelayPlugin(), true);
  assert.equal(w.api.implicitEngines().length, 6);

  // Toggling web-relay off persists and disables it immediately at runtime.
  const toggle = card.querySelector("[data-plugin-id='web-relay'] input[type='checkbox']");
  toggle.checked = false;
  toggle.dispatchEvent(new w.Event("change"));
  for (let i = 0; i < 40 && w.api.hasRelayPlugin(); i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(w.api.hasRelayPlugin(), false, "disabling web-relay removes it from active engine plugins");
  assert.equal(w.api.implicitEngines().length, 0, "no implicit relay engines while disabled");
  assert.ok(changes >= 1);

  // Import a declarative Pack and a CSS Theme; unsafe CSS is rejected.
  assert.throws(() => w.api.parseThemeCss("@import url('https://evil.example/x.css');", "bad.css"), /règle refusée/);
  const pack = w.api.parsePackJson(JSON.stringify({
    name: "Revue d’architecture",
    analystProfiles: [{ name: "Architecte", prompt: "Vérifie les frontières entre couches." }]
  }), "arch.json");
  const theme = w.api.parseThemeCss("/* @name Papier chaud */\n:root { --bg: #faf6ee; }", "papier.css");
  await w.api.saveImportedPack(pack);
  await w.api.saveImportedTheme(theme);
  await w.api.renderPluginSettings(card);

  assert.equal(w.api.pluginRegistry.packPlugins().length, 1);
  assert.equal(w.api.pluginRegistry.uiPlugins().length, 1);
  assert.match(w.document.getElementById("brinfolio-plugin-themes")?.textContent ?? "", /--bg: #faf6ee/);
  assert.ok(card.querySelector(`[data-plugin-id='${pack.id}'] .plugin-delete`), "imported pack can be removed");

  // Removing the imported theme removes its injected <style>.
  await w.api.removeImportedPlugin(theme.id);
  assert.equal(w.document.getElementById("brinfolio-plugin-themes"), null);
  dom.window.close();
});
