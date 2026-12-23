import assert from "node:assert/strict";
import { before, test } from "node:test";
import { build } from "vite";
import { IDBFactory } from "fake-indexeddb";

let repairReference;
let mergeArchive;
let store;
let reference;
before(async () => {
  async function load(name) {
    const result = await build({ configFile: false, logLevel: "silent", build: {
      write: false, rollupOptions: { input: "src/data/" + name + ".ts", preserveEntrySignatures: "strict", output: { format: "es" } }
    } });
    return import("data:text/javascript;base64," + Buffer.from(result.output[0].code).toString("base64"));
  }
  reference = await load("chatgpt-repair");
  repairReference = data => {
    const index = reference.indexReference(data);
    return archive => reference.verifyArchive(index, archive);
  };
  store = await load("store");
  ({ mergeArchive } = await load("merge"));
});

test("saving or importing with a stored reference repairs the library atomically", async () => {
  globalThis.indexedDB = new IDBFactory();
  const a = { ...archive("last", "foreign", "first"), updatedAt: "2026-01-01T00:00:00.000Z" };
  a.attachments.push({ id: "image-x", messageId: "chatgpt-foreign", warnings: [] });
  await store.saveArchive(a);
  assert.equal((await store.getSummary(a.key)).messageCount, 3);
  const ref = reference.indexReference([thread("a", ["first", "last"]), thread("b", ["foreign"])]);
  await store.setSetting(reference.CHATGPT_REFERENCE, ref);
  await store.putFile({ key: a.key, id: "image-x", bytes: new ArrayBuffer(1) });
  const summary = await store.saveArchive(a);
  assert.equal(summary.messageCount, 2);
  assert.ok(summary.updatedAt > a.updatedAt);
  const fixed = await store.readArchive(a.key);
  assert.deepEqual(fixed.messages.map(m => m.id), ["chatgpt-first", "chatgpt-last"]);
  assert.equal((await store.readFiles(a.key)).size, 0);
  assert.deepEqual(fixed.foreignMessageIds, ["chatgpt-foreign"]);
  assert.equal((await store.saveArchive(fixed)).updatedAt, summary.updatedAt);
});

function thread(id, ids) {
  return { id, current_node: ids.at(-1), mapping: Object.fromEntries(ids.map((key, index) =>
    [key, { parent: ids[index - 1] ?? null, message: { id: key } }])) };
}
function archive(...ids) {
  return { provider: "chatgpt", key: "chatgpt:a", conversation: { title: "Test" }, messages: ids.map(id => ({ id: "chatgpt-" + id, role: "user", text: id, warnings: [] })),
    revisions: [], artifacts: [], sources: [], attachments: [], diagnostics: { warnings: [] } };
}
test("repairs foreign messages and order, keeps associated files and is idempotent", () => {
  const verify = repairReference([thread("a", ["first", "last"]), thread("b", ["foreign"])]);
  const a = archive("last", "foreign", "first");
  a.attachments.push({ messageId: "chatgpt-first", warnings: [] }, { messageId: "chatgpt-foreign", warnings: [] });
  assert.equal(verify(a), "repaired");
  assert.deepEqual(a.messages.map(m => [m.index, m.id]), [[0, "chatgpt-first"], [1, "chatgpt-last"]]);
  assert.deepEqual(a.attachments.map(item => item.messageId), ["chatgpt-first"]);
  assert.equal(a.diagnostics.messageCount, 2);
  assert.equal(verify(a), "unchanged");
});
test("sync with a stale copy in either direction and a new capture cannot restore foreign messages", () => {
  const stale = archive("last", "foreign", "first");
  const clean = structuredClone(stale);
  repairReference([thread("a", ["first", "last"]), thread("b", ["foreign"])])(clean);
  for (const [left, right] of [[stale, clean], [clean, stale]]) {
    const joined = mergeArchive(left, right, clean.key, "2026-12-22", false).archive;
    assert.deepEqual(joined.messages.map(m => m.id), ["chatgpt-first", "chatgpt-last"]);
    assert.deepEqual(joined.foreignMessageIds, ["chatgpt-foreign"]);
  }
  assert.equal(mergeArchive(clean, archive("foreign"), clean.key, "2026-12-22", true), undefined);
});
test("an older export, a sibling branch or a broken path cannot justify deleting a message", () => {
  for (const kind of ["unknown", "sibling", "broken", "cycle"]) {
    const ref = thread("a", ["first", "last"]);
    if (kind === "sibling") ref.mapping.extra = { parent: "first", message: { id: "extra" } };
    if (kind === "broken") ref.mapping.first.parent = "missing";
    if (kind === "cycle") ref.mapping.first.parent = "last";
    const a = archive("last", "extra", "first");
    const before = structuredClone(a);
    const verify = repairReference([ref, thread("b", [kind === "unknown" ? "unrelated" : "extra"])]);
    assert.equal(verify(a), "unverified");
    assert.deepEqual(a, before);
  }
});
