import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { JSDOM } from "jsdom";
import { build } from "vite";

const bundles = {};
before(async () => {
  for (const name of ["content/content-script", "background/service-worker", "library/library"]) {
    const result = await build({
      configFile: false, logLevel: "silent",
      build: { write: false, minify: false, rollupOptions: { input: "src/" + name + ".ts", output: { format: "iife", inlineDynamicImports: true } } }
    });
    bundles[name] = result.output.find(entry => entry.type === "chunk").code;
  }
});

/**
 * What claude.ai shows (structure read from the site in December 2026): each turn in an article
 * with a screen-reader heading, its text, a time and a toolbar of icon buttons; the title in the
 * header beside « Share »; the composer, its send button and the model picker below.
 */
const icon = "\uE001";
const userTurn = text => `<div data-testid="transcript-row" class="shell-turn"><article role="article" aria-label="Message"><i></i><span><span></span></span>
  <h3 class="sr-only">Vous avez dit :</h3>
  <div class="group/message-row flex"><div class="cds-message-bubble"><div class="ground-next cds-message-foldable"><div class="cds-user-message-body">
    <div data-testid="user-message" class="_zpz02"><p class="whitespace-pre-wrap">${text}</p></div></div></div></div>
    <div data-testid="user-message-actions" role="toolbar" aria-label="Message actions"><time><span>18 déc. 11:37</span><span class="sr-only">Envoyé</span></time>
      <button data-testid="user-message-retry" aria-label="Retry"><span>${icon}</span></button><span></span>
      <button data-testid="user-message-edit" aria-label="Edit"><span>${icon}</span></button><span></span>
      <button data-testid="action-bar-copy" aria-label="Copy"><span>${icon}</span></button></div></div>
  <span><span data-testid="failed-send-status-region" class="sr-only"></span></span></article></div>`;
const replyTurn = (text, streaming = false) => `<div data-testid="transcript-row" class="shell-turn"><article role="article" aria-label="Message"><i></i><span><span></span></span>
  <div data-testid="assistant-message" data-is-streaming="${streaming}" class="group/message-row relative flex">
    <h3 class="sr-only select-none">Claude a répondu : ${text.slice(0, 20)}</h3>
    <div class="flex min-w-0 flex-col gap-5"><div class="reply-text">${text ? `<div class="_46504"><div class="prose _4650z"><div class="_blocks_sx7fr standard-markdown"><p>${text}</p></div></div></div>` : ""}</div>
      <div class="_h8w0n"><div class="_h8w0v"><span></span></div></div></div>
    <div class="cds-message-actions-outset"><div data-testid="message-actions" role="toolbar" aria-label="Message actions">
      <button data-testid="action-bar-copy" aria-label="Copy"><span>${icon}</span></button>
      <button data-testid="action-bar-read-aloud" aria-label="Read aloud"><span>${icon}</span></button><span></span>
      <button aria-label="Good response"><span>${icon}</span></button><button aria-label="Bad response"><span>${icon}</span></button>
      <button data-testid="action-bar-retry" aria-label="Retry"><span>${icon}</span></button>
      <span><time><span>18 déc. 11:37</span><span>Claude</span></time></span></div></div></div>
  <div class="_h8w0i"><div class="_h8w0m"><span></span></div></div></article></div>`;
