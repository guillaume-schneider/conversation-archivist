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
  for (const name of ["data/merge", "data/search", "views/export/markdown-exporter"]) {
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


const tagsOf = doc => [...doc.querySelectorAll("#tag-list .tag-link")].map(link => link.textContent);
const rowIn = (doc, title) => [...doc.querySelectorAll(".archive")].find(item => item.querySelector(".title").textContent === title);
const pills = item => [...item.querySelectorAll(".tag-name")].map(tag => tag.textContent);

function typeTag(page, item, text, key = "Enter") {
  const add = item.querySelector(".tag-add");
  if (add) add.click();
  const field = item.querySelector(".tag-input");
  assert.ok(field, "a field to type the tag");
  field.value = text;
  field.dispatchEvent(new page.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

test("tags are added from the list, filter it, and are renamed or removed on every archive", async t => {
  const { page, doc, toWorker, start } = library(t, new IDBFactory());
  for (const archive of [archiveOf("gemini:first", "Manifeste YAML"), archiveOf("gemini:second", "Plan de migration"), archiveOf("gemini:third", "Recette")]) {
    assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);
  }
  start();
  await until(() => doc.querySelectorAll(".archive").length === 3, "listed");
  assert.equal(doc.getElementById("tag-section").hidden, true, "no tags yet");

  // Typed in a row: cleaned, kept open for the next one, each once.
  typeTag(page, rowIn(doc, "Manifeste YAML"), "#YAML");
  await until(() => pills(rowIn(doc, "Manifeste YAML")).length === 1, "tag added");
  assert.deepEqual(pills(rowIn(doc, "Manifeste YAML")), ["#YAML"]);
  assert.ok(rowIn(doc, "Manifeste YAML").querySelector(".tag-input"), "the field stays for another tag");
  typeTag(page, rowIn(doc, "Manifeste YAML"), "  travail   perso ");
  await until(() => pills(rowIn(doc, "Manifeste YAML")).length === 2, "second tag");
  typeTag(page, rowIn(doc, "Manifeste YAML"), "yaml");
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.deepEqual(pills(rowIn(doc, "Manifeste YAML")), ["#YAML", "#travail perso"]);
  rowIn(doc, "Manifeste YAML").querySelector(".tag-input").dispatchEvent(new page.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.ok(rowIn(doc, "Manifeste YAML").querySelector(".tag-add"), "closed");
  assert.equal(rowIn(doc, "Manifeste YAML").draggable, true, "draggable again");
  assert.deepEqual(tagsOf(doc), ["#travail perso1", "#YAML1"]);
  assert.deepEqual([...doc.querySelectorAll("#known-tags option")].map(option => option.value), ["travail perso", "YAML"]);

  // Another archive: a known tag keeps its spelling.
  typeTag(page, rowIn(doc, "Plan de migration"), "yaml");
  await until(() => pills(rowIn(doc, "Plan de migration")).length === 1, "tag on the second");
  assert.deepEqual(pills(rowIn(doc, "Plan de migration")), ["#YAML"]);
  assert.deepEqual(tagsOf(doc), ["#travail perso1", "#YAML2"]);
  const stored = (await toWorker({ type: "ARCHIVIST_LIBRARY_READ", key: "gemini:first" })).archive;
  assert.deepEqual(stored.tags, ["YAML", "travail perso"]);
  assert.ok(stored.updatedAt > "2026-12-18T10:00:00.000Z", "the change reaches the backup");

  // A pill filters the list; the filter shows above it and in the search.
  rowIn(doc, "Plan de migration").querySelector(".tag-name").click();
  await until(() => doc.querySelectorAll(".archive").length === 2, "filtered");
  assert.equal(page.location.search, "?tag=YAML");
  assert.equal(doc.getElementById("tag-filter").hidden, false);
  assert.equal(doc.querySelector(".tag-filter-name").textContent, "#YAML");
  assert.equal(doc.getElementById("search").placeholder, "Rechercher dans les archives #YAML");
  assert.equal(doc.querySelector('#tag-list .tag-link[aria-current="true"]').textContent, "#YAML2");

  // The filter goes with a folder: « Sans dossier » keeps it.
  doc.querySelector('.folder-link[data-folder="none"]').click();
  await until(() => page.location.search === "?folder=none&tag=YAML", () => "both kept: " + page.location.search);
  assert.equal(doc.querySelectorAll(".archive").length, 2);
  doc.getElementById("tag-clear").click();
  await until(() => doc.querySelectorAll(".archive").length === 3, "filter cleared");
  assert.equal(page.location.search, "?folder=none");

  // × on a pill takes the tag off that archive only.
  [...rowIn(doc, "Manifeste YAML").querySelectorAll(".tag")].find(tag => tag.textContent.startsWith("#travail")).querySelector(".tag-remove").click();
  await until(() => pills(rowIn(doc, "Manifeste YAML")).length === 1, "removed");
  assert.deepEqual(tagsOf(doc), ["#YAML2"]);

  // Renamed from the sidebar: every archive follows, and so does the filter.
  doc.querySelector("#tag-list .tag-link").click();
  await until(() => doc.querySelectorAll(".archive").length === 2, "filtered again");
  doc.querySelector("#tag-list .tag-rename").click();
  const field = doc.querySelector("#tag-list .tag-field");
  field.value = "Config";
  field.dispatchEvent(new page.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await until(() => tagsOf(doc).join() === "#Config2", () => "renamed: " + tagsOf(doc));
  assert.equal(new URLSearchParams(page.location.search).get("tag"), "Config");
  await until(() => doc.querySelectorAll(".archive").length === 2, "still filtered");
  assert.deepEqual(pills(rowIn(doc, "Plan de migration")), ["#Config"]);

  // Deleted from the sidebar: gone everywhere, the filter too.
  doc.querySelector("#tag-list .tag-delete").click();
  await until(() => doc.getElementById("tag-section").hidden && doc.querySelectorAll(".archive").length === 3, "deleted");
  assert.equal(new URLSearchParams(page.location.search).get("tag"), null);
  assert.equal(doc.querySelectorAll(".tag-name").length, 0);
  assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_READ", key: "gemini:second" })).archive.tags, undefined);
});

test("the reader edits the tags of the archive it shows", async t => {
  const { page, doc, toWorker, start } = library(t, new IDBFactory());
  assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive: archiveOf("gemini:read", "Lecture"), dropped: [] })).error, undefined);
  page.history.replaceState(null, "", "?key=gemini%3Aread");
  start();
  const box = doc.getElementById("reader-tags");
  await until(() => box.querySelector(".tag-add"), "reader tags");
  typeTag(page, box, "lecture");
  await until(() => pills(box).length === 1, "added in the reader");
  assert.deepEqual((await toWorker({ type: "ARCHIVIST_LIBRARY_READ", key: "gemini:read" })).archive.tags, ["lecture"]);
});

test("tags survive updates, are found by the search and written in Markdown", () => {
  const { mergeArchive } = modules["data/merge"];
  const tagged = archiveOf("gemini:merge", "Tagged", { tags: ["YAML", "travail"] });
  const capture = archiveOf("gemini:merge", "Tagged");
  capture.messages.push(message("u2", "user", "Encore"));
  const merged = mergeArchive(tagged, capture, tagged.key, "2026-12-18T12:00:00.000Z", true);
  assert.deepEqual(merged.archive.tags, ["YAML", "travail"]);

  const { searchArchive, searchTerms } = modules["data/search"];
  assert.ok(searchArchive(tagged, searchTerms("#yaml")), "found by its tag");
  assert.equal(searchArchive(archiveOf("gemini:other", "Other"), searchTerms("#yaml")), undefined);

  const markdown = modules["views/export/markdown-exporter"].exportMarkdown(tagged);
  assert.match(markdown, /^- Tags : #YAML, #travail$/m);
});
