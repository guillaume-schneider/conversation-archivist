import { answerQuestions } from "./dialogs.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { JSDOM } from "jsdom";
import { build } from "vite";

const bundles = {};
let folios;
let ai;
before(async () => {
  for (const [name, set] of [["views/export/folio-exporter", m => { folios = m; }], ["views/export/ai-exporter", m => { ai = m; }]]) {
    const result = await build({
      configFile: false, logLevel: "silent",
      build: { write: false, minify: false, rollupOptions: { input: "src/" + name + ".ts", preserveEntrySignatures: "strict", output: { format: "es", inlineDynamicImports: true } } }
    });
    set(await import("data:text/javascript;base64," + Buffer.from(result.output.find(entry => entry.type === "chunk").code).toString("base64")));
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

test("a folio groups its brins by first label, unlabelled last, for an AI or to read", () => {
  const entries = [
    { brin: brin("b1", "a1", "100 Go par mois", "2026-12-18T11:00:00.000Z", { labels: ["contrainte"], note: "Assez pour nous" }), title: "Hébergement", provider: "claude", messageNumber: 2 },
    { brin: brin("b2", "a1", "Plutôt <b>Pro</b>", "2026-12-18T12:00:00.000Z"), title: "Offres \"2027\"", provider: "chatgpt" },
    { brin: brin("b3", "a1", "1 To par mois\nau plus", "2026-12-18T13:00:00.000Z", { labels: ["Contrainte", "idée"] }), title: "Hébergement", provider: "claude", messageNumber: 4 }
  ];
  assert.deepEqual(folios.folioSections(entries).map(section => [section.label, section.entries.map(entry => entry.brin.id)]),
    [["contrainte", ["b1", "b3"]], ["Sans étiquette", ["b2"]]]);
  const folio = { title: "Choix d'hébergement", entries, date: "2026-12-18T15:00:00.000Z" };
  const forAi = folios.folioForAi(folio);
  assert.match(forAi, /^---\nfolio: "Choix d'hébergement"\nbrins: 3\nconversations: 2\ncomposé: 2026-12-18\n---\n/);
  assert.match(forAi, /<section étiquette="contrainte">\n<brin source="Claude · Hébergement · message 2" date="2026-12-18" étiquettes="contrainte">\n<citation>\n100 Go par mois\n<\/citation>\n<note>\nAssez pour nous\n<\/note>\n<\/brin>/);
  assert.match(forAi, /<brin source="ChatGPT · Offres &quot;2027&quot;" date="2026-12-18">/, "attributes escaped, no message number when unknown");
  assert.ok(forAi.indexOf('étiquette="contrainte"') < forAi.indexOf('étiquette="Sans étiquette"'));
  assert.match(forAi, /<\/folio>\n$/);
  const readable = folios.folioMarkdown(folio);
  assert.match(readable, /^# Choix d'hébergement\n\n18 décembre 2026 · 3 brins\n\n## contrainte\n\n> 100 Go par mois\n\n\*\*Note :\*\* Assez pour nous\n\n— Claude · Hébergement · message 2, 18 décembre 2026\n/);
  assert.match(readable, /> 1 To par mois\n> au plus\n\n— Claude · Hébergement · message 4, 18 décembre 2026 · #idée\n/);
  assert.match(readable, /## Sans étiquette\n\n> Plutôt <b>Pro<\/b>/);
});

test("several conversations in one text for an AI, each between its own tags", () => {
  const one = { ...archiveOf("claude:one"), tags: ["prod"] };
  const two = { ...archiveOf("claude:two"), conversation: { ...archiveOf("claude:two").conversation, title: "Coûts & \"marges\"" } };
  const text = ai.exportManyForAi({ kind: "dossier", name: "Projet" }, [one, two], "2026-12-18T15:00:00.000Z");
  assert.match(text, /^---\ndossier: "Projet"\nconversations: 2\nexporté: 2026-12-18\n---\n\n<conversation titre="Hébergement" plateforme="Claude" url="https:\/\/claude.ai\/chat\/one" mise_à_jour="2026-12-18" tags="prod">\n<message n="1" role="utilisateur">\nQuelle offre \?\n<\/message>/);
  assert.match(text, /<conversation titre="Coûts &amp; &quot;marges&quot;"/);
  assert.equal(text.match(/<\/conversation>/g).length, 2);
  assert.equal(ai.exportForAi(one).startsWith("---\ntitre: "), true, "one conversation's format unchanged");
});

test("« Format IA », with the folder's exports, gathers its conversations; « Composer un folio » the brins shown", async t => {
  const { page, doc, toWorker, start } = library(t);
  const save = async archive => assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);
  await save(archiveOf("claude:host", { brins: [
    brin("b1", "a1", "100 Go par mois", "2026-12-18T11:00:00.000Z", { labels: ["contrainte"], note: "Assez pour nous" }),
    brin("b2", "u1", "Quelle offre", "2026-12-18T12:00:00.000Z")
  ] }));
  await save({ ...archiveOf("claude:other"), conversation: { ...archiveOf("claude:other").conversation, title: "Autre" } });
  let copied = "";
  Object.defineProperty(page.navigator, "clipboard", { value: { writeText: async text => { copied = text; } } });
  page.history.replaceState(null, "", "?folder=none");
  start();
  const gather = doc.getElementById("gather");
  const formatAi = doc.getElementById("folder-ai");
  await until(() => doc.querySelectorAll(".archive").length === 2 && !formatAi.hidden, "in the folder's heading");
  assert.equal(formatAi.textContent, "Format IA");
  assert.equal(doc.getElementById("tag-ai").hidden, true, "once only");
  assert.equal(doc.getElementById("all-ai").hidden, true);
  assert.equal(gather.hidden, true, "no folio of conversations");

  // The conversations shown: both, then only what the search finds.
  const dialog = doc.getElementById("gather-dialog");
  const items = () => [...dialog.querySelectorAll(".gather-items input")];
  const preview = () => dialog.querySelector(".gather-preview").textContent;
  formatAi.click();
  await until(() => dialog.open && items().length === 2, "dialog with both conversations");
  assert.equal(dialog.querySelector("h2").textContent, "Format IA · Archives sans dossier");
  assert.equal(preview().match(/<conversation /g).length, 2);
  assert.match(dialog.querySelector(".gather-preview-head").textContent, /^2 sur 2 · ≈ \d+ tokens$/);
  items()[1].click();
  assert.equal(preview().match(/<conversation /g).length, 1, "unchecked, left out");
  const button = label => [...dialog.querySelectorAll(".gather-actions button")].find(each => each.textContent === label);
  button("Copier").click();
  await until(() => copied, "copied");
  assert.equal(copied, preview());
  dialog.querySelector(".gather-all").click();
  assert.equal(items().every(box => !box.checked), true);
  assert.equal(button("Copier").disabled, true, "nothing to copy");
  button("Fermer").click();
  assert.equal(dialog.open, false);

  // The brins shown, as a folio, grouped by label; then a new conversation with it.
  doc.getElementById("view-brins").click();
  await until(() => doc.querySelectorAll("#brin-list .brin-row").length === 2 && gather.textContent === "Composer un folio", "brins view");
  gather.click();
  await until(() => dialog.open && items().length === 2, "folio dialog");
  assert.equal(dialog.querySelector(".gather-name input").value, "Archives sans dossier");
  assert.match(preview(), /^---\nfolio: "Archives sans dossier"\nbrins: 2\n/);
  assert.match(preview(), /<brin source="Claude · Hébergement · message 2"/, "its message number");
  assert.ok(preview().indexOf("contrainte") < preview().indexOf("Sans étiquette"));
  const title = dialog.querySelector(".gather-name input");
  title.value = "Hébergement retenu";
  title.dispatchEvent(new page.Event("input"));
  dialog.querySelector('input[value="markdown"]').click();
  assert.match(preview(), /^# Hébergement retenu\n/);
  dialog.querySelector('input[value="ai"]').click();
  const folio = preview();
  button("Nouvelle conversation").click();
  assert.equal(dialog.open, false);
  const host = doc.getElementById("reader-content");
  await until(() => host.shadowRoot?.getElementById("relay-text")?.value, "composer with the folio");
  const field = host.shadowRoot.getElementById("relay-text");
  assert.equal(field.value, "\n\n" + folio, "under an empty line for the question");
  assert.equal(field.selectionStart, 0);
  assert.ok(new URL(page.location.href).searchParams.get("new"));
});

test("a folio of one label is named after it", async t => {
  const { page, doc, toWorker, start } = library(t);
  assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive: archiveOf("claude:host", { brins: [
    brin("b1", "a1", "100 Go par mois", "2026-12-18T11:00:00.000Z", { labels: ["contrainte"] }),
    brin("b2", "u1", "Quelle offre", "2026-12-18T12:00:00.000Z")
  ] }), dropped: [] })).error, undefined);
  page.history.replaceState(null, "", "?view=brins&label=contrainte");
  start();
  const gather = doc.getElementById("gather");
  await until(() => doc.querySelectorAll("#brin-list .brin-row").length === 1 && !gather.hidden, "one brin shown");
  gather.click();
  const dialog = doc.getElementById("gather-dialog");
  await until(() => dialog.open, "dialog");
  assert.equal(dialog.querySelector(".gather-name input").value, "Contrainte");
  assert.equal(dialog.querySelectorAll(".gather-items input").length, 1);
  assert.equal(doc.getElementById("folder-head").hidden, true);
  assert.equal(doc.getElementById("tag-ai").hidden, true);
  assert.equal(doc.getElementById("all-ai").hidden, false, "all archives: over the list");
  doc.getElementById("gather-dialog").querySelector(".gather-actions button").click();
  doc.getElementById("all-ai").click();
  await until(() => dialog.open && dialog.querySelector("h2").textContent === "Format IA · Toutes les archives", "all the conversations");
  assert.match(dialog.querySelector(".gather-preview").textContent, /^---\narchives: "Toutes les archives"\nconversations: 1\n/);
});

test("on a tag's line, « Format IA » gathers the tagged conversations", async t => {
  const { page, doc, toWorker, start } = library(t);
  const save = async archive => assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);
  await save({ ...archiveOf("claude:host"), tags: ["prod"] });
  await save({ ...archiveOf("claude:other"), conversation: { ...archiveOf("claude:other").conversation, title: "Autre" } });
  page.history.replaceState(null, "", "?tag=prod");
  start();
  const formatAi = doc.getElementById("tag-ai");
  await until(() => doc.querySelectorAll(".archive").length === 1 && !formatAi.hidden, "on the tag's line");
  formatAi.click();
  const dialog = doc.getElementById("gather-dialog");
  await until(() => dialog.open, "dialog");
  assert.equal(dialog.querySelector("h2").textContent, "Format IA · #prod");
  assert.match(dialog.querySelector(".gather-preview").textContent, /^---\ntag: "#prod"\nconversations: 1\n/);
});

test("« Reprendre ailleurs » opens a new conversation on another site with this one in « Format IA »", async t => {
  const { page, doc, toWorker, start } = library(t);
  assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive: { ...archiveOf("claude:host"), folderId: "f9" }, dropped: [] })).error, undefined);
  page.localStorage.setItem("archivist.relay.site", "claude");
  page.history.replaceState(null, "", "?key=claude%3Ahost");
  start();
  const resume = () => doc.querySelector("#reader .reader-actions .resume");
  await until(() => resume(), "in the reader's actions");
  assert.equal(resume().textContent, "Reprendre ailleurs");
  resume().click();
  const host = doc.getElementById("reader-content");
  await until(() => host.shadowRoot?.getElementById("relay-text")?.value, "composer with the conversation");
  const params = new URL(page.location.href).searchParams;
  assert.equal(params.get("new"), "chatgpt", "not on its own site, though used last");
  assert.equal(params.get("folder"), "f9", "in its folder");
  const field = host.shadowRoot.getElementById("relay-text");
  const lead = "Voici une conversation que j’ai eue avec Claude. Reprenons-la là où elle s’est arrêtée.";
  assert.ok(field.value.startsWith(lead + "\n\n---\ntitre: \"Hébergement\"\n"));
  assert.match(field.value, /<message n="2" role="assistant">/);
  assert.equal(field.selectionStart, lead.length, "the caret after the first line, to change it");
});