const claudePage = (turns, title = "") => `<!doctype html><title>Claude</title><h1 class="sr-only">Claude</h1>
<main data-testid="chat-column"><div></div><h1 class="sr-only">Claude</h1><h2 class="sr-only">${title}</h2>
  ${title ? `<header data-testid="chat-header" role="toolbar" aria-label="Page tools"><h2 role="presentation"><button aria-label="${title}, rename session"><span>${title}</span></button></h2>
    <button data-testid="chat-title-menu" aria-label="More options for ${title}"><span>${icon}</span></button>
    <button data-testid="wiggle-controls-actions-share"><span>${icon}</span><span>Share</span></button></header>` : ""}
  <div data-testid="transcript-list" role="feed" aria-label="Chat messages"><p class="sr-only">Début de la conversation avec Claude</p><div>
    ${turns.map(([role, text]) => role === "user" ? userTurn(text) : replyTurn(text)).join("")}</div>
    <div data-testid="transcript-trailing"></div></div>
  <fieldset><div data-testid="chat-input" role="textbox" aria-label="Write your prompt to Claude" contenteditable="true" class="tiptap ProseMirror"></div>
    <button data-testid="chat-input-attach" aria-label="Add files, connectors, and more"><span>${icon}</span></button>
    <button data-testid="chat-input-send" aria-label="Send message" disabled><span>${icon}</span></button>
    <button data-testid="model-selector-dropdown" aria-label="Model: Opus 5.5 High"><span>Opus 5.5 High</span></button></fieldset>
  <div data-testid="response-status-announcer" role="status" class="sr-only"></div></main>`;

function actLikeClaude(window, reply) {
  const doc = window.document;
  const composer = doc.querySelector("[data-testid='chat-input']");
  const send = doc.querySelector("[data-testid='chat-input-send']");
  const pasted = [];
  composer.addEventListener("paste", event => {
    event.preventDefault();
    const text = event.clipboardData.getData("text/plain");
    pasted.push(text);
    composer.textContent = text;
    send.disabled = false;
  });
  send.addEventListener("click", () => {
    if (window.location.pathname === "/new") window.history.pushState(null, "", "/chat/new-1");
    const feed = doc.querySelector("[data-testid='transcript-list'] > div");
    const question = doc.createElement("div");
    question.innerHTML = userTurn("");
    question.querySelector("[data-testid='user-message'] p").textContent = composer.textContent;
    feed.append(question.firstElementChild);
    composer.textContent = "";
    send.disabled = true;
    // The reply's turn comes first, empty and streaming; its text then grows word by word.
    const answer = doc.createElement("div");
    answer.innerHTML = replyTurn("", true);
    feed.append(answer.firstElementChild);
    const message = feed.lastElementChild.querySelector("[data-testid='assistant-message']");
    const words = reply.split(" ");
    let shown = 0;
    const step = () => {
      shown++;
      const box = message.querySelector(".reply-text");
      if (!box.firstElementChild) box.innerHTML = `<div class="_46504"><div class="prose _4650z"><div class="_blocks_sx7fr standard-markdown"><p></p></div></div></div>`;
      box.querySelector(".standard-markdown p").textContent = words.slice(0, shown).join(" ");
      if (shown < words.length) window.setTimeout(step, 300);
      else message.setAttribute("data-is-streaming", "false");
    };
    window.setTimeout(step, 300);
  });
  return pasted;
}

const archiveOptions = { destination: "library", mode: "fast", formats: [], includeImages: false, includeAttachments: false, includeSources: true, includeArtifacts: true };

