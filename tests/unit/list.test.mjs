import { answerQuestions } from "./dialogs.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { JSDOM } from "jsdom";
import { build } from "vite";

const bundles = {};
const modules = {};
const bundle = async (name, format) => {
  const result = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: false, rollupOptions: { input: "src/" + name + ".ts", preserveEntrySignatures: "strict", output: { format, inlineDynamicImports: true } } }
  });
  return result.output.find(entry => entry.type === "chunk").code;
};
before(async () => {
  for (const name of ["background/service-worker", "views/library/library"]) bundles[name] = await bundle(name, "iife");
  // The merge, the search and the export run against their own IndexedDB, like another page would.
  globalThis.indexedDB = new IDBFactory();
  globalThis.IDBKeyRange = IDBKeyRange;
  for (const name of []) {
    modules[name] = await import("data:text/javascript;base64," + Buffer.from(await bundle(name, "es")).toString("base64"));
  }
});

const message = (id, role, text) => ({ id, index: 0, role, text, markdown: text, html: "<p>" + text + "</p>", sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] });
const archiveOf = (key, title, extra = {}) => ({
  schemaVersion: "1.0.0", provider: "gemini", key, createdAt: "2026-12-18T10:00:00.000Z", updatedAt: "2026-12-18T10:00:00.000Z", revisions: [],
  conversation: { title, url: "https://gemini.google.com/app/" + key.slice(7), exportedAt: "2026-12-18T10:00:00.000Z" },
  messages: [message("u1", "user", "Bonjour " + title), message("a1", "assistant", "Salut")],
  sources: [], attachments: [], artifacts: [],
  diagnostics: { status: "complete", provider: "gemini", messageCount: 2, sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: [] },
  ...extra
});

function library(t, factory) {
  const worker = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => worker.close());
  const listeners = [];
  Object.assign(worker, { indexedDB: factory, IDBKeyRange, structuredClone });
  worker.chrome = { runtime: { id: "archivist", onMessage: { addListener(fn) { listeners.push(fn); } } } };
  worker.eval(bundles["background/service-worker"]);
  const toWorker = request => new Promise(resolve => {
    for (const fn of listeners) if (fn(request, { id: "archivist", origin: "https://gemini.google.com" }, resolve) === true) return;
  });
  const page = new JSDOM(readFileSync("src/views/library/library.html"), { url: "https://archivist.test/src/library/library.html", runScripts: "outside-only", pretendToBeVisual: true }).window;
  t.after(() => page.close());
  const blobs = new Map();
  const downloads = [];
  Object.assign(page, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File, Response, DecompressionStream });
  page.URL.createObjectURL = blob => { const url = "blob:" + blobs.size; blobs.set(url, blob); return url; };
  page.URL.revokeObjectURL = () => {};
  page.HTMLAnchorElement.prototype.click = function () { downloads.push({ name: this.download, blob: blobs.get(this.href) }); };
  answerQuestions(page);
  const dialogs = page.HTMLDialogElement.prototype;
  dialogs.showModal = function () { this.open = true; };
  dialogs.close = function () { if (!this.open) return; this.open = false; this.dispatchEvent(new page.Event("close")); };
  return { page, doc: page.document, toWorker, downloads, start: () => page.eval(bundles["views/library/library"]) };
}

