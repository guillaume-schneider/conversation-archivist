import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { JSDOM } from "jsdom";
import { build } from "vite";

const bundles = {};
before(async () => {
  for (const name of ["content/content-script", "background/service-worker"]) {
    const result = await build({
      configFile: false, logLevel: "silent",
      build: { write: false, minify: false, rollupOptions: { input: "src/" + name + ".ts", output: { format: "iife", inlineDynamicImports: true } } }
    });
    bundles[name] = result.output.find(entry => entry.type === "chunk").code;
  }
});

test("an archived conversation's new messages show on the extension's icon until archived", async t => {
  const turn = n => `
    <div class="conversation-container" id="w${n}">
      <user-query><p class="query-text">Question ${n}</p></user-query>
      <model-response><message-content>Réponse ${n}</message-content></model-response>
    </div>`;
  const tab = new JSDOM(`<infinite-scroller class="chat-history">${turn(1)}${turn(2)}</infinite-scroller>`, {
    url: "https://gemini.google.com/app/watch1", runScripts: "outside-only"
  }).window;
  const worker = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => { tab.close(); worker.close(); });
  const panel = tab.document.querySelector("infinite-scroller");
  Object.defineProperties(panel, { clientHeight: { value: 100 }, scrollHeight: { value: 400 } });
  panel.scrollTo = ({ top }) => { panel.scrollTop = Math.max(0, Math.min(top, 300)); };
  // Waits run 100 times faster: the 3 s of stillness become 30 ms.
  const schedule = tab.setTimeout.bind(tab);
  tab.setTimeout = (fn, delay) => schedule(fn, (delay ?? 0) / 100);

  const listeners = [];
  const badge = { text: "", title: "" };
  Object.assign(worker, { indexedDB, IDBKeyRange, AbortSignal, structuredClone });
  worker.chrome = {
    runtime: { id: "archivist", onMessage: { addListener(fn) { listeners.push(fn); } } },
    action: {
      setBadgeText: async ({ tabId, text }) => { assert.equal(tabId, 7); badge.text = text; },
      setBadgeBackgroundColor: async () => {},
      setTitle: async ({ title }) => { badge.title = title; }
    }
  };
  worker.eval(bundles["background/service-worker"]);
  const sender = { id: "archivist", origin: "https://gemini.google.com", tab: { id: 7 } };
  let listener;
  Object.assign(tab, { Blob, TextEncoder, AbortSignal });
  tab.chrome = {
    runtime: {
      onMessage: { addListener(fn) { listener = fn; } },
      sendMessage: message => new Promise(resolve => {
        for (const fn of listeners) if (fn(message, sender, resolve) === true) return;
        resolve(undefined);
      })
    }
  };
  tab.eval(bundles["content/content-script"]);
  const send = request => new Promise(resolve => listener(request, {}, resolve));
  const until = async (check, label) => {
    const deadline = Date.now() + 10000;
    while (!check()) {
      assert.ok(Date.now() < deadline, label);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  const options = { destination: "library", formats: [], includeImages: false, includeAttachments: false, includeSources: true, includeArtifacts: true };

  // Not archived: nothing to point out.
  assert.equal((await send({ type: "ARCHIVIST_ANALYZE" })).unarchived, undefined);
  assert.equal((await send({ type: "ARCHIVIST_EXPORT", options: { ...options, mode: "fast" } })).error, undefined);
  assert.equal((await send({ type: "ARCHIVIST_ANALYZE" })).unarchived, 0);
  assert.equal(badge.text, "");

  // The conversation goes on: once the page is still, the icon counts the new messages.
  panel.insertAdjacentHTML("beforeend", turn(3));
  await until(() => badge.text === "2", "new turn counted");
  assert.equal(badge.title, "Conversation Archivist · 2 nouveaux messages à archiver");
  assert.equal((await send({ type: "ARCHIVIST_ANALYZE" })).unarchived, 2);

  // A reply edited in place counts too.
  panel.querySelector("#w1 message-content").textContent = "Réponse 1 corrigée";
  await until(() => badge.text === "3", "edited reply counted");

  // Archiving clears it.
  assert.equal((await send({ type: "ARCHIVIST_EXPORT", options: { ...options, mode: "complete" } })).error, undefined);
  await until(() => badge.text === "", "cleared once archived");
  assert.equal((await send({ type: "ARCHIVIST_ANALYZE" })).unarchived, 0);
  assert.equal(badge.title, "Conversation Archivist");
});
