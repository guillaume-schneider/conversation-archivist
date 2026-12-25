import { answerQuestions } from "./dialogs.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { JSDOM } from "jsdom";
import { bundleCode } from "./bundle.mjs";

const bundles = {};
before(async () => {
  for (const name of ["background/service-worker", "views/library/library"]) bundles[name] = await bundleCode(name, "iife");
  // The merge, the search and the export run against their own IndexedDB, like another page would.
  globalThis.indexedDB = new IDBFactory();
  globalThis.IDBKeyRange = IDBKeyRange;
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
    for (const fn of listeners) if (fn(request, { id: "archivist", origin: request.archive ? new URL(request.archive.conversation.url).origin : "https://gemini.google.com" }, resolve) === true) return;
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

test("one consultation row covers its providers and analyst, and opens an addressable reader", async t => {
  const factory = new IDBFactory();
  const { page, doc, toWorker, downloads, start } = library(t, factory);
  page.navigator.locks = { request: (_, options, callback) => callback({}) };
  page.scrollTo = () => {};
  const createdAt = "2026-12-19T10:00:00.000Z";
  const answers = [];
  for (const [i, site] of ["chatgpt", "claude", "gemini", "claude", "gemini"].entries()) {
    const url = {chatgpt:"https://chatgpt.com/c/",claude:"https://claude.ai/chat/",gemini:"https://gemini.google.com/app/"}[site];
    const archive = archiveOf(site + ":part" + i, "Source " + i, {provider:site});
    archive.conversation.url = url + "part" + i;
    await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] });
    answers.push({ site, state: "saved", markdown: "Salut", source: { key: archive.key, url: archive.conversation.url } });
  }
  const rows = [{ id: "group", turns: [
    { createdAt, question: "Mon comparatif", answers: answers.slice(0, 3), analysis: [{createdAt, question:"Bilan", answers:[answers[3]]}] },
    { createdAt, question: "Encore", answers: [answers[0]] }
  ] }];
  const db = await new Promise(resolve => {
    const request = factory.open("archivist-library");
    request.onsuccess = () => resolve(request.result);
  });
  db.transaction("settings", "readwrite").objectStore("settings").put(rows, "consultations-v1");
  db.close();
  start();
  const find = selector => doc.querySelector(selector);
  await until(() => find(".consultation-row"), "group in list");
  assert.deepEqual(titles(doc), ["Mon comparatif", "Source 4"]);
  assert.equal(find("#view-archives .count").textContent, "2");
  assert.equal(find('.folder-link[data-folder=""] .count').textContent, "2");
  const mode = find("#select-mode");
  mode.click();
  assert.equal(find(".source-rows").hidden, false);
  mode.click();
  assert.equal(find(".source-rows").hidden, true);
  assert.equal(find(".show-sources").getAttribute("aria-expanded"), "false");
  find(".show-sources").click();
  assert.equal(doc.querySelectorAll(".source-rows .archive").length, 4);
  mode.click();
  mode.click();
  assert.equal(find(".source-rows").hidden, false, "a manually expanded consultation stays expanded");
  find(".show-sources").click();
  mode.click();
  find("#search").value = "salut";
  find("#search").dispatchEvent(new page.Event("input"));
  await until(() => find("#search-count").textContent.includes("2 archives"), "grouped matches");
  assert.equal(find(".source-rows").hidden, false, "expanded after the list is redrawn during selection");
  page.dispatchEvent(new page.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(find(".source-rows").hidden, true, "leaving selection collapses the redrawn consultation");
  find(".consultation-row .title").click();
  await until(() => find("#consultation-view"), "reader");
  assert.equal(page.location.search, "?consultation=group");
  assert.equal(find("#list-view").hidden, true);
  assert.equal(find(".compare-heading h1").textContent, "Mon comparatif");
  assert.equal(doc.querySelectorAll(".compare-question").length, 2);
  assert.ok(find("[data-adviser]") && find(".compare-analyst"), "analyst shown by default");
  assert.ok(find("[data-export-zip]"));
  assert.ok(find(".compare-question .bf-message-tools"));
  find("[data-compose]").click();
  const field = find(".passages input");
  field.value = "Mon brouillon";
  field.dispatchEvent(new page.Event("input"));
  // By default the export is raw: the sites' answers only.
  assert.equal(find(".compare-top .export-analyst").hidden, false);
  assert.equal(find("[data-export-analyst]").checked, false);
  find("[data-export-zip]").click();
  await until(() => downloads.length === 1, "raw consultation ZIP saved");
  const raw = Buffer.from(await downloads[0].blob.arrayBuffer()).toString("utf8");
  assert.match(raw, /consultations\.json/);
  assert.match(raw, /Mon brouillon/);
  assert.match(raw, /"analystOmitted":true/);
  assert.equal(raw.match(/\/conversation\.json/g).length,6); // Three sources: the analyst's thread is left out.
  assert.doesNotMatch(raw, /Bilan/);
  // Ticked: the Analyste's dialogue and conversation too.
  find("[data-export-analyst]").click();
  await until(() => !find("[data-export-zip]").disabled, "export ready again");
  find("[data-export-zip]").click();
  await until(() => downloads.length === 2, "complete consultation ZIP saved");
  const zip = Buffer.from(await downloads[1].blob.arrayBuffer()).toString("utf8");
  assert.equal(zip.match(/\/conversation\.json/g).length,8); // Four sources, local headers and central directory.
  assert.match(zip, /Bilan/);
  // The same panel as beside a conversation: switched off from its foot, the ✧ commands go.
  find(".compare-analyst").click();
  await until(() => find(".analyst .analyst-off"), "the Analyste's panel");
  find(".analyst .analyst-off").click();
  await until(() => !find(".analyst") && !find(".compare-analyst") && !find("[data-adviser]") && !find(".compare-ask"), "the Analyste switched off");
  page.history.back();
  await until(() => !find("#consultation-view") && !find("#list-view").hidden, "back to list");
  page.history.forward();
  await until(() => find("#consultation-view"), "forward to reader");
  find("[data-compose]").click();
  assert.equal(find(".passages input").value, "Mon brouillon");
  page.confirm = () => true;
  find("[data-delete]").click();
  await until(() => doc.querySelectorAll("#archives > .archive").length === 5, "unlinked sources");
  const input = find("#import-file");
  Object.defineProperty(input, "files", {value:[new File([downloads[1].blob],downloads[1].name)]});
  input.dispatchEvent(new page.Event("change"));
  await until(() => find(".consultation-row"), "restored grouping");
  assert.deepEqual(titles(doc), ["Mon comparatif", "Source 4"]);
  find(".consultation-row .title").click();
  await until(() => find("[data-compose]"), "restored consultation");
  find("[data-compose]").click();
  assert.equal(find(".passages input").value, "Mon brouillon");
});

