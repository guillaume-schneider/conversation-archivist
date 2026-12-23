import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { JSDOM } from "jsdom";
import { bundleCode } from "./bundle.mjs";

let scripts;
before(async () => {
  // The extension's pages load shared chunks as modules; JSDOM runs classic scripts, so
  // each entry is bundled on its own here, as the production build does for the content script.
  const entries = {
    "assets/popup.js": "src/views/popup/popup.ts",
    "assets/library.js": "src/views/library/library.ts",
    "assets/service-worker.js": "src/background/service-worker.ts",
    "assets/content-script.js": "src/capture/content-script.ts"
  };
  scripts = new Map(await Promise.all(Object.entries(entries).map(async ([name, input]) => [name, await bundleCode(input, "iife")])));
});

test("popup exports distinct turns and the selected resources in a readable ZIP", async t => {
  const tab = new JSDOM(readFileSync("tests/fixtures/claude-repeated.html"), {
    url: "https://claude.ai/chat/test", runScripts: "outside-only"
  }).window;
  const popup = new JSDOM(readFileSync("src/views/popup/popup.html"), {
    runScripts: "outside-only"
  }).window;
  t.after(() => { popup.close(); tab.close(); });

  // Bridge the two extension contexts and capture exactly the blob handed to the browser.
  let listener;
  tab.chrome = { runtime: { onMessage: { addListener(fn) {
    assert.equal(listener, undefined, "content listener registered twice");
    listener = fn;
  } } } };
  let onActivated;
  let onUpdated;
  let activeTab = { id: 1, windowId: 7, url: tab.location.href };
  let injections = 0;
  popup.chrome = {
    runtime: { getManifest: () => JSON.parse(readFileSync("manifest.json", "utf8")) },
    tabs: {
      query: async () => [activeTab],
      onActivated: { addListener(fn) { onActivated = fn; } },
      onUpdated: { addListener(fn) { onUpdated = fn; } },
      sendMessage: async (id, message) => {
        assert.equal(id, activeTab.id);
        if (!listener) throw new Error("Could not establish connection. Receiving end does not exist.");
        return new Promise(resolve => listener(message, {}, resolve));
      }
    },
    scripting: { async executeScript({ target, files }) {
      assert.equal(target.tabId, 1);
      assert.equal(files[0], "assets/content-script.js");
      injections++;
      tab.eval(scripts.get(files[0]));
    } }
  };
  Object.assign(tab, { Blob, TextEncoder });
  const blobs = new Map();
  const downloads = [];
  tab.URL.createObjectURL = blob => {
    const url = "blob:test-" + blobs.size;
    blobs.set(url, blob);
    return url;
  };
  tab.HTMLAnchorElement.prototype.click = function () {
    downloads.push({ name: this.download, blob: blobs.get(this.href) });
  };
  tab.scrollTo = () => {};
  popup.eval(scripts.get("assets/popup.js"));
  const doc = popup.document;
  const button = doc.getElementById("export");
  await waitForIdle(button);
  assert.equal(injections, 1, "already-open conversation recovered");
  tab.eval(scripts.get("assets/content-script.js")); // Declarative injection can arrive after recovery.
  assert.equal(doc.getElementById("messages").textContent, "3");
  assert.deepEqual([...doc.querySelectorAll("[name=format]:checked")].map(el => el.value), ["zip"]);
  const zip = doc.querySelector("[value=zip]");
  assert.equal(button.textContent, "Exporter en ZIP");
  zip.click();
  assert.equal(button.disabled, true);
  assert.equal(doc.getElementById("format-summary").textContent, "Aucun format");
  const markdown = doc.querySelector("[value=markdown]");
  markdown.click();
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, "Exporter en Markdown");
  zip.click();
  assert.equal(button.textContent, "Exporter · 2 formats");
  markdown.click();

  for (const [images, files] of [[true, true], [true, false], [false, true], [false, false]]) {
    const mode = images && files ? "complete" : "fast";
    doc.querySelector(`[name=mode][value=${mode}]`).checked = true;
    doc.getElementById("images").checked = images;
    doc.getElementById("attachments").checked = files;
    button.click();
    await waitForIdle(button);
    const feedback = doc.getElementById("warnings").textContent;
    assert.match(feedback, /Téléchargement lancé/);
    assert.match(feedback, /historique non vérifié/);
    assert.equal(downloads.length, 1);
    const { name, blob } = downloads.pop();
    assert.match(name, /\.zip$/);
    const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    const root = name.slice(0, -4);
    const read = path => strFromU8(entries[root + "/" + path]);
    const archive = JSON.parse(read("conversation.json"));
    assert.deepEqual(archive.messages.map(m => [m.index, m.role, m.text]), [
      [0, "user", "Continue"], [1, "assistant", "Voici les documents."], [2, "user", "Continue"]
    ]);
    assert.equal(new Set(archive.messages.map(m => m.id)).size, 3);
    for (const m of archive.messages) assert.equal(read("raw/messages/" + m.id + ".html"), m.rawHtml);
    assert.deepEqual(archive.attachments.map(a => a.filename), [
      ...(images ? ["image.png"] : []), ...(files ? ["document.pdf"] : [])
    ]);
    assert.deepEqual(archive.messages[1].attachmentRefs, archive.attachments.map(a => a.id));
    const report = JSON.parse(read("extraction-report.json"));
    assert.deepEqual(report, archive.diagnostics);
    assert.equal(doc.getElementById("coverage").hidden, false);
    assert.equal(doc.getElementById("first-message").textContent, "Continue");
    assert.equal(doc.getElementById("last-message").textContent, "Continue");
    assert.equal(doc.getElementById("stop-reason").textContent, report.coverage.reason);
    assert.equal(report.status, "partial");
    assert.equal(report.messageCount, 3);
    assert.equal(report.warnings[0].code, mode === "fast" ? "LOADED_MESSAGES_ONLY" : "FULL_HISTORY_UNCONFIRMED");
    assert.match(read("conversation.md"), /### 3\. user/);
    assert.match(read("conversation.html"), /Voici les documents/);
  }

  activeTab = { id: 2, windowId: 7, url: "chrome://newtab/" };
  onActivated({ tabId: 2, windowId: 7 });
  await waitForIdle(doc.getElementById("analyze"));
  assert.equal(button.disabled, true);
  assert.equal(injections, 1);
  activeTab.url = tab.location.href;
  onUpdated(2, { status: "complete" });
  await waitForIdle(button);
  assert.equal(doc.getElementById("provider").textContent, "Claude");
});

