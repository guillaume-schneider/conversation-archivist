import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { JSDOM } from "jsdom";
import { build } from "vite";

const bundles = {};
let search;
before(async () => {
  const bundle = async (input, format) => {
    const result = await build({
      configFile: false, logLevel: "silent",
      build: { write: false, minify: false, rollupOptions: { input, preserveEntrySignatures: "strict", output: { format, inlineDynamicImports: true } } }
    });
    return result.output.find(entry => entry.type === "chunk").code;
  };
  search = await import("data:text/javascript;base64," + Buffer.from(await bundle("src/data/search.ts", "es")).toString("base64"));
  for (const name of ["background/service-worker", "views/library/library"]) bundles[name] = await bundle("src/" + name + ".ts", "iife");
});

function archive(key, title, texts, updatedAt = "2026-12-18T10:00:00.000Z") {
  const messages = texts.map((text, index) => ({
    id: key + "-m" + index, index, role: index % 2 ? "assistant" : "user", text, markdown: text, html: "<p>" + text + "</p>",
    sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: []
  }));
  return {
    schemaVersion: "1.0.0", provider: key.split(":")[0], key, createdAt: updatedAt, updatedAt, revisions: [],
    conversation: { title, url: "https://gemini.google.com/app/" + key.split(":")[1], exportedAt: updatedAt },
    messages, sources: [], attachments: [], artifacts: [],
    diagnostics: { status: "complete", provider: key.split(":")[0], messageCount: messages.length, sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: [] }
  };
}

const marked = excerpt => excerpt.marks.map(([from, to]) => excerpt.text.slice(from, to));

test("search needs every word, ignores accents and case, and marks them in excerpts", () => {
  const terms = search.searchTerms("  Économie  CAFÉ ");
  assert.deepEqual(terms, ["economie", "cafe"]);
  const recipe = archive("gemini:a", "Recettes", ["Un café ?", "L’économie du café en Éthiopie, puis encore du Café.", "Merci"]);
  const match = search.searchArchive(recipe, terms);
  assert.equal(match.hits, 4);
  assert.deepEqual(match.excerpts.map(item => item.messageId), ["gemini:a-m0", "gemini:a-m1"]);
  assert.deepEqual(marked(match.excerpts[1]), ["économie", "café", "Café"]);
  assert.equal(search.searchArchive(recipe, search.searchTerms("café thé")), undefined, "every word is needed");
  // A word may be found in the title only.
  assert.ok(search.searchArchive(recipe, search.searchTerms("recettes café")));

  const long = archive("gemini:b", "Long", ["mot ".repeat(60) + "trouvé ici " + "suite ".repeat(60)]);
  const [excerpt] = search.searchArchive(long, ["trouve"]).excerpts;
  assert.match(excerpt.text, /^… (mot )+trouvé ici (suite )+…$/);
  assert.deepEqual(marked(excerpt), ["trouvé"]);
  assert.ok(excerpt.text.length < 260);
});

