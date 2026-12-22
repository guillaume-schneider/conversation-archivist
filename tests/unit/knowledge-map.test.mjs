import assert from "node:assert/strict";
import { before, test } from "node:test";
import { JSDOM } from "jsdom";
import { build } from "vite";

let map;
before(async () => {
  const result = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: false, rollupOptions: { input: "src/views/library/knowledge-map.ts", preserveEntrySignatures: "strict", output: { format: "es", inlineDynamicImports: true } } }
  });
  map = await import("data:text/javascript;base64," + Buffer.from(result.output.find(entry => entry.type === "chunk").code).toString("base64"));
});

const summary = (key, title, provider = "claude") => ({ key, title, provider });
const row = (archive, id, text) => ({ summary: archive, brin: { id, quote: { exact: text }, labels: [] }, place: "found" });
const fil = (id, statement, sources, more = {}) => ({ id, statement, status: "validated", sources, createdAt: "2026-12-20T10:00:00.000Z", updatedAt: "2026-12-20T10:00:00.000Z", ...more });

function data(opened) {
  const a = summary("claude:a", "Hébergement"), b = summary("chatgpt:b", "Prix", "chatgpt");
  const brins = [row(a, "b1", "100 Go par mois"), row(a, "b2", "1 To par mois"), row(b, "b3", "Cinq euros")];
  const fils = [
    fil("f1", "On héberge sur A", [{ archiveKey: "claude:a", brinId: "b1" }, { archiveKey: "chatgpt:b", brinId: "b3" }], { relations: [{ kind: "replaces", filId: "f2" }] }),
    fil("f2", "On héberge sur B", [], { status: "to-check" }),
    fil("f3", "Abandonné", [], { status: "dropped" })
  ];
  return { brins, fils, openFil: id => opened.push("fil " + id), openBrin: row => opened.push("brin " + row.brin.id), openArchive: key => opened.push("conversation " + key) };
}

test("the map links each fil to its brins, each brin to its conversation, and the fils to each other", () => {
  const { nodes, edges } = map.mapGraph(data([]));
  assert.deepEqual(nodes.map(node => node.id).sort(), ["b:chatgpt:b/b3", "b:claude:a/b1", "b:claude:a/b2", "c:chatgpt:b", "c:claude:a", "f:f1", "f:f2"], "a dropped fil left out");
  const named = edges.map(edge => edge.kind + " " + edge.from.id + " → " + edge.to.id).sort();
  assert.deepEqual(named, [
    "origin b:chatgpt:b/b3 → c:chatgpt:b", "origin b:claude:a/b1 → c:claude:a", "origin b:claude:a/b2 → c:claude:a",
    "relation f:f1 → f:f2", "source f:f1 → b:chatgpt:b/b3", "source f:f1 → b:claude:a/b1"
  ]);
  const { nodes: without } = map.mapGraph(data([]), false);
  assert.ok(!without.some(node => node.kind === "conversation"), "the conversations can be left out");

  map.layout(nodes, edges);
  assert.ok(nodes.every(node => Number.isFinite(node.x) && Number.isFinite(node.y)), "every node placed");
  const apart = nodes.every((a, i) => nodes.every((b, j) => i === j || Math.hypot(a.x - b.x, a.y - b.y) > 5));
  assert.ok(apart, "no two nodes on each other");
});

test("the map is drawn with its legend; a node opens on a click or Entrée, and points out its neighbours", () => {
  const dom = new JSDOM("<!doctype html><div id=map></div>", { pretendToBeVisual: true, url: "https://brinfolio.test/" });
  for (const name of ["window", "document", "localStorage", "KeyboardEvent", "PointerEvent", "Event"]) globalThis[name] = dom.window[name] ?? globalThis[name];
  const opened = [];
  const box = dom.window.document.getElementById("map");
  map.renderKnowledgeMap(box, data(opened));
  const node = id => box.querySelector(`[data-node="${id}"]`);
  assert.equal(box.querySelectorAll(".map-node").length, 7);
  assert.equal(box.querySelectorAll(".map-edge").length, 6);
  assert.match(node("f:f1").getAttribute("aria-label"), /Fil validé · On héberge sur A · 2 brins/);
  assert.equal(node("f:f2").dataset.status, "to-check");

  node("f:f1").dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  node("b:claude:a/b2").dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  node("c:chatgpt:b").dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  assert.deepEqual(opened, ["fil f1", "brin b2", "conversation chatgpt:b"]);

  node("f:f1").dispatchEvent(new dom.window.Event("focus"));
  const canvas = box.querySelector(".map-canvas");
  assert.ok(canvas.classList.contains("focused"));
  assert.deepEqual([...box.querySelectorAll(".map-node.near")].map(each => each.dataset.node).sort(), ["b:chatgpt:b/b3", "b:claude:a/b1", "f:f1", "f:f2"]);

  const shown = box.querySelector(".map-shown input");
  shown.checked = false;
  shown.dispatchEvent(new dom.window.Event("change"));
  assert.equal(box.querySelectorAll(".map-node.conversation").length, 0, "the conversations hidden");
});
