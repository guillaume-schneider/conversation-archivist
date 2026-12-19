import { answerQuestions } from "./dialogs.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { JSDOM } from "jsdom";
import { build } from "vite";

const bundles = {};
const modules = {};
before(async () => {
  globalThis.indexedDB = new IDBFactory();
  globalThis.IDBKeyRange = IDBKeyRange;
  for (const name of ["data/folios", "sync/memory-folder", "views/export/folio-exporter"]) {
    const result = await build({
      configFile: false, logLevel: "silent",
      build: { write: false, minify: false, rollupOptions: { input: "src/" + name + ".ts", preserveEntrySignatures: "strict", output: { format: "es", inlineDynamicImports: true } } }
    });
    modules[name] = await import("data:text/javascript;base64," + Buffer.from(result.output.find(entry => entry.type === "chunk").code).toString("base64"));
  }
  for (const name of ["background/service-worker", "views/library/library"]) {
    const result = await build({
      configFile: false, logLevel: "silent",
      build: { write: false, minify: false, rollupOptions: { input: "src/" + name + ".ts", output: { format: "iife", inlineDynamicImports: true } } }
    });
    bundles[name] = result.output.find(entry => entry.type === "chunk").code;
  }
});

const message = (id, role, text, html = "<p>" + text + "</p>") => ({ id, index: 0, role, text, markdown: text, html, sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] });
const reply = message("a1", "assistant",
  "L’offre gratuite limite à 100 Go par mois.\nL’offre Pro limite à 1 To par mois.",
  "<p>L’offre gratuite limite à <strong>100 Go</strong> par mois.</p>\n<p>L’offre Pro limite à 1 To par mois.</p>");
const archiveOf = (key, extra = {}) => ({
  schemaVersion: "1.0.0", provider: "claude", key, createdAt: "2026-12-18T10:00:00.000Z", updatedAt: "2026-12-18T10:00:00.000Z", revisions: [],
  conversation: { title: "Hébergement", url: "https://claude.ai/chat/" + key.slice(7), exportedAt: "2026-12-18T10:00:00.000Z" },
  messages: [message("u1", "user", "Quelle offre ?"), reply],
  sources: [], attachments: [], artifacts: [],
  diagnostics: { status: "complete", provider: "claude", messageCount: 2, sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: [] },
  ...extra
});

function library(t) {
  const factory = new IDBFactory();
  const worker = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => worker.close());
  const listeners = [];
  Object.assign(worker, { indexedDB: factory, IDBKeyRange, structuredClone });
  worker.chrome = { runtime: { id: "archivist", onMessage: { addListener(fn) { listeners.push(fn); } } } };
  worker.eval(bundles["background/service-worker"]);
  const toWorker = request => new Promise(resolve => {
    for (const fn of listeners) if (fn(request, { id: "archivist", origin: "https://claude.ai" }, resolve) === true) return;
  });
  const page = new JSDOM(readFileSync("src/views/library/library.html"), { url: "https://archivist.test/src/library/library.html", runScripts: "outside-only", pretendToBeVisual: true }).window;
  t.after(() => page.close());
  Object.assign(page, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File, Response });
  page.URL.createObjectURL = () => "blob:x";
  page.URL.revokeObjectURL = () => {};
  page.chrome = { runtime: { id: "archivist", getURL: path => "chrome-extension://archivist/" + path, sendMessage: async () => undefined, onMessage: { addListener() {} } } };
  answerQuestions(page);
  const dialogs = page.HTMLDialogElement.prototype;
  dialogs.showModal = function () { this.open = true; };
  dialogs.close = function () { if (!this.open) return; this.open = false; this.dispatchEvent(new page.Event("close")); };
  return { page, doc: page.document, toWorker, start: () => page.eval(bundles["views/library/library"]) };
}

