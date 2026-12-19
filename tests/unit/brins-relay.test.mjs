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

function library(t, factory = new IDBFactory()) {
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

/** Writes a setting of the library's database, as another page would. */
function putSetting(factory, name, value) {
  return new Promise((resolve, reject) => {
    const open = factory.open("archivist-library");
    open.onsuccess = () => {
      const tx = open.result.transaction(["settings"], "readwrite");
      tx.objectStore("settings").put(value, name);
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
    open.onerror = () => reject(open.error);
  });
}

test("« Insérer un brin » puts a brin of the folder in the draft, with its note and source", async t => {
  const factory = new IDBFactory();
  const { page, doc, toWorker } = library(t, factory);
  const save = async archive => assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);
  await save(archiveOf("claude:host", { folderId: "f1", brins: [
    brin("b1", "a1", "100 Go par mois", "2026-12-18T11:00:00.000Z", { note: "Assez pour nous", labels: ["contrainte"] }),
    { ...brin("b2", "a1", "1 To par mois", "2026-12-18T12:00:00.000Z"), markdown: "**1 To** par mois\n- et [lien](https://exemple.fr)" }
  ] }));
  await save({ ...archiveOf("claude:other"), conversation: { ...archiveOf("claude:other").conversation, title: "Autre" },
    brins: [brin("b4", "u1", "Quelle offre", "2026-12-18T14:00:00.000Z")] });
  await putSetting(factory, "folders", [{ id: "f1", name: "Projet", color: "bleu", updatedAt: "2026-12-18T10:00:00.000Z" }]);
  page.history.replaceState(null, "", "?key=claude%3Ahost");
  page.eval(bundles["views/library/library"]);
  const host = doc.getElementById("reader-content");
  const open = () => host.shadowRoot?.getElementById("relay-brins-open");
  await until(() => open() && !open().hidden, "« Insérer un brin » shown, as brins exist");
  const root = host.shadowRoot;
  const field = root.getElementById("relay-text");
  const panel = root.getElementById("relay-brins");
  const choices = () => [...panel.querySelectorAll(".brin-choice")];

  field.value = "Bonjour";
  field.setSelectionRange(7, 7);
  open().click();
  await until(() => choices().length === 2, "the folder's brins");
  assert.equal(open().getAttribute("aria-expanded"), "true");
  const scope = panel.querySelector(".brin-scope");
  assert.deepEqual([scope.textContent, scope.getAttribute("aria-pressed")], ["« Projet »", "true"]);
  assert.equal(choices()[0].querySelector("a"), null, "no link inside a choice");
  assert.match(choices()[0].textContent, /1 To par mois/);
  scope.click();
  await until(() => choices().length === 3, "every folder");
  assert.equal(scope.textContent, "Tous les dossiers");

  const search = panel.querySelector(".brin-search");
  search.value = "ASSEZ";
  search.dispatchEvent(new page.Event("input"));
  assert.equal(choices().length, 1);
  search.dispatchEvent(new page.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  assert.equal(panel.hidden, true);
  assert.match(field.value, /^Bonjour\n\n> 100 Go par mois\nNote : Assez pour nous\n\(Source : « Hébergement », Claude, 18 déc\. 2026\)\n\n$/);
  assert.equal(field.selectionStart, field.value.length, "the cursor after it, to go on writing");

  // In the middle of a draft, in place of a selection; a quote of several lines stays one quote.
  field.value = "Avant\nXX\nAprès";
  field.setSelectionRange(6, 8);
  open().click();
  await until(() => choices().length === 2, "back to the folder");
  choices().find(choice => /1 To/.test(choice.textContent)).click();
  assert.match(field.value, /^Avant\n\n> \*\*1 To\*\* par mois\n> - et \[lien\]\(https:\/\/exemple\.fr\)\n\(Source : « Hébergement », Claude, [^)]+\)\n\nAprès$/);

  // Escape closes it, focus back on its button.
  open().click();
  await until(() => !panel.hidden && choices().length === 2, "open again");
  panel.dispatchEvent(new page.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(panel.hidden, true);
});

test("without brins, the relay offers none", async t => {
  const { page, doc, toWorker } = library(t);
  assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive: archiveOf("claude:plain"), dropped: [] })).error, undefined);
  page.history.replaceState(null, "", "?key=claude%3Aplain");
  page.eval(bundles["views/library/library"]);
  const host = doc.getElementById("reader-content");
  await until(() => host.shadowRoot?.getElementById("relay-text"), "relay mounted");
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(host.shadowRoot.getElementById("relay-brins-open").hidden, true);
});

test("a new conversation looks in the folder chosen for it", async t => {
  const factory = new IDBFactory();
  const { page, doc, toWorker } = library(t, factory);
  const save = async archive => assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);
  await save(archiveOf("claude:host", { folderId: "f1", brins: [brin("b1", "a1", "100 Go par mois", "2026-12-18T11:00:00.000Z")] }));
  await save(archiveOf("claude:other", { brins: [brin("b4", "u1", "Quelle offre", "2026-12-18T14:00:00.000Z")] }));
  await putSetting(factory, "folders", [{ id: "f1", name: "Projet", color: "bleu", updatedAt: "2026-12-18T10:00:00.000Z" }]);
  page.history.replaceState(null, "", "?new=claude&folder=f1");
  page.eval(bundles["views/library/library"]);
  const host = doc.getElementById("reader-content");
  const open = () => host.shadowRoot?.getElementById("relay-brins-open");
  await until(() => open() && !open().hidden, "offered on the first question's page");
  open().click();
  const panel = host.shadowRoot.getElementById("relay-brins");
  await until(() => panel.querySelectorAll(".brin-choice").length === 1, "the chosen folder's brin");
  assert.equal(panel.querySelector(".brin-scope").textContent, "« Projet »");
  const select = host.shadowRoot.querySelector(".compose-place select");
  select.value = "";
  panel.querySelector(".brin-scope").click();
  await until(() => panel.querySelectorAll(".brin-choice").length === 2, "everywhere");
});
