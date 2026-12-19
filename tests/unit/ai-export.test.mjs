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
  // The exporter runs against their own IndexedDB, like another page would.
  globalThis.indexedDB = new IDBFactory();
  globalThis.IDBKeyRange = IDBKeyRange;
  for (const name of ["views/export/ai-exporter"]) {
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



test("the AI format keeps turns apart, sources in their message, and images by name only", () => {
  const { exportForAi, estimateTokens } = modules["views/export/ai-exporter"];
  const archive = archiveOf("gemini:ai", "Manifeste \"YAML\"", { tags: ["YAML", "travail"] });
  archive.conversation.createdAt = "2026-11-03T09:00:00.000Z";
  archive.messages = [
    { ...message("u1", "user", "Propose un manifeste"), attachmentRefs: ["f1"] },
    { ...message("a1", "assistant", ""), markdown: "### Proposition\n\nVoici ![schéma du flux](blob:https://gemini.google.com/x) et ![](data:image/png;base64,AAAA).", model: "2.5 Pro" }
  ];
  archive.attachments = [{ id: "f1", messageId: "u1", filename: "notes.yaml", status: "downloaded", warnings: [] }];
  archive.sources = [{ id: "s1", messageId: "a1", citationIndex: 1, title: "Spec YAML", url: "https://yaml.org/spec", snippet: "YAML  is a\nhuman-friendly", extractionMethod: "anchor", warnings: ["x"] }];
  archive.artifacts = [{ id: "art", messageId: "a1", title: "manifest", artifactType: "code", language: "yaml", text: "a: 1\n```\n", warnings: [] }];
  const text = exportForAi(archive);
  assert.equal(text, [
    "---",
    'titre: "Manifeste \\"YAML\\""',
    "plateforme: Gemini",
    "url: https://gemini.google.com/app/ai",
    "créée: 2026-11-03",
    "mise_à_jour: 2026-12-18",
    "messages: 2",
    'tags: ["YAML", "travail"]',
    "---",
    "",
    "<conversation>",
    '<message n="1" role="utilisateur">',
    "Propose un manifeste",
    "",
    "[pièce jointe : notes.yaml]",
    "</message>",
    "",
    '<message n="2" role="assistant" modèle="2.5 Pro">',
    "### Proposition",
    "",
    "Voici [image : schéma du flux] et [image].",
    "",
    '<artifact titre="manifest" type="code">',
    "````yaml",
    "a: 1",
    "```",
    "````",
    "</artifact>",
    "",
    "<sources>",
    "[1] Spec YAML — https://yaml.org/spec",
    "    « YAML is a human-friendly »",
    "</sources>",
    "</message>",
    "</conversation>",
    ""
  ].join("\n"));
  assert.doesNotMatch(text, /blob:|base64|<p>/);
  assert.equal(estimateTokens("x".repeat(35)), 10);
});

test("the archives page copies or saves a conversation in the AI format", async t => {
  const { page, doc, toWorker, downloads, start } = library(t, new IDBFactory());
  assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive: archiveOf("gemini:copy", "À copier"), dropped: [] })).error, undefined);
  const copied = [];
  Object.defineProperty(page.navigator, "clipboard", { value: { writeText: async text => { copied.push(text); } } });
  start();
  await until(() => doc.querySelector(".archive"), "listed");
  const select = doc.querySelector(".archive select");
  const button = doc.querySelector(".archive .download");
  select.value = "ai-copy";
  select.dispatchEvent(new page.Event("change"));
  assert.equal(button.textContent, "Copier");
  button.click();
  await until(() => copied.length === 1, "copied");
  assert.match(copied[0], /^---\ntitre: "À copier"/);
  assert.match(copied[0], /<message n="2" role="assistant">\nSalut\n<\/message>/);
  await until(() => /copiée au format IA · ≈ \d+ tokens/.test(doc.getElementById("status").textContent), () => "said: " + doc.getElementById("status").textContent);

  select.value = "ai";
  select.dispatchEvent(new page.Event("change"));
  assert.equal(button.textContent, "Exporter");
  button.click();
  await until(() => downloads.length === 1, "saved");
  assert.match(downloads[0].name, /\.ia\.md$/);
  assert.match(await downloads[0].blob.text(), /<conversation>/);
});
