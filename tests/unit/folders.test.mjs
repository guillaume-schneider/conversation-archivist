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
  // The folder list and the merge run against their own IndexedDB, like another page would.
  globalThis.indexedDB = new IDBFactory();
  globalThis.IDBKeyRange = IDBKeyRange;
  for (const name of ["data/folders", "sync/memory-folder", "data/merge"]) {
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

test("archives are filed in colored folders from the list, by menu or by drag, and stay when a folder goes", async t => {
  const { page, doc, toWorker, start } = library(t, new IDBFactory());
  const first = archiveOf("gemini:first", "Manifeste YAML");
  const second = archiveOf("gemini:second", "Plan de migration");
  for (const archive of [first, second]) assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);
  start();
  const folderItems = () => [...doc.querySelectorAll("#folder-list .folder-link")].map(link => link.querySelector(".name").textContent + " " + link.querySelector(".count").textContent);
  const rowOf = title => [...doc.querySelectorAll(".archive")].find(item => item.querySelector(".title").textContent === title);
  await until(() => doc.querySelectorAll(".archive").length === 2, "listed");
  assert.deepEqual(folderItems(), ["Toutes les archives 2", "Sans dossier 2"]);

  // A new folder: a name and a color.
  const editor = doc.getElementById("folder-editor");
  const submit = () => doc.getElementById("folder-form").dispatchEvent(new page.Event("submit", { cancelable: true }));
  doc.getElementById("new-folder").click();
  assert.equal(editor.open, true);
  assert.equal(doc.querySelectorAll('#swatches input[name="folder-color"]').length, 10);
  assert.equal(doc.querySelector('#swatches input:checked').value, "bleu", "the first free color");
  assert.equal(doc.getElementById("swatch-name").textContent, "· Bleu", "the color is named");
  doc.getElementById("folder-name").value = "  Projet   YAML ";
  doc.querySelector('#swatches input[value="bleu"]').checked = true;
  submit();
  await until(() => folderItems().includes("Projet YAML 0"), () => "folder listed: " + folderItems());
  assert.equal(editor.open, false);
  assert.equal(doc.querySelector('.folder-item[data-color="bleu"] .name').textContent, "Projet YAML");

  // Names are unique, whatever the case.
  doc.getElementById("new-folder").click();
  assert.equal(doc.querySelector('#swatches input:checked').value, "ambre", "the next free color");
  doc.getElementById("folder-name").value = "projet yaml";
  submit();
  await until(() => doc.getElementById("folder-error").textContent, "refused");
  assert.match(doc.getElementById("folder-error").textContent, /s’appelle déjà/);
  doc.getElementById("folder-cancel").click();

  // « Ranger » lists the folders; choosing one files the archive.
  rowOf("Manifeste YAML").querySelector(".move").click();
  const menu = doc.getElementById("move-menu");
  assert.equal(menu.hidden, false);
  assert.deepEqual([...menu.querySelectorAll("button")].map(item => item.textContent), ["Sans dossier", "Projet YAML", "+ Nouveau dossier…"]);
  assert.equal(menu.querySelector('[aria-checked="true"]').textContent, "Sans dossier");
  [...menu.querySelectorAll("button")].find(item => item.textContent === "Projet YAML").click();
  assert.equal(menu.hidden, true);
  await until(() => folderItems().includes("Projet YAML 1"), () => "counted: " + folderItems());
  // The folders' column is drawn before the rows: wait for the row too.
  await until(() => rowOf("Manifeste YAML").dataset.color === "bleu", "the row's edge takes the color");
  const chip = rowOf("Manifeste YAML").querySelector(".folder-chip");
  assert.equal(chip.hidden, false);
  assert.equal(chip.dataset.color, "bleu");
  assert.equal(chip.textContent, "Projet YAML");
  const stored = (await toWorker({ type: "ARCHIVIST_LIBRARY_READ", key: first.key })).archive;
  const folderId = stored.folderId;
  assert.ok(folderId);
  assert.ok(stored.updatedAt > first.updatedAt, "the move reaches the backup");

  // The folder shown: its archives only, its name above them, the search within it.
  doc.querySelector(`.folder-link[data-folder="${folderId}"]`).click();
  await until(() => doc.querySelectorAll(".archive").length === 1, "filtered");
  assert.equal(page.location.search, "?folder=" + folderId);
  assert.equal(doc.getElementById("folder-head").hidden, false);
  assert.equal(doc.getElementById("folder-title").textContent, "Projet YAML");
  assert.equal(doc.getElementById("search").placeholder, "Rechercher dans « Projet YAML »");
  assert.equal(doc.querySelector(`.folder-link[data-folder="${folderId}"]`).getAttribute("aria-current"), "true");
  assert.equal(rowOf("Manifeste YAML").querySelector(".folder-chip").hidden, true, "no chip inside its own folder");

  // Dragged onto the folder from « Sans dossier ».
  doc.querySelector('.folder-link[data-folder="none"]').click();
  await until(() => rowOf("Plan de migration") && doc.querySelectorAll(".archive").length === 1, "unfiled shown");
  const data = new Map();
  const transfer = { types: [], setData(type, value) { data.set(type, value); this.types.push(type); }, getData: type => data.get(type) ?? "", effectAllowed: "", dropEffect: "" };
  const drag = (target, type) => {
    const event = new page.Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: transfer });
    target.dispatchEvent(event);
    return event;
  };
  drag(rowOf("Plan de migration"), "dragstart");
  const target = doc.querySelector(`.folder-link[data-folder="${folderId}"]`);
  assert.equal(drag(target, "dragover").defaultPrevented, true, "the folder takes the drop");
  drag(target, "drop");
  await until(() => folderItems().includes("Projet YAML 2") && folderItems().includes("Sans dossier 0"), () => "dropped: " + folderItems());
  assert.match(doc.getElementById("folder-empty").textContent, /Toutes les archives sont rangées/);

  // Renamed and recolored; then deleted: its archives stay, in no folder.
  doc.querySelector(`.folder-link[data-folder="${folderId}"]`).click();
  await until(() => !doc.getElementById("folder-head").hidden && doc.getElementById("folder-title").textContent === "Projet YAML", "folder shown");
  doc.getElementById("folder-edit").click();
  assert.equal(doc.getElementById("folder-delete").hidden, false);
  doc.getElementById("folder-name").value = "YAML";
  doc.querySelector('#swatches input[value="framboise"]').checked = true;
  submit();
  await until(() => doc.getElementById("folder-title").textContent === "YAML", "renamed");
  assert.equal(doc.getElementById("folder-head").dataset.color, "framboise");
  doc.getElementById("folder-edit").click();
  doc.getElementById("folder-delete").click();
  await until(() => folderItems().join() === "Toutes les archives 2,Sans dossier 2", () => "deleted: " + folderItems());
  assert.equal(page.location.search, "", "back to every archive");
  assert.equal(doc.querySelectorAll(".archive").length, 2);
  assert.ok([...doc.querySelectorAll(".archive .folder-chip")].every(item => item.hidden));
});

