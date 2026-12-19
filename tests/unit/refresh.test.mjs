import { answerQuestions } from "./dialogs.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { JSDOM } from "jsdom";
import { build } from "vite";

const bundles = {};
before(async () => {
  for (const name of ["capture/content-script", "background/service-worker", "views/library/library"]) {
    const result = await build({
      configFile: false, logLevel: "silent",
      build: { write: false, minify: false, rollupOptions: { input: "src/" + name + ".ts", output: { format: "iife", inlineDynamicImports: true } } }
    });
    bundles[name] = result.output.find(entry => entry.type === "chunk").code;
  }
});

test("the archives page opens a conversation in its own window, updates it and closes it", async t => {
  const factory = new IDBFactory();
  const turn = n => `
    <div class="conversation-container" id="r${n}">
      <user-query><p class="query-text">Question ${n}</p></user-query>
      <model-response><message-content>Réponse ${n}</message-content></model-response>
    </div>`;
  // What Gemini shows for this conversation; it goes on between the two visits.
  let turns = [1, 2];

  const worker = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => worker.close());
  const listeners = [];
  Object.assign(worker, { indexedDB: factory, IDBKeyRange, AbortSignal, structuredClone });
  worker.chrome = { runtime: { id: "archivist", onMessage: { addListener(fn) { listeners.push(fn); } } } };
  worker.eval(bundles["background/service-worker"]);

  const tabs = new Map();
  let nextTab = 1;
  const openTab = (url, id = nextTab++) => {
    tabs.get(id)?.window.close();
    const window = new JSDOM(`<infinite-scroller class="chat-history">${turns.map(turn).join("")}</infinite-scroller>`, { url, runScripts: "outside-only" }).window;
    const panel = window.document.querySelector("infinite-scroller");
    Object.defineProperties(panel, { clientHeight: { value: 100 }, scrollHeight: { value: 400 } });
    panel.scrollTo = ({ top }) => { panel.scrollTop = Math.max(0, Math.min(top, 300)); };
    const schedule = window.setTimeout.bind(window);
    window.setTimeout = (fn, delay) => schedule(fn, (delay ?? 0) / 100);
    const entry = { window, listener: undefined };
    Object.assign(window, { Blob, TextEncoder, AbortSignal });
    const sender = { id: "archivist", origin: new URL(url).origin, tab: { id } };
    window.chrome = {
      runtime: {
        onMessage: { addListener(fn) { entry.listener = fn; } },
        sendMessage: message => new Promise(resolve => {
          for (const fn of listeners) if (fn(message, sender, resolve) === true) return;
          resolve(undefined);
        })
      }
    };
    window.eval(bundles["capture/content-script"]);
    tabs.set(id, entry);
    return id;
  };
  t.after(() => tabs.forEach(entry => entry.window.close()));
  const toTab = (id, message) => new Promise((resolve, reject) => {
    const entry = tabs.get(id);
    if (!entry?.listener) return reject(new Error("Could not establish connection. Receiving end does not exist."));
    entry.listener(message, {}, resolve);
  });

  // First visit: archived from the page, as the popup does.
  const first = openTab("https://gemini.google.com/app/refresh1");
  const archived = await toTab(first, { type: "ARCHIVIST_EXPORT", options: { destination: "library", mode: "fast", formats: [], includeImages: false, includeAttachments: false, includeSources: true, includeArtifacts: true } });
  assert.equal(archived.error, undefined);
  assert.equal(archived.library.summary.messageCount, 4);
  tabs.get(first).window.close();
  tabs.delete(first);
  turns = [1, 2, 3];

  // The archives page, with the windows it opens.
  const windows = [];
  const page = new JSDOM(readFileSync("src/views/library/library.html"), { url: "https://archivist.test/src/library/library.html", runScripts: "outside-only", pretendToBeVisual: true }).window;
  t.after(() => page.close());
  Object.assign(page, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File });
  answerQuestions(page);
  page.chrome = {
    runtime: { id: "archivist" },
    windows: {
      create: async ({ url, focused, state }) => {
        assert.equal(focused, false, "opens behind");
        assert.notEqual(state, "minimized", "a minimized window is not drawn");
        const tab = openTab(url);
        windows.push({ id: 100 + tab, tab, open: true });
        return { id: 100 + tab, tabs: [{ id: tab }] };
      },
      remove: async id => { windows.find(item => item.id === id).open = false; tabs.get(id - 100)?.window.close(); }
    },
    tabs: {
      update: async (id, { url }) => ({ id: openTab(url, id) }),
      sendMessage: toTab
    }
  };
  const schedule = page.setTimeout.bind(page);
  page.setTimeout = (fn, delay) => schedule(fn, (delay ?? 0) / 20);
  page.eval(bundles["views/library/library"]);
  const doc = page.document;
  const until = async (check, label) => {
    const deadline = Date.now() + 10000;
    while (!check()) {
      assert.ok(Date.now() < deadline, label);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  await until(() => doc.querySelector(".archive"), "archive listed");
  assert.match(doc.querySelector(".archive .figures").textContent, /^4 messages/);

  // A check only looks: it counts what the archive lacks and saves nothing.
  doc.getElementById("check-all").click();
  await until(() => /^2 nouveaux messages à archiver\.$/.test(doc.querySelector(".archive .refresh-status")?.textContent ?? ""), "check reported");
  await until(() => windows.length === 1 && !windows[0].open, "check window closed");
  await until(() => /Vérification terminée : 1 conversation sur 1, 1 à mettre à jour\./.test(doc.getElementById("status").textContent), "check summed up");
  assert.match(doc.querySelector(".archive .figures").textContent, /^4 messages/, "nothing saved");
  const behind = doc.getElementById("refresh-behind");
  assert.equal(behind.hidden, false);
  assert.equal(behind.textContent, "Mettre à jour celles qui ont du nouveau (1)");
  assert.ok(doc.querySelector(".archive .refresh").classList.contains("wanted"));

  // Then only those are updated.
  behind.click();
  await until(() => windows.length === 2, "window opened");
  assert.equal(doc.querySelector(".archive .refresh").disabled, true, "one update at a time");
  await until(() => /Mise à jour : 2 nouveaux messages\./.test(doc.querySelector(".archive .refresh-status")?.textContent ?? ""), "update reported");
  await until(() => !windows[1].open, "window closed");
  await until(() => /^6 messages/.test(doc.querySelector(".archive .figures").textContent), "list updated");
  assert.equal(doc.querySelector(".archive .refresh").disabled, false);
  assert.equal(behind.hidden, true, "nothing left behind");
  assert.equal(doc.querySelector(".archive .refresh").classList.contains("wanted"), false);

  // Checking again finds nothing.
  doc.getElementById("check-all").click();
  await until(() => doc.querySelector(".archive .refresh-status")?.textContent === "Aucun nouveau message.", "nothing new");
  await until(() => /aucune n’a de nouveau message/.test(doc.getElementById("status").textContent), "check summed up again");

  // Updating all of them again: nothing new, and the window closes too.
  doc.getElementById("refresh-all").click();
  await until(() => windows.length === 4 && !windows[3].open, "second run done");
  await until(() => /Mise à jour terminée : 1 conversation sur 1\./.test(doc.getElementById("status").textContent), "run summed up");
  assert.equal(doc.querySelector(".archive .refresh-status").textContent, "Déjà à jour.");
  assert.equal(doc.getElementById("refresh-all").textContent, "Tout mettre à jour");
});
