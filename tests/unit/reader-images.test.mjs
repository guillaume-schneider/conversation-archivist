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

test("an image Gemini cites by a file name it never shows is chosen once among those sent, then linked", async t => {
  const factory = new IDBFactory();
  const worker = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => worker.close());
  const listeners = [];
  Object.assign(worker, { indexedDB: factory, IDBKeyRange, structuredClone });
  worker.chrome = { runtime: { id: "archivist", onMessage: { addListener(fn) { listeners.push(fn); } } } };
  worker.eval(bundles["background/service-worker"]);
  const toWorker = message => new Promise(resolve => {
    for (const fn of listeners) if (fn(message, { id: "archivist", origin: "https://gemini.google.com" }, resolve) === true) return;
  });
  const message = (id, role, html, extra = {}) => ({ id, index: 0, role, text: html.replace(/<[^>]+>/g, ""), markdown: "", html, sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [], ...extra });
  const image = n => ({ id: "image-000" + n, messageId: "gemini-user-q1", filename: "Aperçu de l'image importée", originalUrl: "https://lh3.googleusercontent.com/gg/" + n, localPath: "assets/image-000" + n + ".png", status: "downloaded", mimeType: "image/png", warnings: [] });
  const citation = '<p>Sur la capture <span>IMG_2.png</span>, on voit…</p>';
  const raw = '<p>Sur la capture <span class="source-inline-chip"><button aria-label="Afficher les détails de la source pour les citations de PNG: IMG_2.png"><div><span class="source-title">IMG_2.png</span></div></button></span>, on voit…</p>';
  const archive = {
    schemaVersion: "1.0.0", provider: "gemini", key: "gemini:images", createdAt: "2026-12-18T10:00:00.000Z", updatedAt: "2026-12-18T10:00:00.000Z", revisions: [],
    conversation: { title: "Captures", url: "https://gemini.google.com/app/images", exportedAt: "2026-12-18T10:00:00.000Z" },
    messages: [
      message("gemini-user-q0", "user", "<p>Bonjour</p>"),
      message("gemini-assistant-a0", "assistant", "<p>Bonjour !</p>"),
      message("gemini-user-q1", "user", "<p>Regarde ces captures</p>", { attachmentRefs: ["image-0001", "image-0002", "image-0003"] }),
      message("gemini-assistant-a1", "assistant", citation, { rawHtml: raw })
    ],
    sources: [], attachments: [image(1), image(2), image(3)], artifacts: [],
    diagnostics: { status: "complete", provider: "gemini", messageCount: 4, sourceCount: 0, attachmentCount: 3, artifactCount: 0, warnings: [] }
  };
  for (const n of [1, 2, 3]) await toWorker({ type: "ARCHIVIST_LIBRARY_FILE", key: archive.key, id: "image-000" + n, mime: "image/png", base64: Buffer.from("png " + n).toString("base64") });
  assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);

  const page = new JSDOM(readFileSync("src/views/library/library.html"), { url: "https://archivist.test/src/library/library.html", runScripts: "outside-only", pretendToBeVisual: true }).window;
  t.after(() => page.close());
  Object.assign(page, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File });
  // Each archived file gets its own address, as in the browser.
  const urls = new Map();
  page.URL.createObjectURL = blob => { const url = "blob:" + (urls.size + 1); urls.set(url, blob); return url; };
  page.URL.revokeObjectURL = () => {};
  const dialogs = page.HTMLDialogElement.prototype;
  dialogs.showModal = function () { this.open = true; };
  dialogs.close = function () { if (!this.open) return; this.open = false; this.dispatchEvent(new page.Event("close")); };
  page.eval(bundles["views/library/library"]);
  const doc = page.document;
  const until = async (check, label) => {
    const deadline = Date.now() + 5000;
    while (!(await check())) {
      assert.ok(Date.now() < deadline, label);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  const openReader = async () => {
    await until(() => doc.querySelector(".archive .open"), "listed");
    doc.querySelector(".archive .open").click();
    await until(() => doc.getElementById("reader-content").shadowRoot?.querySelector("main .image-references"), "reader open");
    return doc.getElementById("reader-content").shadowRoot.querySelector("main");
  };
  const textOf = async src => (await urls.get(src).text());

  let main = await openReader();
  const reference = main.querySelector('.image-references [data-local-image="IMG_2.png"]');
  assert.ok(reference, "the name is a reference");
  assert.equal(reference.title, "Choisir l’image parmi celles envoyées");
  reference.click();
  const dialog = main.querySelector("dialog");
  assert.equal(dialog.open, true);
  assert.match(dialog.querySelector(".image-choice p").textContent, /Laquelle est IMG_2\.png/);
  const picks = [...dialog.querySelectorAll(".image-choice-grid button")];
  assert.equal(picks.length, 3, "the images sent with the question");
  assert.equal(await textOf(picks[1].querySelector("img").src), "png 2");

  picks[1].click();
  assert.equal(dialog.querySelector(".image-choice"), null, "the choice gives way to the image");
  assert.equal(await textOf(dialog.querySelector(":scope > img").src), "png 2");
  assert.ok(dialog.querySelector(".dialog-extra"), "the link can be undone");
  dialog.close();
  assert.equal(dialog.querySelector("img, .dialog-extra"), null);
  assert.ok(reference.classList.contains("linked"));
  assert.equal(reference.title, "Voir l’image");

  // Read again later: the name opens its image straight away.
  doc.getElementById("back").click();
  main = await openReader();
  const again = main.querySelector('[data-local-image="IMG_2.png"]');
  assert.ok(again.classList.contains("linked"));
  again.click();
  const shown = main.querySelector("dialog > img");
  assert.equal(await textOf(shown.src), "png 2");
  // « Ce n’est pas la bonne image » asks again.
  main.querySelector("dialog .dialog-extra").click();
  assert.equal(main.querySelectorAll("dialog .image-choice-grid button").length, 3);
});