const until = async (check, label) => {
  const deadline = Date.now() + 5000;
  while (!(await check())) {
    assert.ok(Date.now() < deadline, typeof label === "function" ? label() : label);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
};

const brin = (id, messageId, exact, createdAt, extra = {}) => ({ id, messageId, quote: { exact, prefix: "", suffix: "" }, markdown: exact, createdAt, updatedAt: createdAt, ...extra });

test("folios: kept, changed, merged from two browsers, read back from a file, shared by folios.json", async () => {
  const { createFolio, editFolio, deleteFolio, listFolios, folioRecords, folioBrin, folioText, mergeFolios, parseFolios, serializeFolios, syncFolioList } = modules["data/folios"];
  const folio = await createFolio("  Site   vitrine ", [folioText("## Contraintes"), folioBrin("claude:host", "b1")]);
  assert.equal(folio.title, "Site vitrine");
  const edited = await editFolio(folio.id, draft => ({ ...draft, title: "", items: [...draft.items].reverse() }));
  assert.equal(edited.title, "Folio", "an empty title has a name");
  assert.deepEqual(edited.items.map(item => item.kind), ["brin", "text"]);
  assert.ok(edited.updatedAt > folio.updatedAt);
  await assert.rejects(editFolio("nope", draft => draft), /n’existe plus/);

  const theirs = { ...edited, title: "Leur titre", updatedAt: new Date(Date.parse(edited.updatedAt) + 1000).toISOString() };
  assert.deepEqual(mergeFolios([edited], [theirs]), [theirs], "the later folio wins whole");
  assert.deepEqual(parseFolios(JSON.stringify({ folios: [
    { id: "x y", title: "Mauvais id", items: [], updatedAt: "2026-12-18T10:00:00.000Z" },
    { id: "f", title: " Bon ", updatedAt: "2026-12-18T10:00:00.000Z", items: [
      { kind: "text", id: "t1", markdown: "Texte" }, { kind: "brin", id: "i1", archiveKey: "claude:host", brinId: "b1" },
      { kind: "brin", id: "i2", archiveKey: "claude:host" }, { kind: "image", id: "i3" }, "rien"
    ] }
  ] })), [{ id: "f", title: "Bon", createdAt: "2026-12-18T10:00:00.000Z", updatedAt: "2026-12-18T10:00:00.000Z", items: [
    { kind: "text", id: "t1", markdown: "Texte" }, { kind: "brin", id: "i1", archiveKey: "claude:host", brinId: "b1" }
  ] }]);
  assert.equal(parseFolios("pas du json").length, 0);

  // Shared through folios.json: this browser's go there, another's come back, deletions stay.
  const { MemoryFolder } = modules["sync/memory-folder"];
  const root = new MemoryFolder("base");
  await syncFolioList(root, "central:base");
  const written = () => root.getFileHandle("folios.json").then(handle => handle.getFile()).then(file => file.text()).then(parseFolios);
  assert.deepEqual((await written()).map(each => each.title), ["Folio"]);
  const other = { id: "other", title: "Autre navigateur", items: [], createdAt: theirs.createdAt, updatedAt: theirs.updatedAt };
  const writable = await (await root.getFileHandle("folios.json", { create: true })).createWritable();
  await writable.write(serializeFolios([theirs, other]));
  await writable.close();
  await syncFolioList(root, "central:base");
  assert.deepEqual((await listFolios()).map(each => each.title).sort(), ["Autre navigateur", "Leur titre"]);
  await deleteFolio("other");
  await syncFolioList(root, "central:base");
  assert.equal((await written()).find(each => each.id === "other").deleted, true);
  assert.equal((await folioRecords()).length, 2);
  assert.deepEqual((await listFolios()).map(each => each.title), ["Leur titre"]);
});

test("a kept folio's text keeps its order and the user's text between the brins", () => {
  const { keptFolioForAi, keptFolioMarkdown } = modules["views/export/folio-exporter"];
  const entry = { brin: brin("b1", "a1", "100 Go par mois", "2026-12-18T11:00:00.000Z", { labels: ["contrainte"], note: "Assez" }), title: "Hébergement", provider: "claude", messageNumber: 2 };
  const kept = { title: "Site", date: "2026-12-18T15:00:00.000Z", parts: [{ kind: "text", markdown: "## Contexte\nUn site vitrine." }, { kind: "brin", entry }, { kind: "text", markdown: "  " }] };
  const forAi = keptFolioForAi(kept);
  assert.match(forAi, /^---\nfolio: "Site"\nbrins: 1\nconversations: 1\ncomposé: 2026-12-18\n---\n/);
  assert.match(forAi, /<folio>\n<texte>\n## Contexte\nUn site vitrine.\n<\/texte>\n\n<brin source="Claude · Hébergement · message 2" date="2026-12-18" étiquettes="contrainte">/);
  assert.equal(forAi.match(/<texte>/g).length, 1, "an empty text is left out");
  assert.equal(keptFolioMarkdown(kept),
    "# Site\n\n18 décembre 2026 · 1 brin\n\n## Contexte\nUn site vitrine.\n\n> 100 Go par mois\n\n**Note :** Assez\n\n— Claude · Hébergement · message 2, 18 décembre 2026 · #contrainte\n");
});

test("« Garder ce folio », then its page: order, text, more brins, a brin gone, the list", async t => {
  const { page, doc, toWorker, start } = library(t);
  const save = async archive => assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);
  await save(archiveOf("claude:host", { brins: [
    brin("b1", "a1", "100 Go par mois", "2026-12-18T11:00:00.000Z", { labels: ["contrainte"] }),
    brin("b2", "u1", "Quelle offre", "2026-12-18T12:00:00.000Z")
  ] }));
  await save({ ...archiveOf("claude:other"), conversation: { ...archiveOf("claude:other").conversation, title: "Autre" }, folderId: "ailleurs",
    brins: [brin("b3", "a1", "1 To par mois", "2026-12-18T13:00:00.000Z", { note: "Pour plus tard" })] });
  let copied = "";
  Object.defineProperty(page.navigator, "clipboard", { value: { writeText: async text => { copied = text; } } });
  page.history.replaceState(null, "", "?view=brins&label=contrainte");
  start();
  const gather = doc.getElementById("gather");
  await until(() => doc.querySelectorAll("#brin-list .brin-row").length === 1 && !gather.hidden, "brins view");
  page.history.pushState(null, "", "?view=brins");
  page.dispatchEvent(new page.PopStateEvent("popstate"));
  await until(() => doc.querySelectorAll("#brin-list .brin-row").length === 3, "all brins");
  // Only those of the first archive: b3 unchecked.
  gather.click();
  const dialog = doc.getElementById("gather-dialog");
  await until(() => dialog.open, "composing");
  dialog.querySelector('.gather-items input[value="b3"]').click();
  const title = dialog.querySelector(".gather-name input");
  title.value = "Hébergement";
  title.dispatchEvent(new page.Event("input"));
  [...dialog.querySelectorAll(".gather-actions button")].find(each => each.textContent === "Garder ce folio").click();
  const view = doc.getElementById("folio-view");
  const items = () => [...view.querySelectorAll(".folio-items > .folio-item")];
  const shape = () => items().map(item => item.classList.contains("folio-text") ? "texte:" + item.querySelector("textarea").value
    : item.classList.contains("folio-missing") ? "disparu" : "brin:" + item.dataset.brin);
  await until(() => !view.hidden && items().length === 4, "on the kept folio's page");
  const params = new URL(page.location.href).searchParams;
  assert.equal(params.get("view"), "folios");
  assert.ok(params.get("folio"));
  assert.equal(view.querySelector(".folio-title").value, "Hébergement");
  assert.deepEqual(shape(), ["texte:## contrainte", "brin:b1", "texte:## Sans étiquette", "brin:b2"], "its sections as text");
  assert.equal(doc.getElementById("view-folios").querySelector(".count").textContent, "1");

  // Order: b2 up twice, a section heading out.
  const control = (index, label) => [...items()[index].querySelectorAll(".folio-item-controls button")].find(each => each.textContent === label || each.getAttribute("aria-label") === label);
  control(3, "Monter").click();
  await until(() => shape()[2] === "brin:b2", "moved up");
  control(0, "Retirer").click();
  await until(() => items().length === 3, "removed");
  assert.deepEqual(shape(), ["brin:b1", "brin:b2", "texte:## Sans étiquette"]);
  assert.equal(control(0, "Monter").disabled, true);

  // The user's text, saved as typed.
  const field = items()[2].querySelector("textarea");
  field.value = "Lequel choisir pour un site de 5 Go ?";
  field.dispatchEvent(new page.Event("input"));
  field.dispatchEvent(new page.Event("blur"));
  // Brins from another folder, found by a search.
  const adds = [...view.querySelectorAll(".folio-add button")];
  adds.find(each => each.textContent === "+ Brins").click();
  const picker = view.querySelector(".folio-picker");
  assert.equal(picker.hidden, false);
  assert.deepEqual([...picker.querySelectorAll(".folio-choice")].map(each => each.dataset.brin), ["b3"], "those not in it yet");
  const find = picker.querySelector("input");
  find.value = "rien de tel";
  find.dispatchEvent(new page.Event("input"));
  assert.equal(picker.querySelectorAll(".folio-choice").length, 0);
  find.value = "plus tard";
  find.dispatchEvent(new page.Event("input"));
  picker.querySelector(".folio-choice button").click();
  await until(() => items().length === 4, "added");
  assert.deepEqual(shape(), ["brin:b1", "brin:b2", "texte:Lequel choisir pour un site de 5 Go ?", "brin:b3"]);

  // Its text, as now.
  [...view.querySelectorAll(".folio-tools button")].find(each => each.textContent === "Copier").click();
  await until(() => copied, "copied");
  assert.match(copied, /^---\nfolio: "Hébergement"\nbrins: 3\nconversations: 2\n/);
  assert.ok(copied.indexOf("Quelle offre") < copied.indexOf("<texte>\nLequel choisir") && copied.indexOf("<texte>") < copied.indexOf("1 To par mois"));

  // A brin deleted in its conversation: the folio says so and leaves it out.
  await save(archiveOf("claude:host", { brins: [
    brin("b1", "a1", "100 Go par mois", "2026-12-18T11:00:00.000Z", { labels: ["contrainte"] }),
    { ...brin("b2", "u1", "Quelle offre", "2026-12-18T12:00:00.000Z"), updatedAt: "2026-12-19T12:00:00.000Z", deleted: true }
  ] }));
  page.dispatchEvent(new page.PopStateEvent("popstate"));
  await until(() => shape()[1] === "disparu", "gone");
  assert.match(view.querySelector(".folio-page .folio-figures").textContent, /3 brins \(dont 1 disparu, laissé de côté\)/);

  // Back to the list, then deleted (after asking).
  view.querySelector(".folio-back").click();
  await until(() => view.querySelectorAll(".folio-row").length === 1, "the list");
  assert.match(view.querySelector(".folio-row .folio-figures").textContent, /^3 brins dont 1 disparu · modifié/);
  view.querySelector(".folio-open").click();
  await until(() => view.querySelector(".folio-delete"), "its page");
  view.querySelector(".folio-delete").click();
  await until(() => view.querySelector(".folios-empty"), "deleted");
  assert.equal(new URL(page.location.href).searchParams.get("folio"), null);
});

test("« + Nouveau folio » starts an empty one", async t => {
  const { page, doc, start } = library(t);
  page.history.replaceState(null, "", "?view=folios");
  start();
  const view = doc.getElementById("folio-view");
  await until(() => view.querySelector(".folios-empty"), "empty list says what folios are");
  view.querySelector(".folio-new").click();
  await until(() => view.querySelector(".folio-page"), "its page");
  assert.equal(view.querySelector(".folio-title").value, "Nouveau folio");
  assert.equal([...view.querySelectorAll(".folio-tools button")].find(each => each.textContent === "Copier").disabled, true);
  [...view.querySelectorAll(".folio-add button")].find(each => each.textContent === "+ Texte").click();
  await until(() => view.querySelector(".folio-text textarea"), "a text");
  assert.equal(view.querySelector(".folio-text textarea"), doc.activeElement, "ready to type");
});
