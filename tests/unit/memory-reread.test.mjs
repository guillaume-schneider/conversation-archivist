import assert from "node:assert/strict";
import { before, test } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { JSDOM } from "jsdom";
import { build } from "vite";

let api;
before(async () => {
  const result = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: false, rollupOptions: { input: "src/views/library/memory-reread.ts", preserveEntrySignatures: "strict", output: { format: "es", inlineDynamicImports: true } } }
  });
  Object.assign(globalThis, { indexedDB: new IDBFactory(), IDBKeyRange });
  api = await import("data:text/javascript;base64," + Buffer.from(result.output.find(entry => entry.type === "chunk").code).toString("base64"));
});

const line = Array.from({ length: 30 }, (_, index) => ({ id: "m" + (index + 1), role: index % 2 ? "assistant" : "user", content: (index % 2 ? "Réponse " : "Question ") + (index + 1) }));

/** What is read, its memory kept here. */
function target(id) {
  const state = { memory: undefined };
  return {
    state,
    id,
    line: async () => line,
    memory: async () => state.memory,
    scope: async (all, from, to, memory) => ({ line: all, from, to, crowded: false, ...(memory ? { memory } : {}) }),
    save: async change => {
      const memory = state.memory ? structuredClone(state.memory) : { items: [], proposals: [], updatedAt: new Date().toISOString() };
      change(memory);
      state.memory = memory;
    },
    changed: () => {}
  };
}

/** A moteur answering each request with `answer(request)`. */
const answering = answer => () => ({ reply: async request => ({ status: "done", markdown: answer(request) }), close: async () => {}, stop: () => {} });

test("a pass applies only what its check finds faithful, and says what it set aside", async () => {
  const read = target("t1");
  const engine = { id: "e", name: "Maison", kind: "openai", url: "http://localhost:11434/v1", model: "qwen", contextTokens: 32_000 };
  const said = await api.runReread(read, engine, answering(request => /^Tu vérifies/.test(request)
    ? "V1 : FIDELE\nV2 : NON SOUTENU"
    : '<operation op="ajouter" nature="fait"><texte>Question 3 posée</texte><citation message="3">Question 3</citation></operation>' +
      '<operation op="ajouter" nature="decision"><texte>Tout migrer demain</texte><citation message="4">Réponse 4</citation></operation>'));
  assert.deepEqual(read.state.memory.items.map(item => [item.text, item.by]), [["Question 3 posée", "engine"]]);
  assert.equal(read.state.memory.distilledUpTo, "m30");
  // The second tranche does not show messages 3 and 4: what quotes them there stands on nothing.
  assert.deepEqual(read.state.memory.passes.map(pass => [pass.span, pass.changes.length, pass.refused, pass.unfound]), [[[1, 24], 1, 1, 0], [[25, 30], 0, 0, 2]]);
  assert.equal(said, "Lue jusqu’au message 30 : 1 ajouté ; écartés : 2 sans passage retrouvé mot pour mot, 1 jugé infidèle à ses passages.");
  assert.equal(api.passNote("t1"), said);
  assert.equal(await api.runReread(read, engine, answering(() => "")), "La mémoire couvre déjà tout.");
});

test("off this machine, nothing is sent before « Lancer »: the tranches and the tokens first", async () => {
  const page = new JSDOM("").window;
  globalThis.document = page.document;
  try {
    const read = target("t2");
    const cloud = { id: "c", name: "Nuage", kind: "anthropic", url: "https://api.anthropic.com/v1", model: "claude", contextTokens: 8_000 };
    const say = page.document.createElement("p");
    const box = api.rereadControl(read, cloud, undefined, line, say, () => {});
    page.document.body.append(box);
    const start = box.querySelector(".memory-reread-open");
    assert.equal(start.textContent, "Mettre à jour la mémoire");
    start.click();
    for (let tries = 0; tries < 50 && !box.querySelector(".memory-reread-confirm"); tries++) await new Promise(resolve => setTimeout(resolve, 10));
    const card = box.querySelector(".memory-reread-confirm");
    assert.match(card.textContent, /Mettre à jour la mémoire avec « Nuage »/);
    assert.match(card.textContent, /2 tranches d’environ 15 messages, ≈ [\d\s\u202f]+ tokens envoyés en tout, la mémoire, les consignes et la vérification comprises/);
    assert.match(card.textContent, /ces tokens peuvent être facturés/);
    assert.equal(api.rereading("t2"), undefined, "nothing under way");
    card.querySelector(".memory-reread-cancel").click();
    assert.equal(box.querySelector(".memory-reread-confirm"), null);
    assert.equal(start.disabled, false);
    // All covered: nothing to start.
    const covered = api.rereadControl(read, cloud, { items: [], proposals: [], distilledUpTo: "m30", updatedAt: "2026-12-23T10:00:00.000Z" }, line, say, () => {});
    assert.equal(covered.querySelector(".memory-reread-open").disabled, true);
  } finally {
    delete globalThis.document;
    page.close();
  }
});

test("after the passes, too many items are read again alone: merged when the check finds it faithful, and said", async () => {
  const read = target("t3");
  const at = "2026-12-23T10:00:00.000Z";
  read.state.memory = { updatedAt: at, proposals: [], distilledUpTo: "m24",
    items: Array.from({ length: 41 }, (_, index) => ({ id: "i" + index, kind: "fait", text: "Fait " + index, state: "active", sources: [], by: "engine", createdAt: at, updatedAt: at })) };
  const engine = { id: "e", name: "Maison", kind: "openai", url: "http://localhost:11434/v1", model: "qwen", contextTokens: 32_000 };
  const asked = [];
  const said = await api.runReread(read, engine, answering(request => {
    asked.push(request.slice(0, 40));
    if (/trop d’éléments/.test(request)) return '<fusion elements="E1,E2"><texte>Faits 0 et 1</texte></fusion>';
    if (/^Tu vérifies des énoncés tirés d’autres énoncés/.test(request)) return "V1 : FIDELE";
    return "";
  }));
  assert.equal(asked.length, 3, "the pass, the consolidation, its check");
  assert.equal(said, "Lue jusqu’au message 30 : rien de changé. Consolidée : 2 éléments fusionnés en 1.");
  const passes = read.state.memory.passes;
  assert.deepEqual(passes.map(pass => pass.kind ?? "pass"), ["pass", "consolidation"]);
  assert.equal(read.state.memory.items.filter(item => item.state === "active").length, 40);
  assert.equal(read.state.memory.distilledUpTo, "m30");
});
