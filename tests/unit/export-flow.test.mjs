import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { JSDOM } from "jsdom";
import { build } from "vite";

let scripts;
before(async () => {
  const result = await build({ logLevel: "silent", build: { write: false } });
  scripts = new Map(result.output.map(entry => [entry.fileName, entry.code]));
});

test("popup exports distinct turns and the selected resources in a readable ZIP", async t => {
  const tab = new JSDOM(readFileSync("tests/fixtures/claude-repeated.html"), {
    url: "https://claude.ai/chat/test", runScripts: "outside-only"
  }).window;
  const popup = new JSDOM(readFileSync("src/popup/popup.html"), {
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
  const result = await send({ type: "ARCHIVIST_EXPORT", options: { ...options, mode: "complete" } });
  assert.equal(result.error, undefined);
  const archive = JSON.parse(await file.text());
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
    const popup = new JSDOM(readFileSync("src/popup/popup.html"), { runScripts: "outside-only" }).window;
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
  const again = openPopup();
  t.after(() => again.close());
  await waitForIdle(again.document.getElementById("export"));
  assert.equal(again.document.getElementById("coverage").hidden, false);
  assert.equal(downloads, 1);
});