const until = async (check, label) => {
  const deadline = Date.now() + 5000;
  while (!(await check())) {
    assert.ok(Date.now() < deadline, typeof label === "function" ? label() : label);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
};



const rowIn = (doc, title) => [...doc.querySelectorAll(".archive")].find(item => item.querySelector(".title").textContent === title);
const titles = doc => [...doc.querySelectorAll(".archive .title")].map(title => title.textContent);
const tick = (page, item, shiftKey = false) => item.querySelector(".pick input").dispatchEvent(new page.MouseEvent("click", { bubbles: true, cancelable: true, shiftKey }));

test("several conversations are ticked, Shift ticking those between, and filed, tagged, exported or deleted at once", async t => {
  const factory = new IDBFactory();
  const { page, doc, toWorker, downloads, start } = library(t, factory);
  for (const [n, title] of ["Alpha", "Bêta", "Gamma", "Delta"].entries()) {
    const archive = archiveOf("gemini:sel" + n, title, { updatedAt: "2026-12-1" + n + "T10:00:00.000Z" });
    assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);
  }
  start();
  await until(() => doc.querySelectorAll(".archive").length === 4, "four rows");
  const bar = doc.getElementById("selection-bar");
  const mode = doc.getElementById("select-mode");
  const list = doc.getElementById("archives");
  assert.equal(bar.hidden, true, "no bar, and no boxes, until the selection is turned on");
  assert.ok(!list.classList.contains("selecting"));
  assert.equal(mode.getAttribute("aria-pressed"), "false");
  const order = titles(doc);
  mode.click();
  assert.equal(bar.hidden, false);
  assert.ok(list.classList.contains("selecting"));
  assert.equal(mode.textContent, "Terminer");
  assert.equal(bar.querySelector(".selection-count").textContent, "Cochez des conversations");
  assert.ok([...bar.querySelectorAll(".selection-actions button")].every(button => button.disabled), "nothing to act on yet");

  // One, then Shift on another: those between too.
  tick(page, rowIn(doc, order[0]));
  assert.equal(bar.hidden, false);
  assert.equal(bar.querySelector(".selection-count").textContent, "1 conversation sélectionnée");
  assert.ok(!doc.getElementById("picked-delete").disabled);
  tick(page, rowIn(doc, order[2]), true);
  assert.equal(bar.querySelector(".selection-count").textContent, "3 conversations sélectionnées");
  assert.deepEqual(order.map(title => rowIn(doc, title).classList.contains("picked")), [true, true, true, false]);
  assert.equal(doc.getElementById("select-all").textContent, "Tout sélectionner (4)");

  // Filed together in a new folder.
  doc.getElementById("picked-move").click();
  const menu = doc.getElementById("move-menu");
  assert.equal(menu.hidden, false);
  menu.querySelector(".create").click();
  doc.getElementById("folder-name").value = "Lot";
  doc.getElementById("folder-form").dispatchEvent(new page.Event("submit", { cancelable: true }));
  await until(() => order.slice(0, 3).every(title => rowIn(doc, title)?.querySelector(".folder-chip:not([hidden]) .name")?.textContent === "Lot"),
    "the three filed in « Lot »");
  assert.equal(rowIn(doc, order[3]).querySelector(".folder-chip").hidden, true, "the one not ticked stays where it was");
  assert.equal(bar.querySelector(".selection-count").textContent, "3 conversations sélectionnées", "still ticked once drawn again");

  // A tag given to all, then a tag some have: mixed, and taken off all.
  doc.getElementById("picked-tags").click();
  const field = menu.querySelector(".menu-field");
  field.value = "lecture";
  field.dispatchEvent(new page.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await until(() => order.slice(0, 3).every(title => [...rowIn(doc, title).querySelectorAll(".tag-name")].some(tag => tag.textContent === "#lecture")), () => "tagged: " + doc.getElementById("status").textContent + " / " + rowIn(doc, order[0]).querySelector(".tags").innerHTML);
  tick(page, rowIn(doc, order[0]));
  tick(page, rowIn(doc, order[3]));
  doc.getElementById("picked-tags").click();
  const lecture = [...menu.querySelectorAll("[role=menuitemcheckbox]")].find(item => item.textContent.includes("#lecture"));
  assert.equal(lecture.getAttribute("aria-checked"), "mixed", "some of those ticked have it");
  lecture.click();
  await until(() => [...rowIn(doc, order[3]).querySelectorAll(".tag-name")].some(tag => tag.textContent === "#lecture"), "given to the one without");
  doc.getElementById("picked-tags").click();
  [...menu.querySelectorAll("[role=menuitemcheckbox]")].find(item => item.textContent.includes("#lecture")).click();
  await until(() => !rowIn(doc, order[3]).querySelector(".tag-name") && !rowIn(doc, order[1]).querySelector(".tag-name"), "taken off all those ticked");
  assert.ok(rowIn(doc, order[0]).querySelector(".tag-name"), "not from the one not ticked");

  // Exported in one ZIP, with their folder.
  doc.getElementById("picked-export").click();
  await until(() => downloads.length === 1, "a ZIP saved");
  assert.match(downloads[0].name, /^selection-\d{4}-\d\d-\d\d\.zip$/);
  const zip = Buffer.from(await downloads[0].blob.arrayBuffer()).toString("latin1");
  assert.match(zip, /folders\.json/);

  // Escape leaves the selection, nothing ticked; « Terminer » too. Then two deleted, after one question.
  page.dispatchEvent(new page.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(bar.hidden, true);
  assert.ok(!list.classList.contains("selecting") && !doc.querySelector(".archive.picked"));
  mode.click();
  assert.equal(bar.querySelector(".selection-count").textContent, "Cochez des conversations", "nothing kept from before");
  mode.click();
  assert.equal(bar.hidden, true);
  mode.click();
  tick(page, rowIn(doc, order[0]));
  tick(page, rowIn(doc, order[1]));
  doc.getElementById("picked-delete").click();
  await until(() => doc.querySelectorAll(".archive").length === 2, () => "two left: " + titles(doc));
  assert.deepEqual(titles(doc), order.slice(2));
  assert.equal(bar.querySelector(".selection-count").textContent, "Cochez des conversations", "nothing ticked is left; still selecting");
});

test("the list shows on each row what « Paramètres » says, in this browser, as soon as it is chosen", async t => {
  const factory = new IDBFactory();
  const { page, doc, toWorker, start } = library(t, factory);
  const archive = archiveOf("gemini:prefs", "Réglages", { createdAt: "2026-12-10T10:00:00.000Z" });
  assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);
  start();
  await until(() => doc.querySelectorAll(".archive").length === 1, "one row");
  const item = () => doc.querySelector(".archive");
  assert.match(item().querySelector(".figures").textContent, /^2 messages · \d/);
  assert.match(item().querySelector(".dates").textContent, /^Mise à jour le .* · créée le /);
  assert.equal(item().querySelector(".provider").hidden, false);

  // The switches of « Paramètres ».
  const switches = Object.fromEntries([...doc.querySelectorAll("#list-shown input")].map(input => [input.dataset.pref, input]));
  assert.deepEqual(Object.keys(switches), ["provider", "folder", "tags", "messages", "media", "size", "updated", "created", "source", "excerpts"]);
  assert.ok(Object.values(switches).every(input => input.checked), "all shown at first");
  assert.equal(doc.getElementById("list-reset").disabled, true);
  const flip = key => { switches[key].checked = !switches[key].checked; switches[key].dispatchEvent(new page.Event("change")); };
  flip("size");
  flip("provider");
  flip("updated");
  await until(() => item().querySelector(".figures").textContent === "2 messages", () => "no size: " + item().querySelector(".figures").textContent);
  assert.equal(item().querySelector(".provider").hidden, true);
  assert.match(item().querySelector(".dates").textContent, /^Créée le /, "the day it was created, alone");
  flip("created");
  await until(() => item().querySelector(".dates").hidden, "no dates at all: their line goes");
  const actions = doc.getElementById("list-actions");
  actions.value = "hover";
  actions.dispatchEvent(new page.Event("change"));
  const density = doc.getElementById("list-density");
  density.value = "compact";
  density.dispatchEvent(new page.Event("change"));
  const list = doc.getElementById("archives");
  assert.ok(list.classList.contains("actions-hover") && list.classList.contains("compact"));
  // Kept for this browser: only what differs from the defaults.
  assert.deepEqual(JSON.parse(page.localStorage.getItem("archivist.list")), { provider: false, size: false, updated: false, created: false, actions: "hover", density: "compact" });

  // Back to the defaults.
  doc.getElementById("list-reset").click();
  await until(() => /^2 messages · \d/.test(item().querySelector(".figures").textContent), "size back");
  assert.equal(page.localStorage.getItem("archivist.list"), null);
  assert.ok(!list.classList.contains("compact"));

  // Chosen in another archives page: followed here.
  page.localStorage.setItem("archivist.list", JSON.stringify({ messages: false, size: false }));
  page.dispatchEvent(new page.StorageEvent("storage", { key: "archivist.list" }));
  await until(() => item().querySelector(".figures").hidden, "no figures: their line goes");
  assert.equal(switches.messages.checked, false);
});

test("the list is in the order « Paramètres » says, and a search shows its passages or not", async t => {
  const factory = new IDBFactory();
  const { page, doc, toWorker, start } = library(t, factory);
  const day = d => "2026-12-" + d + "T10:00:00.000Z";
  const saved = [
    archiveOf("gemini:b", "Bravo", { createdAt: day(10), updatedAt: day(18) }),
    archiveOf("gemini:a", "alpha", { createdAt: day(12), updatedAt: day(16), messages: [message("u1", "user", "Bonjour alpha " + "long ".repeat(400)), message("a1", "assistant", "Salut")] }),
    archiveOf("gemini:c", "Charlie", { createdAt: day(14), updatedAt: day(14) })
  ];
  for (const archive of saved) assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);
  start();
  await until(() => doc.querySelectorAll(".archive").length === 3, "three rows");
  assert.deepEqual(titles(doc), ["Bravo", "alpha", "Charlie"], "the latest update first");
  const sort = doc.getElementById("list-sort");
  assert.deepEqual([...sort.options].map(option => option.value), ["updated", "created", "title", "size", "provider"]);
  const sortBy = async (value, expected) => {
    sort.value = value;
    sort.dispatchEvent(new page.Event("change"));
    await until(() => titles(doc).join() === expected.join(), () => value + ": " + titles(doc).join());
  };
  await sortBy("created", ["Charlie", "alpha", "Bravo"]);
  await sortBy("title", ["alpha", "Bravo", "Charlie"]);
  await sortBy("size", ["alpha", "Bravo", "Charlie"]);
  assert.deepEqual(JSON.parse(page.localStorage.getItem("archivist.list")), { sort: "size" });

  // A search lists by what it found, with its passages unless they are hidden.
  const search = doc.getElementById("search");
  search.value = "Bonjour";
  search.dispatchEvent(new page.Event("input"));
  await until(() => doc.querySelectorAll(".archive .excerpts:not([hidden])").length === 3, "the passages");
  const excerpts = doc.querySelector("#list-shown input[data-pref=excerpts]");
  excerpts.checked = false;
  excerpts.dispatchEvent(new page.Event("change"));
  await until(() => doc.querySelectorAll(".archive .excerpts:not([hidden])").length === 0, "no passages");
  assert.match(doc.querySelector(".archive .figures").textContent, /^1 passage/, "their count stays");
  assert.deepEqual(JSON.parse(page.localStorage.getItem("archivist.list")), { excerpts: false, sort: "size" });
});