/** The service worker, Claude's tabs, and the archives page with the windows it opens. */
function setUp(t, { turns, reply, address = "", title = "" }) {
  const factory = new IDBFactory();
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
    const window = new JSDOM(new URL(url).pathname === "/new" ? claudePage([]) : claudePage(turns, title), { url, runScripts: "outside-only" }).window;
    const schedule = window.setTimeout.bind(window);
    window.setTimeout = (fn, delay) => schedule(fn, (delay ?? 0) / 100);
    window.DataTransfer = class { #data = {}; setData(type, value) { this.#data[type] = value; } getData(type) { return this.#data[type] ?? ""; } };
    window.ClipboardEvent = class extends window.Event { constructor(type, init = {}) { super(type, init); this.clipboardData = init.clipboardData; } };
    window.scrollTo = () => {};
    Object.assign(window, { Blob, TextEncoder, AbortSignal });
    const entry = { window, listener: undefined, pasted: actLikeClaude(window, reply) };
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
    window.eval(bundles["content/content-script"]);
    tabs.set(id, entry);
    return id;
  };
  t.after(() => tabs.forEach(entry => entry.window.close()));
  const toTab = (id, message) => new Promise((resolve, reject) => {
    const entry = tabs.get(id);
    if (!entry?.listener) return reject(new Error("Could not establish connection. Receiving end does not exist."));
    entry.listener(message, {}, resolve);
  });
  const toWorker = message => new Promise(resolve => {
    for (const fn of listeners) if (fn(message, { id: "archivist", origin: "https://claude.ai" }, resolve) === true) return;
  });

  const windows = [];
  const open = () => {
    const page = new JSDOM(readFileSync("src/library/library.html"), { url: "https://archivist.test/src/library/library.html" + address, runScripts: "outside-only", pretendToBeVisual: true }).window;
    t.after(() => page.close());
    Object.assign(page, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File });
    page.chrome = {
      runtime: { id: "archivist" },
      windows: {
        create: async ({ url, focused }) => {
          assert.equal(focused, false, "opens behind");
          const tab = openTab(url);
          windows.push({ id: 100 + tab, tab, url, open: true, focused: false });
          return { id: 100 + tab, tabs: [{ id: tab }] };
        },
        update: async (id, change) => Object.assign(windows.find(item => item.id === id), change),
        remove: async id => { windows.find(item => item.id === id).open = false; tabs.get(id - 100)?.window.close(); tabs.delete(id - 100); }
      },
      tabs: {
        get: async id => { if (!tabs.has(id)) throw new Error("No tab"); return { id }; },
        update: async (id, { url }) => ({ id: openTab(url, id) }),
        sendMessage: toTab
      }
    };
    const schedule = page.setTimeout.bind(page);
    page.setTimeout = (fn, delay) => schedule(fn, (delay ?? 0) / 20);
    page.eval(bundles["library/library"]);
    return page;
  };
  return { tabs, windows, openTab, toTab, toWorker, open };
}

const until = async (check, label) => {
  const deadline = Date.now() + 10000;
  while (!(await check())) {
    assert.ok(Date.now() < deadline, typeof label === "function" ? label() : label);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
};

/** An element of the page, or of the reader's shadow root, where the « Répondre » field goes. */
const byId = (doc, id) => doc.getElementById(id) ?? doc.getElementById("reader-content").shadowRoot?.getElementById(id);

const press = (page, field) => field.dispatchEvent(new page.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));

