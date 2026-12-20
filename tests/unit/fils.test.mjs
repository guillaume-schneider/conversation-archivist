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
  for (const name of ["data/fils", "sync/memory-folder", "views/export/fil-exporter"]) {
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

test("fils: written, sourced, given a status, merged, read back from a file, shared by fils.json", async () => {
  const { createFil, editFil, attachSource, detachSource, deleteFil, listFils, filRecords, filsOf, mergeFils, parseFils, serializeFils, syncFilList } = modules["data/fils"];
  await assert.rejects(createFil({ statement: "   " }), /Écrivez l’énoncé/);
  const fil = await createFil({ statement: "  On héberge   sur A.\n\n\n\nCent Go suffisent. ", labels: ["décision", "Décision"], folderId: "f1",
    sources: [{ archiveKey: "claude:host", brinId: "b1" }, { archiveKey: "claude:host", brinId: "b1" }] });
  assert.equal(fil.statement, "On héberge sur A.\n\nCent Go suffisent.");
  assert.equal(fil.status, "validated");
  assert.deepEqual(fil.labels, ["décision"]);
  assert.equal(fil.sources.length, 1, "a brin supports it once");
  const attached = await attachSource(fil.id, { archiveKey: "claude:other", brinId: "b3" });
  assert.equal(attached.sources.length, 2);
  assert.equal((await attachSource(fil.id, { archiveKey: "claude:other", brinId: "b3" })).sources.length, 2);
  assert.deepEqual(filsOf(await listFils(), { archiveKey: "claude:other", brinId: "b3" }).map(each => each.id), [fil.id]);
  const checked = await editFil(fil.id, draft => ({ ...draft, status: "to-check", status2: 1 }));
  assert.equal(checked.status, "to-check");
  assert.equal((await editFil(fil.id, draft => ({ ...draft, status: "n’importe" }))).status, "to-check", "an unknown status is refused");
  assert.equal((await detachSource(fil.id, { archiveKey: "claude:host", brinId: "b1" })).sources.length, 1);
  await assert.rejects(editFil("nope", draft => draft), /n’existe plus/);

  const theirs = { ...checked, statement: "Leur énoncé", updatedAt: new Date(Date.parse(checked.updatedAt) + 60000).toISOString() };
  assert.deepEqual(mergeFils([checked], [theirs]), [theirs], "the later fil wins whole");
  assert.deepEqual(parseFils(JSON.stringify({ fils: [
    { id: "x y", statement: "Mauvais id", updatedAt: "2026-12-19T10:00:00.000Z" },
    { id: "vide", statement: " ", updatedAt: "2026-12-19T10:00:00.000Z" },
    { id: "f", statement: " Bon ", status: "inconnu", labels: ["a", 3], folderId: "../x", updatedAt: "2026-12-19T10:00:00.000Z",
      sources: [{ archiveKey: "claude:host", brinId: "b1" }, { archiveKey: "claude:host" }, "rien"] }
  ] })), [{ id: "f", statement: "Bon", status: "validated", labels: ["a"], sources: [{ archiveKey: "claude:host", brinId: "b1" }], createdAt: "2026-12-19T10:00:00.000Z", updatedAt: "2026-12-19T10:00:00.000Z" }]);

  const { MemoryFolder } = modules["sync/memory-folder"];
  const root = new MemoryFolder("base");
  await syncFilList(root, "central:base");
  const written = () => root.getFileHandle("fils.json").then(handle => handle.getFile()).then(file => file.text()).then(parseFils);
  assert.deepEqual((await written()).map(each => each.statement), ["On héberge sur A.\n\nCent Go suffisent."]);
  const other = { id: "other", statement: "Autre navigateur", status: "proposed", sources: [], createdAt: theirs.createdAt, updatedAt: theirs.updatedAt };
  const writable = await (await root.getFileHandle("fils.json", { create: true })).createWritable();
  await writable.write(serializeFils([theirs, other]));
  await writable.close();
  await syncFilList(root, "central:base");
  assert.deepEqual((await listFils()).map(each => each.statement).sort(), ["Autre navigateur", "Leur énoncé"]);
  await deleteFil("other");
  await syncFilList(root, "central:base");
  assert.equal((await written()).find(each => each.id === "other").deleted, true);
  assert.equal((await filRecords()).length, 2);
});

test("a folder's context: the established first, then what is to check, each with its passages", () => {
  const { contextForAi, contextMarkdown } = modules["views/export/fil-exporter"];
  const context = { title: "Contexte · Site", date: "2026-12-19T10:00:00.000Z", fils: [
    { statement: "Vérifier la limite de 100 Go", status: "to-check", sources: [] },
    { statement: "On héberge sur A", status: "validated", labels: ["décision"], sources: [{ quote: "L’offre gratuite limite à 100 Go par mois.", title: "Hébergement", provider: "claude", messageNumber: 2 }] }
  ] };
  assert.equal(contextForAi(context), [
    "---", 'contexte: "Contexte · Site"', "fils: 2", "composé: 2026-12-19", "---", "",
    "Ce que l'utilisateur tient pour établi dans ce projet, avec les passages qui l'appuient. Les fils « à vérifier » restent à confirmer.", "",
    "<contexte>",
    '<fil statut="validé" étiquettes="décision">\nOn héberge sur A\n<sources>\n- Claude · Hébergement · message 2 : « L’offre gratuite limite à 100 Go par mois. »\n</sources>\n</fil>\n\n' +
    '<fil statut="à vérifier">\nVérifier la limite de 100 Go\n</fil>',
    "</contexte>", ""
  ].join("\n"));
  assert.equal(contextMarkdown(context),
    "# Contexte · Site\n\n19 décembre 2026 · 2 fils\n\n## Établi\n\n- On héberge sur A #décision\n  - Claude · Hébergement · message 2 : « L’offre gratuite limite à 100 Go par mois. »\n\n## À vérifier\n\n- Vérifier la limite de 100 Go\n");
});

test("a brin becomes a fil in the reader, another is attached; the « Fils » tab changes them and gives the context", async t => {
  const { page, doc, toWorker, start } = library(t);
  const save = async archive => assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);
  await save(archiveOf("claude:host", { brins: [
    brin("b1", "a1", "100 Go par mois", "2026-12-18T11:00:00.000Z", { note: "Assez pour nous", labels: ["contrainte"] }),
    brin("b2", "a1", "1 To par mois", "2026-12-18T12:00:00.000Z")
  ] }));
  await save({ ...archiveOf("claude:other"), conversation: { ...archiveOf("claude:other").conversation, title: "Autre" },
    brins: [brin("b3", "u1", "Quelle offre", "2026-12-18T13:00:00.000Z")] });
  let copied = "";
  Object.defineProperty(page.navigator, "clipboard", { value: { writeText: async text => { copied = text; } } });
  page.history.replaceState(null, "", "?key=claude%3Ahost");
  start();
  const host = doc.getElementById("reader-content");
  await until(() => host.shadowRoot?.querySelector('mark.brin[data-brin="b1"]'), "reader with brins");
  const root = host.shadowRoot;
  const panel = () => root.querySelector(".brin-panel");
  const click = (scope, label) => [...scope.querySelectorAll("button")].find(each => each.textContent === label).click();

  // « En faire un fil »: the note offered as its statement, to put in one's words.
  root.querySelector('mark.brin[data-brin="b1"]').click();
  const box = () => panel().querySelector(".brin-fils-box");
  await until(() => box(), "the brin's fils");
  click(box(), "En faire un fil");
  const statement = box().querySelector(".brin-fil-form textarea");
  assert.equal(statement.value, "Assez pour nous");
  statement.value = "On garde l’offre gratuite : 100 Go suffisent.";
  click(box(), "Créer le fil");
  await until(() => box().querySelectorAll(".brin-fil-list li").length === 1, "the fil it supports");
  assert.equal(box().querySelector(".brin-fil-open").textContent, "On garde l’offre gratuite : 100 Go suffisent.");
  assert.equal(box().querySelector(".brin-fil-status").textContent, "Validé");
  panel().dispatchEvent(new page.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

  // Another brin of the folder joins it.
  root.querySelector('mark.brin[data-brin="b2"]').click();
  await until(() => box() && !box().querySelector(".brin-fil-attach").hidden, "a fil to attach to");
  const choose = box().querySelector(".brin-fil-attach select");
  choose.value = choose.options[1].value;
  click(box(), "Rattacher");
  await until(() => box().querySelectorAll(".brin-fil-list li").length === 1, "attached");

  // Its link opens the « Fils » tab on it.
  box().querySelector(".brin-fil-open").click();
  const view = doc.getElementById("fil-view");
  const cards = () => [...view.querySelectorAll(".fil-card")];
  await until(() => !view.hidden && cards().length === 1, "the « Fils » tab");
  assert.equal(new URL(page.location.href).searchParams.get("view"), "fils");
  const card = () => cards()[0];
  assert.ok(card().classList.contains("flash"), "brought into view");
  assert.deepEqual([...card().querySelectorAll(".fil-source")].map(each => each.dataset.brin), ["b1", "b2"]);
  assert.match(card().querySelector(".fil-source-origin").textContent, /Hébergement · message 2/);
  assert.deepEqual(card().querySelector(".fil-labels").value, "contrainte", "the brin's labels");
  assert.equal(doc.getElementById("view-fils").querySelector(".count").textContent, "1");

  // Changed in place: labels, then status (it leaves the « Validé » filter, back under « En cours »).
  const labels = card().querySelector(".fil-labels");
  labels.value = "contrainte, décision";
  labels.dispatchEvent(new page.Event("change"));
  const status = card().querySelector(".fil-status");
  status.value = "to-check";
  status.dispatchEvent(new page.Event("change"));
  await until(() => cards().length === 0, "out of the « Validé » filter");
  [...view.querySelectorAll(".fil-status-filter .label-chip")].find(each => each.textContent.startsWith("En cours")).click();
  await until(() => cards().length === 1 && card().dataset.status === "to-check", "under way");
  assert.equal(card().querySelector(".fil-labels").value, "contrainte, décision");

  // A brin from another conversation, then one detached.
  click(card(), "+ Brin");
  await until(() => card().querySelectorAll(".fil-choice").length === 1, "the brins not in it");
  click(card().querySelector(".fil-choice"), "Rattacher");
  await until(() => card()?.querySelectorAll(".fil-source").length === 3, "three sources");
  click(card().querySelectorAll(".fil-source")[1], "Détacher");
  await until(() => card()?.querySelectorAll(".fil-source").length === 2, "detached");

  // The page's search looks in statements and in the passages of the sources.
  const search = doc.getElementById("search");
  search.value = "quelle offre";
  search.dispatchEvent(new page.Event("input"));
  await until(() => cards().length === 1 && search.value, "found by a source");
  search.value = "rien de tel";
  search.dispatchEvent(new page.Event("input"));
  await until(() => cards().length === 0 && view.querySelector(".fils-empty:not([hidden])"), "nothing found");
  search.value = "";
  search.dispatchEvent(new page.Event("input"));
  await until(() => cards().length === 1, "all again");

  // A new fil, without a source: it says so.
  click(view.querySelector(".fil-head"), "+ Nouveau fil");
  view.querySelector(".fil-form textarea").value = "Le site doit être en ligne avant mars.";
  click(view.querySelector(".fil-form"), "Créer le fil");
  await until(() => cards().length === 2, "created");
  const unsourced = cards().find(each => each.querySelector(".fil-statement").value.startsWith("Le site"));
  assert.equal(unsourced.querySelector(".fil-unsourced").hidden, false);

  // The folder's context: validated and to check, with their passages.
  click(view.querySelector(".fil-head"), "Contexte du dossier");
  const dialog = doc.getElementById("gather-dialog");
  await until(() => dialog.open, "context window");
  const preview = dialog.querySelector(".gather-preview").textContent;
  assert.match(preview, /^---\ncontexte: "Contexte · Sans dossier"\nfils: 2\n/);
  assert.ok(preview.indexOf("Le site doit être en ligne") < preview.indexOf("On garde l’offre gratuite"), "the validated first");
  assert.match(preview, /<fil statut="à vérifier" étiquettes="contrainte, décision">\nOn garde l’offre gratuite : 100 Go suffisent.\n<sources>\n- Claude · Hébergement · message 2 : « 100 Go par mois »\n- Claude · Autre · message 1 : « Quelle offre »/);
  click(dialog.querySelector(".gather-actions"), "Copier");
  await until(() => copied, "copied");
  click(dialog.querySelector(".gather-actions"), "Fermer");

  // In the « Brins » tab, each brin says which fil it supports, and opens it.
  doc.getElementById("view-brins").click();
  await until(() => doc.querySelector('#brin-list .brin-row[data-brin="b1"] .brin-fils'), "provenance both ways");
  assert.match(doc.querySelector('#brin-list .brin-row[data-brin="b1"] .brin-fils').textContent, /^Appuie le fil « On garde l’offre gratuite/);
  assert.equal(doc.querySelector('#brin-list .brin-row[data-brin="b2"] .brin-fils'), null, "detached");
  doc.querySelector('#brin-list .brin-row[data-brin="b1"] .brin-fil').click();
  await until(() => !view.hidden && view.querySelector(".fil-card.flash"), "opened from the brin");
});

test("relations: kept on the fil they start from, read the other way; « replaces » turns its target « Remplacé »", async () => {
  const { createFil, relate, unrelate, newVersion, listFils, relationsTo, reviewReasons, parseFils, deleteFil } = modules["data/fils"];
  const a = await createFil({ statement: "On héberge sur A", folderId: "rel", sources: [{ archiveKey: "claude:host", brinId: "b1" }] });
  const b = await createFil({ statement: "On héberge sur B", folderId: "rel", status: "to-check" });
  const find = async id => (await listFils()).find(each => each.id === id);
  await assert.rejects(relate(a.id, "refines", a.id), /lui-même/);
  await relate(b.id, "contradicts", a.id);
  await relate(b.id, "contradicts", a.id);
  assert.deepEqual((await find(b.id)).relations, [{ kind: "contradicts", filId: a.id }], "once");
  assert.deepEqual(relationsTo(await listFils(), a.id).map(each => [each.kind, each.fil.id]), [["contradicts", b.id]]);

  // The queue: what contradicts a validated fil, a brin gone or changed, a proposal, an old fil without a source.
  const all = await listFils();
  const found = () => "found";
  assert.deepEqual(reviewReasons(await find(b.id), all, found), ["contradicted"]);
  assert.deepEqual(reviewReasons(await find(a.id), all, found), [], "contradicted by a fil to check only");
  assert.deepEqual(reviewReasons(await find(a.id), all, () => "missing"), ["source-missing"]);
  assert.deepEqual(reviewReasons(await find(a.id), all, () => "changed"), ["source-changed"]);
  const old = { id: "old", statement: "Ancien", status: "validated", sources: [], createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
  assert.deepEqual(reviewReasons(old, [old], found, Date.parse("2026-12-20T00:00:00.000Z")), ["unsourced"]);
  assert.deepEqual(reviewReasons({ ...old, status: "proposed", createdAt: "2026-12-19T00:00:00.000Z" }, [old], found, Date.parse("2026-12-20T00:00:00.000Z")), ["proposed"]);
  assert.deepEqual(reviewReasons({ ...old, status: "dropped" }, [old], () => "missing"), [], "decided");

  // A new version replaces it: same words and sources, the old one « Remplacé », out of the queue.
  const next = await newVersion(a.id);
  assert.equal(next.statement, "On héberge sur A");
  assert.deepEqual(next.sources, a.sources);
  assert.equal((await find(a.id)).status, "replaced");
  assert.deepEqual((await find(next.id)).relations, [{ kind: "replaces", filId: a.id }]);
  await assert.rejects(relate(a.id, "replaces", next.id), /remplace déjà/);
  const third = await createFil({ statement: "Troisième", folderId: "rel" });
  await relate(third.id, "replaces", next.id);
  await assert.rejects(relate(a.id, "replaces", third.id), /remplace déjà/, "even by way of another");

  // Taken away, nothing replaces it any more: back « À vérifier ».
  await unrelate(next.id, "replaces", a.id);
  assert.equal((await find(a.id)).status, "to-check");
  assert.equal((await find(next.id)).relations, undefined);
  await deleteFil(third.id);
  assert.equal((await find(next.id)).status, "replaced", "a deleted fil's replacement stays decided");

  assert.deepEqual(parseFils(JSON.stringify({ fils: [{ id: "r", statement: "R", updatedAt: "2026-12-19T10:00:00.000Z", relations: [
    { kind: "refines", filId: "a" }, { kind: "refines", filId: "a" }, { kind: "aime", filId: "a" }, { kind: "answers", filId: "r" }, { kind: "answers", filId: "../x" }
  ] }] }))[0].relations, [{ kind: "refines", filId: "a" }]);
});

test("a folder's context says how its fils relate", () => {
  const { contextForAi, contextMarkdown } = modules["views/export/fil-exporter"];
  const context = { title: "Site", date: "2026-12-19T10:00:00.000Z", fils: [
    { statement: "On héberge sur A", status: "validated", sources: [] },
    { statement: "Cent Go par mois", status: "validated", sources: [], relations: [{ kind: "refines", statement: "On héberge sur A" }] }
  ] };
  assert.match(contextForAi(context), /<fil statut="validé">\nCent Go par mois\n<relations>\n- précise : « On héberge sur A »\n<\/relations>\n<\/fil>/);
  assert.match(contextMarkdown(context), /- Cent Go par mois\n  - \*précise\* « On héberge sur A »\n/);
});

test("the « Fils » tab relates fils, makes a new version, and gathers what is to review", async t => {
  const { page, doc, toWorker, start } = library(t);
  const save = async archive => assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);
  await save(archiveOf("claude:host", { brins: [
    brin("b1", "a1", "100 Go par mois", "2026-12-18T11:00:00.000Z"),
    brin("gone", "zz", "Un passage qui n’est plus là", "2026-12-18T12:00:00.000Z")
  ] }));
  page.history.replaceState(null, "", "?view=fils&folder=none");
  start();
  const view = doc.getElementById("fil-view");
  const cards = () => [...view.querySelectorAll(".fil-card")];
  const card = text => cards().find(each => each.querySelector(".fil-statement").value.startsWith(text));
  const click = (scope, label) => [...scope.querySelectorAll("button")].find(each => each.textContent === label).click();
  const chip = label => [...view.querySelectorAll(".fil-status-filter .label-chip")].find(each => each.textContent.startsWith(label));
  await until(() => !view.hidden && view.querySelector(".fil-head"), "the « Fils » tab");
  const create = async text => {
    click(view.querySelector(".fil-head"), "+ Nouveau fil");
    view.querySelector(".fil-form textarea").value = text;
    click(view.querySelector(".fil-form"), "Créer le fil");
    await until(() => card(text), "created: " + text);
  };
  await create("On héberge sur A");
  await create("On héberge sur B");
  assert.equal(chip("À revoir"), undefined, "nothing to review yet");

  // « + Relation »: B contradicts A, which is validated: B is to review, and both show the relation.
  click(card("On héberge sur B"), "+ Relation");
  const form = card("On héberge sur B").querySelector(".fil-relation-form");
  assert.equal(form.hidden, false);
  form.querySelector("select").value = "contradicts";
  form.querySelector("select").dispatchEvent(new page.Event("change"));
  assert.deepEqual([...form.querySelectorAll(".fil-choice .fil-source-quote")].map(each => each.textContent), ["On héberge sur A"]);
  click(form.querySelector(".fil-choice"), "Relier");
  await until(() => card("On héberge sur B")?.querySelector(".fil-relation"), "related");
  assert.equal(card("On héberge sur B").querySelector(".fil-relation").textContent.replace(/Retirer$/, ""), "Contredit« On héberge sur A »Validé");
  assert.equal(card("On héberge sur A").querySelector(".fil-relation .fil-relation-kind").textContent, "Contredit par");
  assert.equal(card("On héberge sur A").querySelector(".fil-relation-off"), null, "taken away from where it starts");
  assert.equal(chip("À revoir").querySelector(".count").textContent, "2", "both validated: each contradicts a validated fil");
  assert.match(card("On héberge sur B").querySelector(".fil-review").textContent, /contradiction avec un fil validé/);

  // A new version of A: A is « Remplacé », out of the fils under way; the new one is shown.
  click(card("On héberge sur A"), "Nouvelle version");
  await until(() => new URL(page.location.href).searchParams.get("status") === "validated" && view.querySelector(".fil-card.flash"), "the new version");
  const fresh = view.querySelector(".fil-card.flash");
  assert.equal(fresh.querySelector(".fil-relation .fil-relation-kind").textContent, "Remplace");
  fresh.querySelector(".fil-relation-open").click();
  await until(() => new URL(page.location.href).searchParams.get("status") === "replaced" && view.querySelector(".fil-card.flash"), "the old one, replaced");
  const replaced = view.querySelector(".fil-card.flash");
  assert.equal(replaced.dataset.status, "replaced");
  assert.equal(replaced.querySelector('.fil-relation[data-kind="replaces"] .fil-relation-kind').textContent, "Remplacé par");
  assert.equal(replaced.querySelector(".fil-review").hidden, true, "decided: nothing to review");

  // « À revoir »: B (contradicts A, now replaced, so nothing validated) has left the queue; a fil whose brin's passage is gone joins it.
  chip("En cours").click();
  await until(() => card("On héberge sur B"), "under way");
  assert.equal(card("On héberge sur B").querySelector(".fil-review").hidden, true);
  click(card("On héberge sur B"), "+ Brin");
  await until(() => card("On héberge sur B").querySelector('.fil-choice[data-brin="gone"]'), "a brin to attach");
  click(card("On héberge sur B").querySelector('.fil-choice[data-brin="gone"]'), "Rattacher");
  await until(() => card("On héberge sur B")?.querySelector(".fil-source"), "attached");
  await until(() => chip("À revoir"), "the queue");
  chip("À revoir").click();
  await until(() => new URL(page.location.href).searchParams.get("status") === "review" && cards().length === 1, "the fils to review");
  assert.match(cards()[0].querySelector(".fil-review").textContent, /un brin qui l’appuie a changé/);
  assert.match(cards()[0].querySelector(".fil-source-origin").textContent, /le passage a changé depuis/);
});