test("the archives page finds conversations by their content and opens the reader at the passage", async t => {
  const factory = new IDBFactory();
  const worker = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => worker.close());
  const listeners = [];
  Object.assign(worker, { indexedDB: factory, IDBKeyRange, structuredClone });
  worker.chrome = { runtime: { id: "archivist", onMessage: { addListener(fn) { listeners.push(fn); } } } };
  worker.eval(bundles["background/service-worker"]);
  const save = item => new Promise(resolve => {
    for (const fn of listeners) if (fn({ type: "ARCHIVIST_LIBRARY_SAVE", archive: item, dropped: [] }, { id: "archivist", origin: "https://gemini.google.com" }, resolve) === true) return;
  });
  await save(archive("gemini:one", "Voyage au Japon", ["Que voir à Kyoto ?", "Les temples de Kyoto, le marché Nishiki."]));
  await save(archive("gemini:two", "Budget", ["Comment épargner ?", "Un budget mensuel, puis un voyage à Kyoto peut-être."]));
  await save(archive("gemini:three", "Code", ["Une regex ?", "Voici /\\d+/."]));

  const page = new JSDOM(readFileSync("src/views/library/library.html"), { url: "https://archivist.test/src/library/library.html", runScripts: "outside-only", pretendToBeVisual: true }).window;
  t.after(() => page.close());
  Object.assign(page, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File });
  page.URL.createObjectURL = () => "blob:x";
  page.URL.revokeObjectURL = () => {};
  page.eval(bundles["views/library/library"]);
  const doc = page.document;
  const until = async (check, label) => {
    const deadline = Date.now() + 3000;
    while (!check()) {
      assert.ok(Date.now() < deadline, label);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  const titles = () => [...doc.querySelectorAll(".archive .title")].map(node => node.textContent);
  await until(() => titles().length === 3, "library listed");

  const field = doc.getElementById("search");
  const type = value => { field.value = value; field.dispatchEvent(new page.Event("input")); };
  type("kyoto");
  await until(() => titles().length === 2, "filtered");
  assert.deepEqual(titles(), ["Voyage au Japon", "Budget"], "most passages first");
  assert.equal(doc.getElementById("search-count").textContent, "2 conversations · 3 passages");
  const first = doc.querySelector(".archive");
  assert.match(first.querySelector(".figures").textContent, /^2 passages · 2 messages/);
  const excerpts = [...first.querySelectorAll(".excerpts button")];
  assert.deepEqual(excerpts.map(item => item.querySelector(".role").textContent), ["Vous", "Réponse"]);
  assert.deepEqual([...excerpts[1].querySelectorAll("mark")].map(node => node.textContent), ["Kyoto"]);

  type("budget kyoto");
  await until(() => titles().length === 1, "every word needed");
  type("introuvable");
  await until(() => titles().length === 0, "nothing found");
  assert.equal(doc.getElementById("search-count").textContent, "Aucune archive ne contient « introuvable ».");

  // An excerpt opens the reader on that message, with the reader's search filled in.
  type("marché");
  await until(() => titles().length === 1, "found again");
  doc.querySelector(".excerpts button").click();
  const root = () => doc.getElementById("reader-content").shadowRoot;
  await until(() => root()?.querySelector("main"), "reader open");
  assert.equal(new URL(page.location.href).searchParams.get("m"), "gemini:one-m1");
  assert.equal(root().querySelector('main input[type="search"]').value, "marché");
  assert.ok(root().getElementById("gemini:one-m1").classList.contains("selected"), "the passage is selected");
  assert.equal(root().querySelector("main output").textContent, "1 / 1");

  // The summary folds into a rail from its own button; the magnifier opens it on the search.
  const main = root().querySelector("main");
  const toggle = main.querySelector("aside .toggle-summary");
  toggle.click();
  assert.ok(main.classList.contains("collapsed"));
  assert.equal(main.querySelector(".summary-body").hidden, true);
  assert.equal(toggle.getAttribute("aria-label"), "Afficher le sommaire");
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  main.querySelector(".open-search").click();
  assert.equal(main.classList.contains("collapsed"), false);
  assert.equal(main.querySelector(".summary-body").hidden, false);
  assert.equal(root().activeElement, main.querySelector('aside input[type="search"]'));
  assert.equal(toggle.getAttribute("aria-label"), "Masquer le sommaire");

  // The summary's width from its handle, by keyboard; the line length from three choices.
  const handle = main.querySelector("aside .resize-handle");
  const key = name => handle.dispatchEvent(new page.KeyboardEvent("keydown", { key: name, bubbles: true }));
  key("ArrowRight");
  assert.equal(handle.getAttribute("aria-valuenow"), "22");
  assert.equal(main.style.getPropertyValue("--sidebar-width"), "22%");
  key("End");
  assert.equal(handle.getAttribute("aria-valuenow"), "40");
  handle.dispatchEvent(new page.MouseEvent("dblclick", { bubbles: true }));
  assert.equal(main.style.getPropertyValue("--sidebar-width"), "20%");
  assert.equal(main.dataset.reading, "normal");
  const widths = [...main.querySelectorAll(".reading-width button")];
  assert.deepEqual(widths.map(button => button.getAttribute("aria-label")), ["Étroite", "Normale", "Large"]);
  widths[2].click();
  assert.equal(main.dataset.reading, "wide");
  assert.deepEqual(widths.map(button => button.getAttribute("aria-checked")), ["false", "false", "true"]);
  widths[2].dispatchEvent(new page.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  assert.equal(main.dataset.reading, "narrow", "arrows go round the choices");
  assert.equal(page.localStorage.getItem("archivist.reader.reading-width"), "narrow");

  // Back to the list: the search is still there.
  doc.getElementById("back").click();
  await until(() => titles().length === 1, "search kept");
  type("");
  await until(() => titles().length === 3, "search cleared");
  assert.equal(doc.getElementById("search-count").textContent, "");
});