test("a consultation is renamed, tagged and filed as a conversation is: its own folder and tags place it", async t => {
  const factory = new IDBFactory();
  const { page, doc, toWorker, start } = library(t, factory);
  page.navigator.locks = { request: (_, options, callback) => callback({}) };
  const createdAt = "2026-12-19T10:00:00.000Z";
  const answers = [];
  for (const key of ["gemini:a", "gemini:b"]) {
    const archive = archiveOf(key, "Source " + key);
    await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] });
    answers.push({ site: "gemini", state: "saved", markdown: "Salut", source: { key, url: archive.conversation.url } });
  }
  await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive: archiveOf("gemini:c", "Autre"), dropped: [] });
  const db = await new Promise(resolve => {
    const request = factory.open("archivist-library");
    request.onsuccess = () => resolve(request.result);
  });
  db.transaction("settings", "readwrite").objectStore("settings").put([{ id: "group", turns: [{ createdAt, question: "Quel écran ?", answers }] }], "consultations-v1");
  db.close();
  start();
  const group = () => doc.querySelector(".consultation-row");
  const own = selector => group()?.querySelector(":scope > .archive-main " + selector) ?? group()?.querySelector(":scope > .actions " + selector);
  const folderItems = () => [...doc.querySelectorAll("#folder-list .folder-link")].map(link => link.querySelector(".name").textContent + " " + link.querySelector(".count").textContent);
  await until(() => group(), "listed");
  assert.deepEqual(titles(doc), ["Quel écran ?", "Autre"]);

  // Renamed in place; emptied, its first question again.
  own(".rename").click();
  const field = own(".title-field");
  assert.equal(field.placeholder, "Laisser vide pour la première question");
  field.value = "  Comparatif écrans ";
  field.dispatchEvent(new page.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await until(() => own(".title")?.textContent === "Comparatif écrans", () => "renamed: " + own(".title")?.textContent);

  // Tagged: in the sidebar with the conversations' tags; the tag shows it though its conversations have none.
  own(".tag-add").click();
  own(".tag-input").value = "achat";
  own(".tag-input").dispatchEvent(new page.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await until(() => [...doc.querySelectorAll("#tag-list .tag-link")].some(link => link.textContent === "#achat1"), "the tag listed");
  own(".tag-input")?.dispatchEvent(new page.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  own(".tag-name").click();
  await until(() => page.location.search === "?tag=achat" && titles(doc).join() === "Comparatif écrans", () => "by its tag: " + titles(doc));

  // Filed in a folder of its own: counted there once, out of « Sans dossier », with all its conversations.
  doc.getElementById("new-folder").click();
  doc.getElementById("folder-name").value = "Maison";
  doc.getElementById("folder-form").dispatchEvent(new page.Event("submit", { cancelable: true }));
  await until(() => folderItems().includes("Maison 0"), () => "folder: " + folderItems());
  doc.querySelector('.folder-link[data-folder=""]').click();
  doc.querySelector('#tag-list .tag-link[aria-current="true"]')?.click();
  await until(() => titles(doc).length === 2 && group(), "all again");
  own(".move").click();
  const menu = doc.getElementById("move-menu");
  assert.deepEqual([...menu.querySelectorAll("button")].map(item => item.textContent), ["Avec ses conversations", "Maison", "+ Nouveau dossier…"]);
  assert.equal(menu.querySelector('[aria-checked="true"]').textContent, "Avec ses conversations");
  [...menu.querySelectorAll("button")].find(item => item.textContent === "Maison").click();
  await until(() => folderItems().join() === "Toutes les archives 2,Sans dossier 1,Maison 1", () => "counted: " + folderItems());
  doc.querySelector(".folder-link:not([data-folder='']):not([data-folder='none'])").click();
  await until(() => titles(doc).join() === "Comparatif écrans", () => "in its folder: " + titles(doc));
  own(".show-sources").click();
  assert.equal(group().querySelectorAll(".source-rows .archive").length, 2, "with its conversations, though they are in no folder");
  doc.querySelector('.folder-link[data-folder="none"]').click();
  await until(() => titles(doc).join() === "Autre", () => "not in « Sans dossier »: " + titles(doc));
  doc.querySelector('.folder-link[data-folder=""]').click();
  await until(() => titles(doc).join() === "Comparatif écrans,Autre", () => "all: " + titles(doc));
  own(".show-sources").click();
  assert.equal(group().querySelectorAll(".source-rows .archive").length, 2, "its conversations under it, not beside it");

  // Kept: what the backup carries, and reads back.
  const rows = await page.eval(`new Promise(resolve => {
    const request = indexedDB.open("archivist-library");
    request.onsuccess = () => { const all = request.result.transaction("consultations").objectStore("consultations").getAll(); all.onsuccess = () => resolve(all.result); };
  })`);
  assert.equal(rows[0].title, "Comparatif écrans");
  assert.deepEqual(rows[0].tags, ["achat"]);
  assert.match(rows[0].folderId, /^[\w-]+$/);
});

test("the Analyste's conversation is not listed on its own and rows stay uncluttered", async t => {
  const factory = new IDBFactory();
  const { page, doc, toWorker, start } = library(t, factory);
  page.scrollTo = () => {};
  await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive: archiveOf("gemini:long", "Projet long"), dropped: [] });
  const thread = archiveOf("claude:bilan", "Dialogue de l’Analyste", { provider: "claude" });
  thread.conversation.url = "https://claude.ai/chat/bilan";
  await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive: thread, dropped: [] });
  const createdAt = "2026-12-21T10:00:00.000Z";
  const db = await new Promise(resolve => {
    const request = factory.open("archivist-library");
    request.onsuccess = () => resolve(request.result);
  });
  await new Promise(resolve => {
    const tx = db.transaction("analyses", "readwrite");
    tx.objectStore("analyses").put({ key: "gemini:long", updatedAt: createdAt, turns: [{ createdAt, question: "Critique", archiveVersion: createdAt,
      answers: [{ site: "claude", state: "saved", markdown: "Avis", source: { key: "claude:bilan", url: thread.conversation.url } }] }] });
    tx.oncomplete = resolve;
  });
  db.close();
  start();
  await until(() => doc.querySelector(".archive .title"), "list");
  assert.deepEqual(titles(doc), ["Projet long"]);
  assert.equal(rowIn(doc, "Projet long").querySelector(".analyst-thread"), null);
});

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
  const list = doc.getElementById("archives");
  assert.ok(list.classList.contains("actions-hover"), "the actions shown as a row is pointed at, by default");
  const actions = doc.getElementById("list-actions");
  actions.value = "always";
  actions.dispatchEvent(new page.Event("change"));
  const density = doc.getElementById("list-density");
  density.value = "compact";
  density.dispatchEvent(new page.Event("change"));
  assert.ok(!list.classList.contains("actions-hover") && list.classList.contains("compact"));
  // Kept for this browser: only what differs from the defaults.
  assert.deepEqual(JSON.parse(page.localStorage.getItem("archivist.list")), { provider: false, size: false, updated: false, created: false, actions: "always", density: "compact" });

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

test("a row opens where it is clicked, outside its buttons; « ⋯ » holds the export and the link to the site", async t => {
  const factory = new IDBFactory();
  const { page, doc, toWorker, start } = library(t, factory);
  const archive = archiveOf("gemini:click", "Cliquée");
  assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);
  start();
  await until(() => doc.querySelectorAll(".archive").length === 1, "one row");
  const item = doc.querySelector(".archive");
  const more = item.querySelector("details.more");
  assert.ok(more.querySelector(".export select") && more.querySelector(".source"), "the export and the link behind « ⋯ »");
  more.querySelector("summary").click();
  assert.equal(more.open, true);
  more.querySelector(".export select").click();
  assert.equal(page.location.search, "", "a click in the menu opens nothing");
  doc.getElementById("search").click();
  assert.equal(more.open, false, "the menu closes as one clicks elsewhere");
  item.querySelector(".figures").click();
  await until(() => !doc.getElementById("reader").hidden, "the conversation opened from its row");
  assert.match(page.location.search, /key=gemini%3Aclick/);
});
