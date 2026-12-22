import { answerQuestions } from "./dialogs.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { JSDOM } from "jsdom";
import { build } from "vite";

const bundles = {};
before(async () => {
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

test("the « Brins » view lists the brins shown, by label and search, and opens their passage", async t => {
  const { page, doc, toWorker, start } = library(t);
  const save = async archive => assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);
  await save(archiveOf("claude:host", { brins: [
    brin("b1", "a1", "100 Go par mois", "2026-12-18T11:00:00.000Z", { labels: ["contrainte"], note: "Assez pour nous" }),
    brin("b2", "a1", "1 To par mois", "2026-12-18T12:00:00.000Z", { labels: ["Contrainte", "idée"] }),
    brin("b3", "a1", "1 Po par jour", "2026-12-18T13:00:00.000Z")
  ] }));
  await save({ ...archiveOf("claude:other"), conversation: { ...archiveOf("claude:other").conversation, title: "Autre" }, tags: ["perso"],
    brins: [brin("b4", "u1", "Quelle offre", "2026-12-18T14:00:00.000Z", { labels: ["question"] })] });
  start();
  const tabs = doc.getElementById("view-tabs");
  await until(() => !tabs.hidden && doc.querySelectorAll(".archive").length === 2, "tabs shown once brins exist");
  assert.deepEqual([...tabs.querySelectorAll("button")].map(tab => [tab.textContent.trim().replace(/\s+/g, " "), tab.getAttribute("aria-selected")]),
    [["Conversations 2", "true"], ["Aperçu", "false"], ["Brins 4", "false"], ["Fils 0", "false"], ["Folios 0", "false"], ["Carte", "false"]]);

  doc.getElementById("view-brins").click();
  const rows = () => [...doc.querySelectorAll("#brin-list .brin-row")];
  await until(() => rows().length === 4, "four brins listed");
  assert.equal(new URL(page.location.href).searchParams.get("view"), "brins");
  assert.equal(doc.getElementById("archives").hidden, true);
  assert.deepEqual(rows().map(row => row.dataset.brin), ["b4", "b3", "b2", "b1"], "newest first");
  assert.match(rows()[1].querySelector(".brin-source").textContent, /Le passage a changé depuis/);
  assert.equal(rows()[3].querySelector(".brin-note").textContent, "Assez pour nous");
  const chips = () => [...doc.querySelectorAll("#label-filter .label-chip")].map(chip => [chip.textContent, chip.getAttribute("aria-pressed")]);
  assert.deepEqual(chips(), [["Toutes4", "true"], ["contrainte2", "false"], ["idée1", "false"], ["question1", "false"]]);

  // A label, from the bar or from a brin.
  doc.querySelectorAll("#label-filter .label-chip")[1].click();
  await until(() => rows().length === 2, "filtered by label");
  assert.equal(new URL(page.location.href).searchParams.get("label"), "contrainte");
  assert.equal(chips()[1][1], "true");
  doc.querySelectorAll("#label-filter .label-chip")[1].click();
  await until(() => rows().length === 4, "pressed again, the filter goes");
  [...rows()[2].querySelectorAll(".brin-labels button")].find(button => button.textContent === "idée").click();
  await until(() => rows().length === 1, "label from a brin");

  // The search looks in copies, notes, labels and titles, accents aside.
  doc.querySelectorAll("#label-filter .label-chip")[0].click();
  await until(() => rows().length === 4, "all again");
  const search = doc.getElementById("search");
  search.value = "ASSEZ";
  search.dispatchEvent(new page.Event("input"));
  await until(() => rows().length === 1, "found by its note");
  assert.equal(doc.getElementById("search-count").textContent, "1 brin");
  search.value = "#idee";
  search.dispatchEvent(new page.Event("input"));
  await until(() => rows().length === 1 && rows()[0].dataset.brin === "b2", "found by its label");
  search.value = "rien de tel";
  search.dispatchEvent(new page.Event("input"));
  await until(() => rows().length === 0, "nothing found");
  assert.match(doc.getElementById("search-count").textContent, /Aucun brin ne contient/);
  search.value = "";
  search.dispatchEvent(new page.Event("input"));
  await until(() => rows().length === 4, "search cleared");

  // An archive tag narrows the view too, and the view stays when the tag changes.
  page.history.pushState(null, "", "?tag=perso&view=brins");
  page.dispatchEvent(new page.PopStateEvent("popstate"));
  await until(() => rows().length === 1 && rows()[0].dataset.brin === "b4", "the tagged archive's brins");
  assert.equal(doc.getElementById("view-brins").querySelector(".count").textContent, "1");
  doc.getElementById("tag-clear").click();
  await until(() => rows().length === 4, "tag removed, still brins");
  assert.equal(new URL(page.location.href).searchParams.get("view"), "brins");

  // A brin opens the reader on its passage.
  const go = rows().find(row => row.dataset.brin === "b1").querySelector(".brin-go");
  assert.equal(go.getAttribute("aria-label"), "Voir ce passage dans « Hébergement »");
  go.click();
  const host = doc.getElementById("reader-content");
  await until(() => host.shadowRoot?.querySelector('mark.brin[data-brin="b1"].flash'), "passage shown");
  assert.equal(new URL(page.location.href).searchParams.get("brin"), "b1");
  assert.equal(host.shadowRoot.querySelector(".brins-export"), null, "the export's list of brins is not in the reader");
  assert.equal(host.shadowRoot.querySelector(".brin-arrival").textContent, "Votre brin · Assez pour nous", "a label says which passage");

  // A brin whose passage changed opens its message's list, with its copy.
  page.history.pushState(null, "", "?view=brins");
  page.dispatchEvent(new page.PopStateEvent("popstate"));
  await until(() => rows().length === 4, "back to the brins");
  rows().find(row => row.dataset.brin === "b3").querySelector(".brin-go").click();
  await until(() => host.shadowRoot?.querySelector("#a1 .brin-panel"), "its list opened");
  assert.match(host.shadowRoot.querySelector("#a1 .brin-panel").textContent, /Le passage a changé depuis.*1 Po par jour/s);

  // Back to the conversations.
  page.history.pushState(null, "", "?");
  page.dispatchEvent(new page.PopStateEvent("popstate"));
  await until(() => !doc.getElementById("archives").hidden && doc.getElementById("brin-list").hidden, "conversations again");
});

test("without any brin yet, the « Brins » tab is there and says how to keep one", async t => {
  const { doc, toWorker, start } = library(t);
  assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive: archiveOf("claude:plain"), dropped: [] })).error, undefined);
  start();
  await until(() => doc.querySelectorAll(".archive").length === 1, "listed");
  assert.equal(doc.getElementById("view-tabs").hidden, false);
  assert.equal(doc.getElementById("view-brins").querySelector(".count").textContent, "0");
  doc.getElementById("view-brins").click();
  await until(() => !doc.getElementById("brins-empty").hidden, "empty view");
  assert.match(doc.getElementById("brins-empty").textContent, /sélectionnez un passage et choisissez « Retenir »/);
});