test("« Répondre » sends a message into the real Claude conversation, shows the reply as it comes, then archives it", async t => {
  const url = "https://claude.ai/chat/relay-1";
  const setup = setUp(t, { turns: [["user", "Bonjour"], ["assistant", "Salut, que puis-je faire ?"]], reply: "Voici trois idées de titres pour ton manifeste.", address: "?key=" + encodeURIComponent("claude:relay-1"), title: "Test" });
  const { tabs, windows, openTab, toTab } = setup;

  // Archived once from the page, as the popup does.
  const first = openTab(url);
  const archived = await toTab(first, { type: "ARCHIVIST_EXPORT", options: archiveOptions });
  assert.equal(archived.error, undefined);
  assert.equal(archived.library.summary.key, "claude:relay-1");
  assert.equal(archived.library.summary.messageCount, 2);
  assert.equal(archived.library.summary.title, "Test", "the header's title, not the page's « Claude »");
  const stored = (await setup.toWorker({ type: "ARCHIVIST_LIBRARY_READ", key: "claude:relay-1" })).archive;
  assert.deepEqual(stored.messages.map(message => [message.role, message.text, message.warnings.length]), [["user", "Bonjour", 0], ["assistant", "Salut, que puis-je faire ?", 0]],
    "each turn's text alone: no toolbar, icon, time or screen-reader heading");
  tabs.get(first).window.close();
  tabs.delete(first);

  const page = setup.open();
  const doc = page.document;
  const status = () => byId(doc, "relay-status").textContent;
  const field = () => byId(doc, "relay-text");

  // The reader of a Claude archive offers to answer, at the end of the conversation's column;
  // nothing opens before a message is sent.
  const form = byId(doc, "relay");
  await until(() => !form.hidden, "relay offered");
  const root = doc.getElementById("reader-content").shadowRoot;
  assert.equal(form.parentElement, root.querySelector(".thread"), "in the column, after its messages");
  assert.ok(root.querySelector("style.relay"), "with its styles inside the reader");
  assert.equal(field().placeholder, "Répondre à Claude…");
  assert.equal(windows.length, 0);

  // Optional: folded to a button by default; opened, it stays so next time; Escape folds it back.
  const open = byId(doc, "relay-open");
  assert.ok(form.classList.contains("collapsed"), "folded by default");
  assert.equal(open.textContent, "Répondre à Claude");
  assert.equal(open.getAttribute("aria-expanded"), "false");
  open.click();
  assert.ok(!form.classList.contains("collapsed"));
  assert.equal(open.getAttribute("aria-expanded"), "true");
  assert.equal(page.localStorage.getItem("archivist.relay.open"), "true");
  field().dispatchEvent(new page.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  assert.ok(form.classList.contains("collapsed"), "Escape in the empty field folds it");
  assert.equal(page.localStorage.getItem("archivist.relay.open"), "false");
  open.click();
  byId(doc, "relay-close").click();
  assert.ok(form.classList.contains("collapsed"), "« Réduire » folds it");
  open.click();

  // Sent: the question joins the thread at once, and the reply grows under it as the site writes it.
  const replies = [];
  new page.MutationObserver(() => {
    const reply = root.querySelector(".message.live.assistant section");
    if (reply) replies.push(reply.innerHTML);
  }).observe(root, { childList: true, characterData: true, subtree: true });
  field().value = "Propose des titres\npour le manifeste";
  press(page, field());
  assert.equal(field().value, "", "taken from the field");
  const asked = root.querySelector(".message.live.user");
  assert.equal(asked.querySelector("section").textContent, "Propose des titres\npour le manifeste");
  assert.equal(asked.querySelector("header span").textContent, "№ 3");
  assert.equal(asked.previousElementSibling, root.querySelectorAll("article.message:not(.live)")[1], "after the archived messages");
  assert.equal(root.querySelector(".message.live.assistant header strong").textContent, "Claude");
  await until(() => windows.length === 1, "window opened");
  // Folded while the reply comes: the button says how it is going.
  byId(doc, "relay-close").click();
  await until(() => /écrit/.test(open.textContent), () => "button says: " + open.textContent);
  open.click();
  await until(() => /Réponse ajoutée/.test(status()), () => "answered: " + status());
  assert.equal(open.textContent, "Répondre à Claude");
  assert.deepEqual(tabs.get(windows[0].tab).pasted, ["Propose des titres\npour le manifeste"]);
  const partial = replies.filter(html => /^<p>Voici trois.*<\/p>$/.test(html) && !html.includes("manifeste"));
  assert.ok(partial.length, "the reply was shown as it came, formatted: " + replies);

  // Archived: the saved messages take the place of the turn under way, and the field stays below them.
  await until(() => root.querySelectorAll("main article").length === 4, () => "reader: " + root.querySelectorAll("main article").length);
  assert.match(root.querySelectorAll("main article")[3].textContent, /trois idées de titres/);
  const updated = (await setup.toWorker({ type: "ARCHIVIST_LIBRARY_READ", key: "claude:relay-1" })).archive;
  assert.deepEqual(updated.messages.map(message => message.text), ["Bonjour", "Salut, que puis-je faire ?", "Propose des titres\npour le manifeste", "Voici trois idées de titres pour ton manifeste."]);
  assert.ok(!replies.some(text => /Opus|Share/.test(text)), "never the model picker or the header: " + replies);
  assert.equal(root.querySelectorAll(".message.live").length, 0);
  assert.equal(form.parentElement, root.querySelector(".thread"));
  assert.equal(windows[0].open, true);
  assert.equal(byId(doc, "relay-send").disabled, false);

  // Closed with the reader.
  doc.getElementById("back").click();
  await until(() => !windows[0].open, "window closed with the reader");
  assert.equal(form.hidden, true);
});

test("a new conversation starts from the archives page, is archived with its first reply, and goes on in the reader", async t => {
  const setup = setUp(t, { turns: [], reply: "Bonne idée : commençons par le plan.", address: "?tag=" + encodeURIComponent("idées") });
  const { tabs, windows, toWorker } = setup;
  const page = setup.open();
  const doc = page.document;
  const status = () => byId(doc, "relay-status").textContent;
  const field = () => byId(doc, "relay-text");
  await until(() => !doc.getElementById("list-view").hidden, "list shown");

  // Started from a list filtered by a tag: the conversation will carry it.
  doc.getElementById("new-conversation").click();
  assert.equal(page.location.search, "?new=claude&tag=id%C3%A9es");
  await until(() => doc.getElementById("reader-content").shadowRoot?.querySelector("main.composing"), "composer shown");
  const root = doc.getElementById("reader-content").shadowRoot;
  assert.equal(doc.getElementById("list-view").hidden, true);
  assert.equal(root.querySelector(".heading h1").textContent, "Nouvelle conversation avec Claude");
  assert.match(root.querySelector(".heading p").textContent, /avec le tag #idées\.$/);
  assert.equal(byId(doc, "relay").hidden, false);
  assert.equal(byId(doc, "relay").parentElement, root.querySelector(".thread"));
  assert.equal(field().placeholder, "Écrire à Claude…");
  assert.ok(!byId(doc, "relay").classList.contains("collapsed"), "a new conversation opens with its field");
  assert.equal(windows.length, 0);

  field().value = "Aide-moi à écrire un article";
  press(page, field());
  assert.equal(root.querySelector(".message.live.user header span").textContent, "№ 1", "the first message, under the heading");
  await until(() => windows.length === 1, "window opened");
  assert.equal(windows[0].url, "https://claude.ai/new");
  await until(() => /Conversation archivée/.test(status()), () => "archived: " + status());
  assert.deepEqual(tabs.get(windows[0].tab).pasted, ["Aide-moi à écrire un article"]);

  // Now an archive like the others: its reader, its tag, and the same window for what follows.
  assert.equal(page.location.search, "?key=claude%3Anew-1");
  await until(() => !root.querySelector("main.composing") && root.querySelectorAll("main article").length === 2, "reader shows the first turn");
  const stored = (await toWorker({ type: "ARCHIVIST_LIBRARY_READ", key: "claude:new-1" })).archive;
  assert.deepEqual(stored.tags, ["idées"]);
  assert.equal(stored.conversation.url, "https://claude.ai/chat/new-1");
  assert.equal(field().placeholder, "Répondre à Claude…");
  assert.ok(!byId(doc, "relay").classList.contains("collapsed"), "still open once archived: the talk goes on");

  field().value = "Continue";
  press(page, field());
  await until(() => /Réponse ajoutée/.test(status()), () => "second answer: " + status());
  assert.equal(windows.length, 1, "the same window");
  await until(() => root.querySelectorAll("main article").length === 4, "four messages");
});

test("« Répondre » says why a message could not go, keeps it, and offers to show the conversation", async t => {
  const factory = new IDBFactory();
  const worker = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => worker.close());
  const listeners = [];
  Object.assign(worker, { indexedDB: factory, IDBKeyRange, AbortSignal, structuredClone });
  worker.chrome = { runtime: { id: "archivist", onMessage: { addListener(fn) { listeners.push(fn); } } } };
  worker.eval(bundles["background/service-worker"]);
  const archive = {
    schemaVersion: "1.0.0", provider: "claude", key: "claude:relay-2", createdAt: "2026-12-18T10:00:00.000Z", updatedAt: "2026-12-18T10:00:00.000Z", revisions: [],
    conversation: { title: "Sans composer", url: "https://claude.ai/chat/relay-2", exportedAt: "2026-12-18T10:00:00.000Z" },
    messages: [{ id: "u1", index: 0, role: "user", text: "Bonjour", markdown: "Bonjour", html: "<p>Bonjour</p>", sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] },
      { id: "a1", index: 1, role: "assistant", text: "Salut", markdown: "Salut", html: "<p>Salut</p>", sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] }],
    sources: [], attachments: [], artifacts: [],
    diagnostics: { status: "complete", provider: "claude", messageCount: 2, sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: [] }
  };
  const saved = await new Promise(resolve => { for (const fn of listeners) if (fn({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] }, { id: "archivist", origin: "https://claude.ai" }, resolve) === true) return; });
  assert.equal(saved.error, undefined);

  // The site's page without a composer: signed out, or changed.
  let tab;
  const page = new JSDOM(readFileSync("src/library/library.html"), { url: "https://archivist.test/src/library/library.html?key=claude%3Arelay-2", runScripts: "outside-only", pretendToBeVisual: true }).window;
  t.after(() => { page.close(); tab?.window.close(); });
  Object.assign(page, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File });
  const shown = [];
  page.chrome = {
    runtime: { id: "archivist" },
    windows: {
      create: async ({ url }) => {
        const window = new JSDOM(`<main><div data-testid="user-message"><p data-testid="message-content">Bonjour</p></div><div data-testid="assistant-message"><p data-testid="message-content">Salut</p></div></main>`, { url, runScripts: "outside-only" }).window;
        Object.assign(window, { Blob, TextEncoder, AbortSignal });
        tab = { window };
        window.chrome = { runtime: { onMessage: { addListener(fn) { tab.listener = fn; } }, sendMessage: async () => ({ archived: true, unarchived: 0 }) } };
        window.eval(bundles["content/content-script"]);
        return { id: 7, tabs: [{ id: 1 }] };
      },
      update: async (id, change) => { shown.push([id, change]); },
      remove: async () => {}
    },
    tabs: {
      get: async id => ({ id }),
      sendMessage: (id, message) => new Promise(resolve => tab.listener(message, {}, resolve))
    }
  };
  const schedule = page.setTimeout.bind(page);
  page.setTimeout = (fn, delay) => schedule(fn, (delay ?? 0) / 20);
  page.eval(bundles["library/library"]);
  const doc = page.document;
  const until = async (check, label) => {
    const deadline = Date.now() + 10000;
    while (!check()) {
      assert.ok(Date.now() < deadline, typeof label === "function" ? label() : label);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  await until(() => !byId(doc, "relay").hidden, "relay offered");
  byId(doc, "relay-text").value = "Encore une question";
  byId(doc, "relay-send").click();
  await until(() => /^Échec/.test(byId(doc, "relay-status").textContent), () => "failed: " + byId(doc, "relay-status").textContent);
  assert.match(byId(doc, "relay-status").textContent, /Zone de saisie introuvable/);
  assert.equal(byId(doc, "relay-text").value, "Encore une question", "kept to send again");
  assert.equal(doc.getElementById("reader-content").shadowRoot.querySelectorAll(".message.live").length, 0, "nothing sent: the turn is taken back");
  assert.equal(byId(doc, "relay-show").hidden, false);
  byId(doc, "relay-show").click();
  await until(() => shown.length === 1, "window shown");
  assert.equal(JSON.stringify(shown[0]), JSON.stringify([7, { focused: true, state: "normal" }]));
});