async function waitForIdle(button) {
  const deadline = Date.now() + 5000;
  while (button.disabled) {
    assert.ok(Date.now() < deadline, "Popup still busy");
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

test("Gemini complete export retains virtualized turns across delayed history loads", async t => {
  const tab = new JSDOM('<infinite-scroller class="chat-history"></infinite-scroller>', {
    url: "https://gemini.google.com/app/test", runScripts: "outside-only"
  }).window;
  t.after(() => tab.close());
  const panel = tab.document.querySelector("infinite-scroller");
  let firstLoaded = 3;
  let loading = false;
  const last = 6;
  const height = 100;
  Object.defineProperties(panel, {
    clientHeight: { value: height * 2 },
    scrollHeight: { get: () => (last - firstLoaded + 1) * height }
  });
  function render() {
    const first = firstLoaded + Math.floor(panel.scrollTop / height);
    panel.innerHTML = [first, first + 1].map(n => `
      <div class="conversation-container" id="turn-${n}">
        <user-query><p class="query-text">Continue</p></user-query>
        <model-response><message-content>Réponse ${n}</message-content>
          <a download="doc-${n}.pdf" href="/doc-${n}.pdf">Fichier</a>
        </model-response>
      </div>`).join("");
  }
  panel.scrollTo = ({ top }) => {
    panel.scrollTop = Math.max(0, Math.min(top, panel.scrollHeight - panel.clientHeight));
    render();
    if (panel.scrollTop === 0 && firstLoaded > 1 && !loading) {
      loading = true;
      tab.setTimeout(() => {
        firstLoaded--;
        panel.scrollTop += height;
        loading = false;
        render();
      }, 1200);
    }
  };
  // Keep the relative delay between scrolling and paging without real-time multi-second waits.
  const schedule = tab.setTimeout.bind(tab);
  tab.setTimeout = (fn, delay) => schedule(fn, delay / 10);
  panel.scrollTo({ top: panel.scrollHeight });
  let listener;
  let file;
  Object.assign(tab, { Blob, TextEncoder });
  tab.chrome = { runtime: { onMessage: { addListener(fn) { listener = fn; } } } };
  tab.URL.createObjectURL = blob => { file = blob; return "blob:test"; };
  tab.HTMLAnchorElement.prototype.click = () => {};
  tab.eval(scripts.get("assets/content-script.js"));
  const send = request => new Promise(resolve => listener(request, {}, resolve));
  assert.equal((await send({ type: "ARCHIVIST_ANALYZE" })).messageCount, 4);
  const options = { formats: ["json"], includeAttachments: true, mode: "fast" };
  assert.equal((await send({ type: "ARCHIVIST_EXPORT", options })).messageCount, 4);
  const result = await send({ type: "ARCHIVIST_EXPORT", options: { ...options, formats: ["zip"], mode: "complete" } });
  assert.equal(result.error, undefined);
  const readArchive = async result => {
    const entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
    return JSON.parse(strFromU8(entries[result.fileNames[0].slice(0, -4) + "/conversation.json"]));
  };
  const archive = await readArchive(result);
  assert.equal(result.messageCount, 12);
  for (let n = 1; n <= last; n++) {
    const [user, reply] = archive.messages.slice(2 * (n - 1));
    assert.equal(user.text, "Continue");
    assert.equal(reply.text, "Réponse " + n);
    assert.equal(archive.attachments[n - 1].messageId, reply.id);
  }
  assert.equal(panel.scrollTop, panel.scrollHeight - panel.clientHeight);
  assert.equal((await send({ type: "ARCHIVIST_ANALYZE" })).messageCount, 4);
  assert.match(result.coverage.reason, /huit secondes/);
  assert.equal(result.coverage.last, "Réponse 6");

  // Start another export, close its popup, and stop it from a new popup while older pages are pending.
  firstLoaded = 3;
  loading = true;
  panel.scrollTo({ top: panel.scrollHeight });
  let downloads = 0;
  tab.HTMLAnchorElement.prototype.click = () => { downloads++; };
  function openPopup() {
    const popup = new JSDOM(readFileSync("src/views/popup/popup.html"), { runScripts: "outside-only" }).window;
    popup.chrome = {
      runtime: { getManifest: () => JSON.parse(readFileSync("manifest.json", "utf8")) },
      tabs: {
        onActivated: { addListener() {} }, onUpdated: { addListener() {} },
        query: async () => [{ id: 1, windowId: 7, url: tab.location.href }],
        sendMessage: (_, message) => send(message)
      }
    };
    popup.eval(scripts.get("assets/popup.js"));
    return popup;
  }
  const firstPopup = openPopup();
  await waitForIdle(firstPopup.document.getElementById("export"));
  firstPopup.document.getElementById("export").click();
  const startDeadline = Date.now() + 2000;
  while (true) {
    const state = await send({ type: "ARCHIVIST_STATUS" });
    if (state?.phase === "collecting" && state.count > 4) break;
    assert.ok(Date.now() < startDeadline, "new export did not collect older messages");
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  firstPopup.close();
  const reopened = openPopup();
  t.after(() => reopened.close());
  const stop = reopened.document.getElementById("stop");
  const until = Date.now() + 2000;
  while (stop.hidden || stop.disabled) {
    assert.ok(Date.now() < until, "reopened popup did not reconnect to collection");
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  const count = Number(reopened.document.getElementById("messages").textContent);
  assert.ok(count > 4 && count < 12);
  stop.click();
  await waitForIdle(reopened.document.getElementById("export"));
  assert.equal(downloads, 1);
  const stopped = await send({ type: "ARCHIVIST_STATUS" });
  assert.equal(stopped.phase, "done");
  assert.ok(stopped.result.messageCount >= count && stopped.result.messageCount < 12);
  assert.match(reopened.document.getElementById("stop-reason").textContent, /votre demande/);
  assert.equal(stopped.result.coverage.last, "Réponse 6");
  const partial = await readArchive(stopped.result);
  assert.equal(partial.messages.length, stopped.result.messageCount);
  assert.ok(partial.diagnostics.warnings.some(item => item.code === "STOPPED_BY_USER"));
  const expected = [];
  for (let n = last - partial.messages.length / 2 + 1; n <= last; n++) {
    expected.push("Continue", "Réponse " + n);
  }
  assert.deepEqual(partial.messages.map(m => m.text), expected);
  const again = openPopup();
  t.after(() => again.close());
  await waitForIdle(again.document.getElementById("export"));
  assert.equal(again.document.getElementById("coverage").hidden, false);
  assert.equal(downloads, 1);
});

function exportTab(t, url, markup) {
  const tab = new JSDOM(markup, { url, runScripts: "outside-only" }).window;
  t.after(() => tab.close());
  let listener;
  let file;
  Object.assign(tab, { Blob, TextEncoder, AbortSignal });
  tab.chrome = { runtime: { onMessage: { addListener(fn) { listener = fn; } } } };
  tab.URL.createObjectURL = blob => { file = blob; return "blob:test"; };
  tab.HTMLAnchorElement.prototype.click = () => {};
  tab.eval(scripts.get("assets/content-script.js"));
  const send = request => new Promise(resolve => listener(request, {}, resolve));
  async function zip(options) {
    tab.chrome.runtime.sendMessage ??= async () => ({ order: null });
    const result = await send({ type: "ARCHIVIST_EXPORT", options: { formats: ["zip"], ...options } });
    assert.equal(result.error, undefined);
    const entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
    const root = result.fileNames[0].slice(0, -4);
    return path => strFromU8(entries[root + "/" + path]);
  }
  return { tab, zip, send };
}

test("a direct ChatGPT download applies the automatic check before including files", async t => {
  const turns = ["last", "foreign", "first"].map(id =>
    `<article data-message-id="${id}" data-message-author-role="user">${id}${id === "foreign" ? '<img src="/foreign.png">' : ""}</article>`);
  const { tab, zip } = exportTab(t, "https://chatgpt.com/c/checked", "<main>" + turns.join("") + "</main>");
  tab.chrome.runtime.sendMessage = async request => {
    assert.equal(request.type, "ARCHIVIST_LIBRARY_VERIFY");
    assert.equal(request.key, "chatgpt:checked");
    return { order: ["chatgpt-first", "chatgpt-last"] };
  };
  const read = await zip({ mode: "fast", includeImages: true });
  const a = JSON.parse(read("conversation.json"));
  assert.deepEqual(a.messages.map(m => [m.index, m.text]), [[0, "first"], [1, "last"]]);
  assert.deepEqual(a.attachments, []);
});

test("offline ZIP stores accessible files once and reports unavailable links", async t => {
  const { tab, zip } = exportTab(t, "https://claude.ai/chat/test", `
    <div data-testid="user-message">Documents
      <img src="/photo.png"><img src="/photo.png">
      <a download href="/read.pdf">Lire</a><a download href="/missing.pdf">Absent</a>
    </div>`);
  const requests = [];
  tab.fetch = async url => {
    requests.push(url);
    if (url.endsWith("missing.pdf")) return new Response("denied", { status: 403 });
    return new Response("contents", { headers: { "content-type": url.endsWith("png") ? "image/png" : "application/pdf" } });
  };
  const options = { mode: "fast", includeImages: true, includeAttachments: true };
  await zip(options);
  assert.equal(requests.length, 0);
  const read = await zip({ ...options, includeFilesOffline: true });
  assert.equal(requests.length, 3);
  const [image, copy, pdf, missing] = JSON.parse(read("attachments.json"));
  assert.equal(image.localPath, copy.localPath);
  assert.equal(read(image.localPath), "contents");
  assert.equal(read(pdf.localPath), "contents");
  assert.equal(missing.status, "failed");
  const html = read("conversation.html");
  const viewer = new JSDOM(html, { runScripts: "dangerously" }).window;
  t.after(() => viewer.close());
  const search = viewer.document.querySelector("input[type=search]");
  search.value = "documents";
  search.dispatchEvent(new viewer.Event("input"));
  assert.equal(viewer.document.querySelector("output").textContent, "1 / 1");
  assert.ok(viewer.document.querySelector("article.selected"));
  search.value = "absent du fil";
  search.dispatchEvent(new viewer.Event("input"));
  assert.equal(viewer.document.querySelector("output").textContent, "Aucun résultat");
  assert.ok(html.includes('src="' + image.localPath + '"'));
  assert.ok(html.includes('href="' + pdf.localPath + '"'));
  assert.match(html, /En ligne uniquement/);
  assert.match(read("extraction-report.md"), /missing.pdf/);
});

test("ChatGPT ZIP reads only the visible conversation and rejects ambiguous timelines", async t => {
  const panel = text => `<section data-app-action-timeline-scroll><div data-chatgpt-search-unit-key="q:0:user">${text}</div></section>`;
  const { tab, zip, send } = exportTab(t, "https://chatgpt.com/c/current",
    `<main hidden><h1>Old title</h1>${panel("Previous")}</main><main><h1>Current title</h1>${panel("Current")}</main><aside>${panel("Preview")}</aside>`);
  for (const mode of ["fast", "complete"]) {
    const read = await zip({ mode });
    const archive = JSON.parse(read("conversation.json"));
    assert.deepEqual(archive.messages.map(m => m.text), ["Current"]);
    assert.equal(archive.conversation.title, "Current title");
  }
  tab.document.querySelector("main").hidden = false;
  const result = await send({ type: "ARCHIVIST_EXPORT", options: { mode: "fast", formats: ["zip"] } });
  assert.match(result.error, /Plusieurs fils/);
});

test("legacy ChatGPT ZIP excludes messages outside the open conversation", async t => {
  const turn = text => `<article data-message-id="${text}" data-message-author-role="user">${text}</article>`;
  const { zip } = exportTab(t, "https://chatgpt.com/c/current",
    `<main style="display:none">${turn("Previous")}</main><main>${turn("Current")}<aside>${turn("Preview")}</aside></main>`);
  const read = await zip({ mode: "fast" });
  assert.deepEqual(JSON.parse(read("conversation.json")).messages.map(m => m.text), ["Current"]);
});

for (const provider of ["chatgpt.com", "claude.ai"]) {
  test(provider + " ZIP retains every virtualized turn in order", async t => {
    const { tab, zip } = exportTab(t, "https://" + provider + "/chat/test", "<main data-app-action-timeline-scroll></main>");
    const panel = tab.document.querySelector("main");
    const isChat = provider === "chatgpt.com";
    let first = 5;
    const render = () => {
      panel.innerHTML = [first, first + 1].map(n => {
        const role = n % 2 ? "user" : "assistant";
        return isChat
          ? `<div data-turn-key="t${n}"><div data-chatgpt-search-unit-key="t${n}:0:${role}">Message ${n}</div></div>`
          : `<div data-testid="${role}-message" data-message-id="m${n}">Message ${n}</div>`;
      }).join("");
    };
    render();
    const scroller = isChat ? panel : tab.document.documentElement;
    Object.defineProperties(scroller, {
      clientHeight: { value: 250 },
      scrollHeight: { get: () => 1250 + (isChat ? 0 : (5 - first) * 100) }
    });
    panel.scrollTop = 1000;
    (isChat ? panel : tab).scrollTo = ({ top }) => {
      if (top < panel.scrollTop && first > 1) {
        first -= 2;
        tab.setTimeout(render, 80);
      }
      panel.scrollTop = Math.max(0, Math.min(1000, top));
    };
    const read = await zip({ mode: "complete" });
    const archive = JSON.parse(read("conversation.json"));
    assert.deepEqual(archive.messages.map(m => m.text), [1,2,3,4,5,6].map(n => "Message " + n));
    assert.deepEqual(archive.messages.map(m => m.role), ["user", "assistant", "user", "assistant", "user", "assistant"]);
  });
}

test("Gemini offline ZIP embeds delayed Google images even outside message-content", async t => {
  const { tab, zip } = exportTab(t, "https://gemini.google.com/app/images", `
    <infinite-scroller class="chat-history">
      <model-response><message-content>Illustration</message-content><generated-image></generated-image></model-response>
    </infinite-scroller>`);
  const url = "https://lh3.googleusercontent.com/gg/example";
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const worker = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => worker.close());
  let handler;
  worker.chrome = { runtime: { onMessage: { addListener(fn) { handler = fn; } } } };
  worker.AbortSignal = AbortSignal;
  worker.fetch = async (target, options) => {
    assert.equal(target, url + "=s0");
    assert.equal(options.credentials, "include");
    return new Response(Buffer.from(png, "base64"), { headers: { "content-type": "application/octet-stream" } });
  };
  worker.eval(scripts.get("assets/service-worker.js"));
  tab.chrome.runtime.sendMessage = message => new Promise(resolve => handler(message, { origin: tab.location.origin }, resolve));
  tab.fetch = async () => assert.fail("Google images must be read by the service worker");
  const panel = tab.document.querySelector("infinite-scroller");
  let scrolls = 0;
  panel.scrollTo = () => {
    if (++scrolls === 2) panel.querySelector("generated-image").innerHTML = '<img data-src="' + url + '">';
  };
  const schedule = tab.setTimeout.bind(tab);
  tab.setTimeout = (fn, delay) => schedule(fn, delay / 50);
  const read = await zip({ mode: "complete", includeImages: true, includeFilesOffline: true });
  const [image] = JSON.parse(read("attachments.json"));
  assert.equal(image.status, "downloaded");
  assert.equal(image.mimeType, "image/png");
  assert.equal(image.sizeBytes, Buffer.from(png, "base64").length);
  assert.match(read(image.localPath), /PNG/);
  assert.ok(read("conversation.html").includes('<img src="' + image.localPath + '"'));
  const requested = [];
  worker.fetch = async target => {
    requested.push(target);
    return target === url ? new Response(Buffer.from(png, "base64"), { headers: { "content-type": "image/png" } })
      : new Response(null, { status: 404 });
  };
  const preview = await zip({ mode: "fast", includeImages: true, includeFilesOffline: true });
  assert.deepEqual(requested, [url + "=s0", url]);
  assert.equal(JSON.parse(preview("attachments.json"))[0].status, "downloaded");
  worker.fetch = async () => { throw new TypeError("Failed to fetch"); };
  const blocked = await zip({ mode: "fast", includeImages: true, includeFilesOffline: true });
  assert.match(blocked("extraction-report.md"), /Réseau refusé/);
  worker.fetch = async () => new Response(null, { status: 403 });
  const denied = await zip({ mode: "fast", includeImages: true, includeFilesOffline: true });
  assert.match(denied("extraction-report.md"), /Google HTTP 403/);
  Object.defineProperty(tab.document, "hidden", { value: false });
  const imageNode = panel.querySelector("img");
  Object.defineProperties(imageNode, {
    currentSrc: { value: url }, naturalWidth: { value: 120 }, naturalHeight: { value: 90 }
  });
  tab.HTMLCanvasElement.prototype.getContext = () => ({ fillRect() {}, drawImage() {} });
  tab.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  tab.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const send = tab.chrome.runtime.sendMessage;
  tab.chrome.runtime.sendMessage = async request => {
    if (request.type !== "ARCHIVIST_PREVIEW") return send(request);
    assert.equal(request.w, 120);
    assert.equal(request.h, 90);
    return { base64: png, mime: "image/png" };
  };
  const rescued = await zip({ mode: "fast", includeImages: true, includeFilesOffline: true, capturePreviews: true });
  const [backup] = JSON.parse(rescued("attachments.json"));
  assert.match(backup.localPath, /-preview.png$/);
  assert.match(rescued(backup.localPath), /PNG/);
  assert.equal(tab.document.querySelector("dialog"), null);
});
