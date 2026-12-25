import { answerQuestions } from "./dialogs.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { JSDOM } from "jsdom";
import { bundleCode } from "./bundle.mjs";

const bundles = {};
before(async () => {
  for (const name of ["capture/content-script", "background/service-worker", "views/library/library"]) bundles[name] = await bundleCode(name, "iife");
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
  const focused = [];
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
      remove: async id => { windows.find(item => item.id === id).open = false; tabs.get(id - 100)?.window.close(); },
      getCurrent: async () => ({ id: 1 }),
      update: async (id, { focused: front }) => { if (front) focused.push(id); return { id }; }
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
  assert.deepEqual(focused, [], "a check only looks at the page shown on opening: it stays behind");
  const behind = doc.getElementById("refresh-behind");
  assert.equal(behind.hidden, false);
  assert.equal(behind.textContent, "Mettre à jour celles qui ont du nouveau (1)");
  assert.ok(doc.querySelector(".archive .refresh").classList.contains("wanted"));

  // Then only those are updated.
  behind.click();
  await until(() => windows.length === 2, "window opened");
  assert.equal(doc.querySelector(".archive .refresh").textContent, "Arrêter", "active row button switches to Arrêter");
  assert.equal(doc.querySelector(".archive .refresh").disabled, false, "Arrêter is clickable");
  await until(() => /Mise à jour : 2 nouveaux messages\./.test(doc.querySelector(".archive .refresh-status")?.textContent ?? ""), "update reported");
  await until(() => !windows[1].open, "window closed");
  // Read in front, where the site draws the turns it scrolls to; then the archives page again.
  assert.deepEqual(focused, [windows[1].id, 1]);
  await until(() => /^6 messages/.test(doc.querySelector(".archive .figures").textContent), "list updated");
  assert.equal(doc.querySelector(".archive .refresh").textContent, "Mettre à jour");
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

test("updating a conversation works and shows inline status even when consultations are listed", async t => {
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

  const archive = {
    schemaVersion: "2.0.0", provider: "gemini", key: "gemini:with-consult",
    createdAt: "2026-12-18T10:00:00.000Z", updatedAt: "2026-12-18T10:00:00.000Z", revisions: [],
    conversation: { title: "Ma conv", url: "https://gemini.google.com/app/with-consult", exportedAt: "2026-12-18T10:00:00.000Z" },
    messages: [{ id: "u1", index: 0, role: "user", text: "Hi", markdown: "Hi", html: "<p>Hi</p>", sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] }],
    sources: [], attachments: [], artifacts: [],
    diagnostics: { status: "complete", provider: "gemini", messageCount: 1, sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: [] }
  };
  await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] });

  // Seed a consultation so the list contains a .consultation-row without .refresh-status.
  const db = await new Promise(resolve => {
    const req = factory.open("archivist-library");
    req.onsuccess = () => resolve(req.result);
  });
  await new Promise(resolve => {
    const tx = db.transaction("settings", "readwrite");
    tx.objectStore("settings").put([{ id: "c1", turns: [{ createdAt: "2026-12-19T10:00:00.000Z", question: "Test", answers: [] }] }], "consultations-v1");
    tx.oncomplete = resolve;
  });
  db.close();

  const page = new JSDOM(readFileSync("src/views/library/library.html"), { url: "https://archivist.test/src/library/library.html", runScripts: "outside-only", pretendToBeVisual: true }).window;
  t.after(() => page.close());
  Object.assign(page, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File });
  page.URL.createObjectURL = () => "blob:x";
  page.URL.revokeObjectURL = () => {};
  answerQuestions(page);
  let closed = false;
  page.chrome = {
    windows: { create: async () => ({ id: 1, tabs: [{ id: 10 }] }), remove: async () => { closed = true; } },
    tabs: {
      update: async () => ({ id: 10 }),
      sendMessage: async (_tabId, req) => {
        if (req.type === "ARCHIVIST_ANALYZE") return { conversationKey: archive.key, messageCount: 1, unarchived: 0, warnings: [] };
        if (req.type === "ARCHIVIST_START") return { id: "j1", phase: "done", count: 1, result: { library: { created: false, added: 0, edited: 0, superseded: 0, imagesSaved: 0, filesSaved: 0, filesFailed: 0, summary: { ...archive, title: "Ma conv", url: archive.conversation.url, messageCount: 1, imageCount: 0, fileCount: 0, sizeBytes: 100 } } } };
        return null;
      }
    }
  };
  const schedule = page.setTimeout.bind(page);
  page.setTimeout = (fn, delay) => schedule(fn, (delay ?? 0) / 20);
  page.eval(bundles["views/library/library"]);
  const doc = page.document;
  const until = async (check, label) => {
    const deadline = Date.now() + 5000;
    while (!check()) {
      assert.ok(Date.now() < deadline, label);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };

  await until(() => doc.querySelector(".consultation-row") && doc.querySelector('.archive[data-key="gemini:with-consult"]'), "both rows listed");
  const row = doc.querySelector('.archive[data-key="gemini:with-consult"]');
  row.querySelector(".refresh").click();
  await until(() => closed && doc.querySelector('.archive[data-key="gemini:with-consult"] .refresh-status')?.textContent === "Déjà à jour.", "refresh finished without crashing on consultation row");
  await until(() => !doc.querySelector('.archive[data-key="gemini:with-consult"] .refresh').disabled, "button re-enabled after refresh");
  assert.ok(doc.querySelector('.archive[data-key="gemini:with-consult"] .more-menu .check-integrity'), "per-row integrity action in ⋯ menu");
});