test("a ZIP carries its folder: imported into an empty library, the archive comes back filed", async t => {
  const factory = new IDBFactory();
  const here = library(t, factory);
  assert.equal((await here.toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive: archiveOf("gemini:zip", "Relecture"), dropped: [] })).error, undefined);
  here.start();
  const { doc } = here;
  await until(() => doc.querySelector(".archive"), "listed");
  doc.getElementById("new-folder").click();
  doc.getElementById("folder-name").value = "Lectures";
  doc.querySelector('#swatches input[value="violet"]').checked = true;
  doc.getElementById("folder-form").dispatchEvent(new here.page.Event("submit", { cancelable: true }));
  await until(() => doc.querySelector('.folder-item[data-color="violet"]'), "created");
  doc.querySelector(".archive .move").click();
  [...doc.querySelectorAll("#move-menu button")].find(item => item.textContent === "Lectures").click();
  await until(() => !doc.querySelector(".archive .folder-chip").hidden, "filed");

  // The whole folder, as one ZIP; and the archive alone.
  doc.querySelector('.folder-item[data-color="violet"] .folder-link').click();
  await until(() => !doc.getElementById("folder-export").hidden, "folder shown");
  doc.getElementById("folder-export").click();
  await until(() => here.downloads.length === 1, "folder exported");
  assert.equal(here.downloads[0].name, "Lectures.zip");
  const folderZip = new Uint8Array(await here.downloads[0].blob.arrayBuffer());
  doc.querySelector(".archive .download").click();
  await until(() => here.downloads.length === 2, "archive exported");

  for (const [label, bytes] of [["folder", folderZip], ["archive", new Uint8Array(await here.downloads[1].blob.arrayBuffer())]]) {
    const fresh = library(t, new IDBFactory());
    fresh.start();
    await until(() => !fresh.doc.getElementById("empty").hidden, "empty library");
    const input = fresh.doc.getElementById("import-file");
    Object.defineProperty(input, "files", { value: [new File([bytes], label + ".zip", { type: "application/zip" })], configurable: true });
    input.dispatchEvent(new fresh.page.Event("change"));
    await until(() => fresh.doc.querySelector(".archive"), label + " imported");
    await until(() => fresh.doc.querySelector('.folder-item[data-color="violet"]'), label + ": folder restored");
    const chip = fresh.doc.querySelector(".archive .folder-chip");
    assert.equal(chip.hidden, false, label);
    assert.equal(chip.textContent, "Lectures");
  }
});