test("the bar at the left goes from the conversations to « Connaissances », and back to the view last shown there", async t => {
  const { page, doc, toWorker, start } = library(t);
  assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive: archiveOf("claude:space"), dropped: [] })).error, undefined);
  start();
  await until(() => doc.querySelectorAll(".archive").length === 1, "listed");
  const space = () => doc.body.dataset.space;
  assert.equal(space(), "conversations");
  assert.equal(doc.getElementById("space-conversations").getAttribute("aria-current"), "page");
  assert.equal(doc.getElementById("space-title").textContent, "Mes archives");

  doc.getElementById("space-knowledge").click();
  await until(() => space() === "connaissances" && doc.querySelector("#knowledge-home .home-figures"), "in « Connaissances », on its overview");
  assert.equal(new URL(page.location.href).searchParams.get("view"), "apercu");
  assert.equal(doc.getElementById("space-title").textContent, "Mes connaissances");
  assert.equal(doc.getElementById("space-knowledge").getAttribute("aria-current"), "page");

  doc.getElementById("view-fils").click();
  await until(() => !doc.getElementById("fil-view").hidden, "the fils");
  doc.getElementById("space-conversations").click();
  await until(() => space() === "conversations" && !doc.getElementById("archives").hidden, "the conversations again");
  assert.equal(new URL(page.location.href).searchParams.get("view"), null);
  doc.getElementById("space-knowledge").click();
  await until(() => new URL(page.location.href).searchParams.get("view") === "fils", "back on the fils, where it was left");
});

test("« Aperçu » shows the figures, the latest brins and the labels, each opening where it is worked on", async t => {
  const { page, doc, toWorker, start } = library(t);
  const save = async archive => assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);
  await save(archiveOf("claude:home", { brins: [
    brin("h1", "a1", "100 Go par mois", "2026-12-18T11:00:00.000Z", { labels: ["contrainte"], note: "Assez pour nous" }),
    brin("h2", "a1", "1 To par mois", "2026-12-18T12:00:00.000Z", { labels: ["Contrainte", "idée"] })
  ] }));
  start();
  await until(() => doc.querySelectorAll(".archive").length === 1, "listed");
  doc.getElementById("space-knowledge").click();
  const home = doc.getElementById("knowledge-home");
  await until(() => home.querySelectorAll(".home-brin").length === 2, "the latest brins");
  assert.deepEqual([...home.querySelectorAll(".home-figure")].map(tile => tile.dataset.view + " " + tile.querySelector("strong").textContent), ["fils 0", "brins 2", "folios 0"]);
  assert.deepEqual([...home.querySelectorAll(".home-brin")].map(card => card.dataset.brin), ["h2", "h1"], "newest first");
  assert.match(home.querySelector(".home-fils .home-empty").textContent, /En faire un fil/);
  assert.deepEqual([...home.querySelectorAll(".home-labels-cloud .label-chip")].map(chip => chip.textContent), ["contrainte2", "idée1"], "the most used first");

  home.querySelector(".home-labels-cloud .label-chip").click();
  await until(() => new URL(page.location.href).searchParams.get("view") === "brins" && doc.querySelectorAll("#brin-list .brin-row").length === 2, "the brins with that label");
  assert.equal(new URL(page.location.href).searchParams.get("label"), "contrainte");
  doc.getElementById("view-overview").click();
  await until(() => home.querySelectorAll(".home-brin").length === 2 && !home.hidden, "the overview again");
  home.querySelector(".home-brin").click();
  await until(() => !doc.getElementById("reader").hidden, "the brin opened in its conversation");
  assert.equal(new URL(page.location.href).searchParams.get("brin"), "h2");
});
