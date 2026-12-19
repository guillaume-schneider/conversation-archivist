import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { JSDOM } from "jsdom";
import { build } from "vite";

const bundles = {};
let merge;
before(async () => {
  for (const name of ["background/service-worker", "views/library/library"]) {
    const result = await build({
      configFile: false, logLevel: "silent",
      build: { write: false, minify: false, rollupOptions: { input: "src/" + name + ".ts", output: { format: "iife", inlineDynamicImports: true } } }
    });
    bundles[name] = result.output.find(entry => entry.type === "chunk").code;
  }
  const result = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: false, rollupOptions: { input: "src/data/merge.ts", preserveEntrySignatures: "strict", output: { format: "es", inlineDynamicImports: true } } }
  });
  merge = await import("data:text/javascript;base64," + Buffer.from(result.output.find(entry => entry.type === "chunk").code).toString("base64"));
});

const message = (id, role, text) => ({ id, index: 0, role, text, markdown: text, html: "<p>" + text + "</p>", sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] });
const archiveOf = (title, messages, extra = {}) => ({
  schemaVersion: "1.0.0", provider: "gemini", key: "gemini:rename", createdAt: "2026-12-18T10:00:00.000Z", updatedAt: "2026-12-18T10:00:00.000Z", revisions: [],
  conversation: { title, url: "https://gemini.google.com/app/rename", exportedAt: "2026-12-18T10:00:00.000Z", ...extra },
  messages, sources: [], attachments: [], artifacts: [],
  diagnostics: { status: "complete", provider: "gemini", messageCount: messages.length, sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: [] }
});

test("a conversation renamed from the list and the reader keeps its title, or gets the site's back", async t => {
  const factory = new IDBFactory();
  const worker = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => worker.close());
  const listeners = [];
  Object.assign(worker, { indexedDB: factory, IDBKeyRange, structuredClone });
  worker.chrome = { runtime: { id: "archivist", onMessage: { addListener(fn) { listeners.push(fn); } } } };
  worker.eval(bundles["background/service-worker"]);
  const toWorker = request => new Promise(resolve => {
    for (const fn of listeners) if (fn(request, { id: "archivist", origin: "https://gemini.google.com" }, resolve) === true) return;
  });
  const saved = archiveOf("Titre Gemini", [message("u1", "user", "Bonjour"), message("a1", "assistant", "Salut")]);
  assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive: saved, dropped: [] })).error, undefined);

  const page = new JSDOM(readFileSync("src/views/library/library.html"), { url: "https://archivist.test/src/library/library.html", runScripts: "outside-only", pretendToBeVisual: true }).window;
  t.after(() => page.close());
  Object.assign(page, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File });
  page.eval(bundles["views/library/library"]);
  const doc = page.document;
  const until = async (check, label) => {
    const deadline = Date.now() + 6000;
    while (!(await check())) {
      assert.ok(Date.now() < deadline, label);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  const type = (field, value, key = "Enter") => {
    field.value = value;
    field.dispatchEvent(new page.KeyboardEvent("keydown", { key, bubbles: true }));
  };
  const listedTitle = () => doc.querySelector(".archive .title")?.textContent;

  await until(() => listedTitle() === "Titre Gemini", "listed");
  doc.querySelector(".archive .rename").click();
  let field = doc.querySelector(".archive .title-field");
  assert.equal(field.value, "Titre Gemini");
  assert.equal(doc.querySelector(".archive .title").hidden, true);
  type(field, "Brouillon", "Escape");
  assert.equal(doc.querySelector(".archive .title-field"), null, "Escape cancels");
  assert.equal(listedTitle(), "Titre Gemini");

  doc.querySelector(".archive .rename").click();
  type(doc.querySelector(".archive .title-field"), "  Mon   titre ");
  await until(() => listedTitle() === "Mon titre", "renamed in the list");
  assert.match(doc.getElementById("status").textContent, /renommée « Mon titre »/);
  await until(() => doc.getElementById("status").textContent === "", "the confirmation goes away");
  const stored = await new Promise(resolve => toWorker({ type: "ARCHIVIST_LIBRARY_READ", key: saved.key }).then(resolve));
  const archive = stored.archive ?? stored;
  assert.equal(archive.conversation.title, "Mon titre");
  assert.equal(archive.conversation.providerTitle, "Titre Gemini");
  assert.ok(archive.updatedAt > saved.updatedAt, "the rename reaches the backup");

  // In the reader, the heading is renamed in place; an empty title gives back the site's.
  doc.querySelector(".archive .open").click();
  await until(() => doc.getElementById("reader-content").shadowRoot?.querySelector(".heading h1 .rename"), "reader open");
  const heading = doc.getElementById("reader-content").shadowRoot.querySelector(".heading h1");
  assert.equal(heading.querySelector("span").textContent, "Mon titre");
  heading.querySelector(".rename").click();
  field = heading.querySelector(".title-field");
  assert.equal(field.value, "Mon titre");
  type(field, "");
  await until(() => heading.querySelector("span").textContent === "Titre Gemini", "site title back");
  assert.equal(doc.title, "Titre Gemini · Mes archives");
});

test("updates from the site keep the user's title, and record the site's new one", () => {
  const renamed = archiveOf("Mon titre", [message("u1", "user", "Bonjour")], { providerTitle: "Titre Gemini" });
  const capture = archiveOf("Titre Gemini modifié", [message("u1", "user", "Bonjour"), message("a1", "assistant", "Salut")]);
  const now = "2026-12-18T11:00:00.000Z";
  let merged = merge.mergeArchive(renamed, capture, renamed.key, now, true);
  assert.equal(merged.archive.conversation.title, "Mon titre");
  assert.equal(merged.archive.conversation.providerTitle, "Titre Gemini modifié");
  assert.equal(merged.archive.messages.length, 2);

  // Another stored version renamed too (synced from another browser): its rename holds.
  const elsewhere = archiveOf("Autre titre", capture.messages, { providerTitle: "Titre Gemini" });
  merged = merge.mergeArchive(renamed, elsewhere, renamed.key, now, false, false);
  assert.equal(merged.archive.conversation.title, "Autre titre");

  // Never renamed: the site's title follows.
  merged = merge.mergeArchive(archiveOf("Titre Gemini", [message("u1", "user", "Bonjour")]), capture, renamed.key, now, true);
  assert.equal(merged.archive.conversation.title, "Titre Gemini modifié");
  assert.equal("providerTitle" in merged.archive.conversation, false);
});