test("folders from two browsers merge: the later change wins, a deletion stays deleted", async () => {
  const { mergeFolders, parseFolders, createFolder, editFolder, deleteFolder, folderRecords, listFolders, syncFolderList } = modules["data/folders"];
  const a = { id: "a", name: "A", color: "vert", updatedAt: "2026-12-18T10:00:00.000Z" };
  const later = { ...a, name: "A bis", updatedAt: "2026-12-18T11:00:00.000Z" };
  assert.deepEqual(mergeFolders([a], [later]), [later]);
  assert.deepEqual(mergeFolders([later], [a]), [later]);
  const gone = { ...a, deleted: true };
  assert.deepEqual(mergeFolders([a], [gone]), [gone], "a deletion wins a tie");
  assert.deepEqual(parseFolders('{"folders":[{"id":"x y","name":"N","updatedAt":"2026-12-18T10:00:00.000Z"},{"id":"b","name":" B ","color":"pourpre","updatedAt":"2026-12-18T10:00:00.000Z","extra":1}]}'),
    [{ id: "b", name: "B", color: "gris", updatedAt: "2026-12-18T10:00:00.000Z" }]);
  // The first palette's names still read: each color has its nearest new one.
  assert.deepEqual(parseFolders(JSON.stringify([{ id: "c", name: "C", color: "vert", updatedAt: a.updatedAt }, { id: "d", name: "D", color: "rouge", updatedAt: a.updatedAt }]))
    .map(folder => folder.color), ["sauge", "framboise"]);

  // This browser's folders reach folders.json, and the other browser's come back.
  const { MemoryFolder } = modules["sync/memory-folder"];
  const root = new MemoryFolder("base");
  const mine = await createFolder("Travail", "bleu");
  await syncFolderList(root, "central:base");
  const written = () => root.getFileHandle("folders.json").then(handle => handle.getFile()).then(file => file.text()).then(parseFolders);
  assert.deepEqual((await written()).map(folder => folder.name), ["Travail"]);
  const theirs = { id: "theirs", name: "Perso", color: "rose", updatedAt: new Date(Date.now() + 1000).toISOString() };
  const renamed = { ...mine, name: "Boulot", updatedAt: new Date(Date.now() + 2000).toISOString() };
  const file = await root.getFileHandle("folders.json", { create: true });
  const writable = await file.createWritable();
  await writable.write(JSON.stringify({ folders: [renamed, theirs] }));
  await writable.close();
  await syncFolderList(root, "central:base");
  assert.deepEqual((await listFolders()).map(folder => folder.name), ["Boulot", "Perso"]);
  await assert.rejects(editFolder(theirs.id, { name: "boulot" }), /s’appelle déjà/);
  await deleteFolder(theirs.id);
  await syncFolderList(root, "central:base");
  assert.equal((await written()).find(folder => folder.id === theirs.id).deleted, true);
  assert.equal((await folderRecords()).length, 2, "the deletion is kept to be shared");
  assert.deepEqual((await listFolders()).map(folder => folder.name), ["Boulot"]);

  // Updates from the site keep the folder; another stored version decides where it is.
  const { mergeArchive } = modules["data/merge"];
  const filed = archiveOf("gemini:merge", "Filed", { folderId: mine.id });
  const capture = archiveOf("gemini:merge", "Filed");
  delete capture.folderId;
  capture.messages.push(message("u2", "user", "Encore"));
  const merged = mergeArchive(filed, capture, filed.key, "2026-12-18T12:00:00.000Z", true);
  assert.equal(merged.archive.folderId, mine.id);
  assert.equal(merged.archive.messages.length, 3);
});
