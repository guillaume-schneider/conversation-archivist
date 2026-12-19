import "fake-indexeddb/auto";
import { answerQuestions } from "./dialogs.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { JSDOM } from "jsdom";
import { build } from "vite";

const bundles = {};
let merge;
before(async () => {
  const bundle = async (input, format) => {
    const result = await build({
      configFile: false, logLevel: "silent",
      build: { write: false, minify: false, rollupOptions: { input, preserveEntrySignatures: "strict", output: { format, inlineDynamicImports: true } } }
    });
    return result.output.find(entry => entry.type === "chunk").code;
  };
  const code = await bundle("src/library/merge.ts", "es");
  merge = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
  for (const name of ["content/content-script", "background/service-worker", "library/library", "popup/popup"]) {
    bundles[name] = await bundle("src/" + name + ".ts", "iife");
  }
});

const now = "2026-12-18T10:00:00.000Z";

function message(id, role, text, extra = {}) {
  return { id, index: 0, role, text, markdown: text, html: "<p>" + text + "</p>", sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [], ...extra };
}

function archive(messages, extra = {}) {
  return {
    schemaVersion: "1.0.0", provider: "gemini",
    conversation: { title: "Test", url: "https://gemini.google.com/app/abc", exportedAt: now },
    messages, sources: [], attachments: [], artifacts: [],
    diagnostics: { status: "partial", provider: "gemini", messageCount: 0, sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: [] },
    ...extra
  };
}

function stored(messages, extra = {}) {
  return { ...archive(messages, extra), key: "gemini:abc", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", revisions: [] };
}

const texts = result => result.archive.messages.map(m => m.text);

test("merge appends new turns after the archived ones they overlap", () => {
  const first = merge.mergeArchive(undefined, archive([message("gemini-user-t1", "user", "Q1"), message("gemini-assistant-t1", "assistant", "R1")]), "gemini:abc", now, false);
  assert.equal(first.added, 2);
  const previous = first.archive;
  const update = merge.mergeArchive(previous, archive([
    message("gemini-assistant-t1", "assistant", "R1"), message("gemini-user-t2", "user", "Q2"), message("gemini-assistant-t2", "assistant", "R2")
  ]), "gemini:abc", now, false);
  assert.deepEqual(texts(update), ["Q1", "R1", "Q2", "R2"]);
  assert.deepEqual(update.archive.messages.map(m => m.index), [0, 1, 2, 3]);
  assert.equal(update.added, 2);
  assert.equal(update.archive.createdAt, previous.createdAt);
  assert.equal(update.archive.revisions.length, 0);
});

test("merge replaces edited replies, keeps their old text, and ignores replies that only grew", () => {
  const previous = stored([message("gemini-user-t1", "user", "Q1"), message("gemini-assistant-t1", "assistant", "Réponse en cours")]);
  const grown = merge.mergeArchive(previous, archive([message("gemini-assistant-t1", "assistant", "Réponse en cours, terminée.")]), "gemini:abc", now, false);
  assert.deepEqual(texts(grown), ["Q1", "Réponse en cours, terminée."]);
  assert.equal(grown.edited, 0);
  const edited = merge.mergeArchive(previous, archive([message("gemini-assistant-t1", "assistant", "Autre brouillon")]), "gemini:abc", now, false);
  assert.deepEqual(texts(edited), ["Q1", "Autre brouillon"]);
  assert.equal(edited.edited, 1);
  assert.deepEqual(edited.archive.revisions.map(r => [r.messageId, r.reason, r.text]), [["gemini-assistant-t1", "edited", "Réponse en cours"]]);
});

test("merge supersedes the old branch when the thread forks", () => {
  const previous = stored(["1", "2", "3", "4"].map((n, i) => message("chatgpt-t" + n, i % 2 ? "assistant" : "user", "M" + n)));
  const result = merge.mergeArchive(previous, archive([
    message("chatgpt-t1", "user", "M1"), message("chatgpt-t2", "assistant", "M2"),
    message("chatgpt-t3b", "user", "M3 modifié"), message("chatgpt-t4b", "assistant", "M4 bis")
  ]), "gemini:abc", now, false);
  assert.deepEqual(texts(result), ["M1", "M2", "M3 modifié", "M4 bis"]);
  assert.equal(result.superseded, 2);
  assert.deepEqual(result.archive.revisions.map(r => [r.text, r.reason]), [["M3", "superseded"], ["M4", "superseded"]]);
  // A capture that stops before the newest archived message drops nothing.
  const partial = merge.mergeArchive(previous, archive([message("chatgpt-t2", "assistant", "M2")]), "gemini:abc", now, false);
  assert.deepEqual(texts(partial), ["M1", "M2", "M3", "M4"]);
});

test("merge refuses a capture sharing nothing with the archive unless it spans the thread", () => {
  const previous = stored([message("gemini-user-t1", "user", "Q1")]);
  const capture = archive([message("gemini-user-t9", "user", "Autre")]);
  assert.equal(merge.mergeArchive(previous, capture, "gemini:abc", now, false), undefined);
  const replaced = merge.mergeArchive(previous, capture, "gemini:abc", now, true);
  assert.deepEqual(texts(replaced), ["Autre"]);
  assert.equal(replaced.superseded, 1);
});

test("merge matches positional ids by content, not position", () => {
  const previous = stored([message("claude-user-0001", "user", "Continue"), message("claude-assistant-0002", "assistant", "Voici la suite.")]);
  const result = merge.mergeArchive(previous, archive([
    message("claude-user-0001", "user", "Continue"), message("claude-assistant-0002", "assistant", "Voici la suite."),
    message("claude-user-0003", "user", "Continue"), message("claude-assistant-0004", "assistant", "Et la fin.")
  ]), "gemini:abc", now, true);
  assert.deepEqual(texts(result), ["Continue", "Voici la suite.", "Continue", "Et la fin."]);
  assert.equal(result.added, 2);
  assert.equal(new Set(result.archive.messages.map(m => m.id)).size, 4);
});

test("merge fetches only new files, renumbers them, retries failures and releases replaced ones", () => {
  const image = (id, messageId, url, status) => ({ id, messageId, originalUrl: url, status, warnings: status === "failed" ? ["ASSET_UNAVAILABLE"] : [] });
  const previous = stored(
    [message("gemini-assistant-t1", "assistant", "Image 1", { attachmentRefs: ["image-0001"] }),
     message("gemini-assistant-t2", "assistant", "Image 2", { attachmentRefs: ["image-0002"] }),
     message("gemini-assistant-t3", "assistant", "Image 3", { attachmentRefs: ["image-0003"] })],
    { attachments: [image("image-0001", "gemini-assistant-t1", "https://x/old1", "downloaded"),
      image("image-0002", "gemini-assistant-t2", "https://x/old2", "failed"),
      image("image-0003", "gemini-assistant-t3", "https://x/old3", "downloaded")] });
  const capture = archive(
    [message("gemini-assistant-t1", "assistant", "Image 1", { attachmentRefs: ["image-0001"] }),
     message("gemini-assistant-t2", "assistant", "Image 2", { attachmentRefs: ["image-0002"] }),
     message("gemini-assistant-t3", "assistant", "Image 3 refaite", { attachmentRefs: ["image-0003"] }),
     message("gemini-assistant-t4", "assistant", "Image 4", { attachmentRefs: ["image-0004"] })],
    { attachments: [image("image-0001", "gemini-assistant-t1", "https://x/new1", "detected"),
      image("image-0002", "gemini-assistant-t2", "https://x/new2", "detected"),
      image("image-0003", "gemini-assistant-t3", "https://x/new3", "detected"),
      image("image-0004", "gemini-assistant-t4", "https://x/new4", "detected")] });
  const result = merge.mergeArchive(previous, capture, "gemini:abc", now, false);
  assert.deepEqual(result.fetch.map(item => [item.id, item.originalUrl]), [
    ["image-0002", "https://x/new2"], ["image-0004", "https://x/new3"], ["image-0005", "https://x/new4"]
  ]);
  assert.deepEqual(result.dropped, ["image-0003"]);
  assert.deepEqual(result.archive.messages.map(m => m.attachmentRefs), [["image-0001"], ["image-0002"], ["image-0004"], ["image-0005"]]);
  assert.equal(result.archive.attachments[0].originalUrl, "https://x/old1");
});

test("conversations are archived, updated in place, and managed from the archives page", async t => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const turn = (n, reply, image) => `
    <div class="conversation-container" id="t${n}">
      <user-query><p class="query-text">Question ${n}</p></user-query>
      <model-response><message-content>${reply}${image ? `<img src="https://lh3.googleusercontent.com/gg/img${n}" alt="Image ${n}">` : ""}</message-content></model-response>
    </div>`;
  const tab = new JSDOM(`<infinite-scroller class="chat-history">${turn(1, "Réponse 1", true)}${turn(2, "Réponse 2")}</infinite-scroller>`, {
    url: "https://gemini.google.com/app/abc123", runScripts: "outside-only"
  }).window;
  const worker = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => { tab.close(); worker.close(); });
  const panel = tab.document.querySelector("infinite-scroller");
  Object.defineProperties(panel, { clientHeight: { value: 100 }, scrollHeight: { value: 400 } });
  panel.scrollTo = ({ top }) => { panel.scrollTop = Math.max(0, Math.min(top, 300)); };
  const schedule = tab.setTimeout.bind(tab);
  tab.setTimeout = (fn, delay) => schedule(fn, delay / 100);

  // Service worker with the extension's IndexedDB; Google answers with a PNG.
  const listeners = [];
  let imageRequests = 0;
  Object.assign(worker, { indexedDB, IDBKeyRange, AbortSignal, structuredClone });
  worker.chrome = { runtime: { id: "archivist", onMessage: { addListener(fn) { listeners.push(fn); } } } };
  worker.fetch = async () => {
    imageRequests++;
    return new Response(png, { headers: { "content-type": "image/png" } });
  };
  worker.eval(bundles["background/service-worker"]);
  const toWorker = (message, origin = "https://gemini.google.com") => new Promise(resolve => {
    for (const listener of listeners) if (listener(message, { id: "archivist", origin }, resolve) === true) return;
    resolve(undefined);
  });

  let listener;
  Object.assign(tab, { Blob, TextEncoder, AbortSignal });
  tab.chrome = { runtime: { onMessage: { addListener(fn) { listener = fn; } }, sendMessage: message => toWorker(message) } };
  tab.eval(bundles["content/content-script"]);
  const send = request => new Promise(resolve => listener(request, {}, resolve));
  const options = { destination: "library", formats: [], includeImages: true, includeAttachments: true, includeSources: true, includeArtifacts: true };

  assert.equal((await send({ type: "ARCHIVIST_ANALYZE" })).conversationKey, "gemini:abc123");
  const first = await send({ type: "ARCHIVIST_EXPORT", options: { ...options, mode: "fast" } });
  assert.equal(first.error, undefined);
  assert.equal(first.library.created, true);
  assert.equal(first.library.summary.messageCount, 4);
  assert.equal(first.library.summary.imageCount, 1);
  assert.equal(first.library.imagesSaved, 1);
  assert.equal(first.library.filesSaved, 0);
  assert.equal(imageRequests, 1);

  // The conversation goes on; Gemini also signs its image addresses anew on each visit.
  panel.innerHTML = turn(1, "Réponse 1", true).replace("/img1", "/img1-resigned") + turn(2, "Réponse 2") + turn(3, "Réponse 3", true);
  const update = await send({ type: "ARCHIVIST_EXPORT", options: { ...options, mode: "complete" } });
  assert.equal(update.error, undefined);
  assert.equal(update.library.created, false);
  assert.equal(update.library.added, 2);
  assert.equal(update.library.summary.messageCount, 6);
  assert.equal(update.library.summary.imageCount, 2);
  assert.equal(imageRequests, 2, "only the new image is downloaded");
  assert.match(update.coverage.reason, /Raccordé/);
  const again = await send({ type: "ARCHIVIST_EXPORT", options: { ...options, mode: "complete" } });
  assert.equal(again.library.added + again.library.edited + again.library.superseded, 0);

  // The popup tells an archived conversation apart and updates it.
  const popup = new JSDOM(readFileSync("src/popup/popup.html"), { runScripts: "outside-only" }).window;
  t.after(() => popup.close());
  Object.assign(popup, { indexedDB, IDBKeyRange });
  popup.chrome = {
    runtime: { getManifest: () => JSON.parse(readFileSync("manifest.json", "utf8")) },
    tabs: {
      onActivated: { addListener() {} }, onUpdated: { addListener() {} },
      query: async () => [{ id: 1, windowId: 1, url: tab.location.href }],
      sendMessage: (_, message) => send(message)
    }
  };
  popup.eval(bundles["popup/popup"]);
  const archiveButton = popup.document.getElementById("archive");
  const idle = async () => {
    const deadline = Date.now() + 3000;
    while (archiveButton.disabled) {
      assert.ok(Date.now() < deadline, "popup busy");
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  await idle();
  assert.match(popup.document.getElementById("archive-status").textContent, /^Archivée · 6 messages · /);
  assert.equal(archiveButton.textContent, "Mettre à jour l’archive");
  panel.insertAdjacentHTML("beforeend", turn(4, "Réponse 4"));
  archiveButton.click();
  await idle();
  assert.match(popup.document.getElementById("warnings").textContent, /Archive mise à jour : 2 nouveaux messages\./);
  assert.match(popup.document.getElementById("archive-status").textContent, /^Archivée · 8 messages · /);

  // Each site only reaches its own archives.
  assert.match((await toWorker({ type: "ARCHIVIST_LIBRARY_READ", key: "gemini:abc123" }, "https://claude.ai")).error, /refusée/);

  // The archives page lists, shows, exports and deletes it.
  const page = new JSDOM(readFileSync("src/library/library.html"), { url: "https://archivist.test/src/library/library.html", runScripts: "outside-only" }).window;
  t.after(() => page.close());
  const downloads = [];
  const blobs = new Map();
  Object.assign(page, { indexedDB, IDBKeyRange, structuredClone, Blob, TextEncoder });
  page.URL.createObjectURL = blob => { const url = "blob:" + blobs.size; blobs.set(url, blob); return url; };
  page.URL.revokeObjectURL = () => {};
  page.HTMLAnchorElement.prototype.click = function () { downloads.push({ name: this.download, blob: blobs.get(this.href) }); };
  let confirmed = "";
  answerQuestions(page, question => { confirmed = question; return true; });
  page.eval(bundles["library/library"]);
  const doc = page.document;
  const until = async (check, label) => {
    const deadline = Date.now() + 3000;
    while (!check()) {
      assert.ok(Date.now() < deadline, label);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  await until(() => doc.querySelectorAll(".archive").length === 1, "archive listed");
  const row = doc.querySelector(".archive");
  assert.equal(row.querySelector(".provider").textContent, "Gemini");
  assert.match(row.querySelector(".figures").textContent, /8 messages · 2 images · \d+(,\d)? Ko/);
  assert.match(doc.getElementById("total").textContent, /1 conversation · /);

  row.querySelector(".download").click();
  await until(() => downloads.length === 1, "ZIP exported");
  const { name, blob } = downloads.pop();
  const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const root = name.slice(0, -4);
  const exported = JSON.parse(strFromU8(entries[root + "/conversation.json"]));
  assert.deepEqual(exported.messages.map(m => m.text), [1, 2, 3, 4].flatMap(n => ["Question " + n, "Réponse " + n]));
  const images = exported.attachments.filter(item => item.status === "downloaded");
  assert.equal(images.length, 2);
  for (const item of images) {
    assert.deepEqual(Buffer.from(entries[root + "/" + item.localPath]), png);
    assert.ok(strFromU8(entries[root + "/conversation.html"]).includes('src="' + item.localPath + '"'));
  }

  row.querySelector(".open").click();
  await until(() => doc.getElementById("reader-content").shadowRoot?.querySelector("main"), "reader opened");
  const shown = doc.getElementById("reader-content").shadowRoot;
  assert.equal(shown.querySelectorAll("article.message").length, 8);
  assert.ok([...shown.querySelectorAll("img")].every(img => img.getAttribute("src").startsWith("blob:")));
  assert.equal(doc.getElementById("list-view").hidden, true);
  doc.getElementById("back").click();
  await until(() => !doc.getElementById("list-view").hidden && doc.querySelector(".archive"), "back to list");

  doc.querySelector(".archive .delete").click();
  await until(() => doc.querySelectorAll(".archive").length === 0, "archive deleted");
  assert.match(confirmed, /Supprimer définitivement/);
  assert.equal(doc.getElementById("empty").hidden, false);
  assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_READ", key: "gemini:abc123" })).archive, null);
});

class FakeFile {
  kind = "file";
  data = new Uint8Array();
  constructor(name) { this.name = name; }
  async getFile() { return new File([this.data], this.name); }
  async createWritable() {
    const chunks = [];
    return {
      write: async data => { chunks.push(typeof data === "string" ? Buffer.from(data) : Buffer.from(new Uint8Array(data))); },
      close: async () => { this.data = Buffer.concat(chunks); }
    };
  }
}

class FakeFolder {
  kind = "directory";
  entries = new Map();
  permission = "granted";
  requests = 0;
  constructor(name) { this.name = name; }
  async getDirectoryHandle(name, { create } = {}) { return this.#entry(name, create, FakeFolder); }
  async getFileHandle(name, { create } = {}) { return this.#entry(name, create, FakeFile); }
  async removeEntry(name) { if (!this.entries.delete(name)) throw new DOMException("absent", "NotFoundError"); }
  async *values() { yield* [...this.entries.values()]; }
  async queryPermission() { return this.permission; }
  async requestPermission() { this.requests++; return this.permission = "granted"; }
  #entry(name, create, Kind) {
    let entry = this.entries.get(name);
    if (!entry) {
      if (!create) throw new DOMException("absent", "NotFoundError");
      this.entries.set(name, entry = new Kind(name));
    }
    return entry;
  }
  file(path) { return path.split("/").reduce((dir, name) => dir?.entries.get(name), this); }
}

test("the backup folder mirrors the library, survives a restart and restores it", async t => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const worker = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => worker.close());
  const listeners = [];
  Object.assign(worker, { indexedDB, IDBKeyRange, structuredClone });
  worker.chrome = { runtime: { id: "archivist", onMessage: { addListener(fn) { listeners.push(fn); } } } };
  worker.eval(bundles["background/service-worker"]);
  const toWorker = message => new Promise(resolve => {
    for (const listener of listeners) if (listener(message, { id: "archivist", origin: "https://gemini.google.com" }, resolve) === true) return;
  });
  const image = (id, messageId) => ({ id, messageId, filename: id + ".png", originalUrl: "https://x/" + id, localPath: "assets/" + id + ".png", status: "downloaded", mimeType: "image/png", sizeBytes: png.length, warnings: [] });
  const version = (updatedAt, messages, attachments) => ({
    ...stored(messages, { attachments }), key: "gemini:backup", updatedAt,
    conversation: { title: "Sauvegarde test", url: "https://gemini.google.com/app/backup", exportedAt: updatedAt }
  });
  const save = async (archive, dropped = []) => {
    for (const item of archive.attachments) {
      await toWorker({ type: "ARCHIVIST_LIBRARY_FILE", key: archive.key, id: item.id, mime: "image/png", base64: png.toString("base64") });
    }
    assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped })).error, undefined);
  };
  await save(version("2026-12-18T09:00:00.000Z",
    [message("gemini-user-t1", "user", "Q1"), message("gemini-assistant-t1", "assistant", "R1", { attachmentRefs: ["image-0001"] })],
    [image("image-0001", "gemini-assistant-t1")]));

  const root = new FakeFolder("Archives IA");
  const openPage = factory => {
    const page = new JSDOM(readFileSync("src/library/library.html"), { url: "https://archivist.test/src/library/library.html", runScripts: "outside-only", pretendToBeVisual: true }).window;
    t.after(() => page.close());
    Object.assign(page, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File });
    page.URL.createObjectURL = () => "blob:x";
    page.URL.revokeObjectURL = () => {};
    answerQuestions(page);
    page.showDirectoryPicker = async () => root;
    page.eval(bundles["library/library"]);
    return page;
  };
  const until = async (check, label) => {
    const deadline = Date.now() + 3000;
    while (!check()) {
      assert.ok(Date.now() < deadline, label);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  const page = openPage(indexedDB);
  const doc = page.document;
  const text = id => doc.getElementById(id).textContent;
  await until(() => !doc.getElementById("backup").hidden && text("backup-status"), "backup panel shown");
  assert.match(text("backup-status"), /la supprimer de Chrome les efface/);

  doc.getElementById("backup-choose").click();
  await until(() => /copiée/.test(text("status")), "library copied");
  const [folder] = root.entries.keys();
  assert.match(folder, /^2026-12-01_gemini_sauvegarde-test$/);
  assert.deepEqual(Buffer.from(root.file(folder + "/assets/image-0001.png").data), png);
  assert.match(Buffer.from(root.file(folder + "/conversation.md").data).toString(), /R1/);
  assert.ok(Buffer.from(root.file(folder + "/conversation.html").data).toString().includes('src="assets/image-0001.png"'));
  // The panel is drawn again after the copy's message: wait for it.
  await until(() => /^« Archives IA » : chaque conversation y a son sous-dossier/.test(text("backup-status")), () => "backup status: " + text("backup-status"));
  assert.equal(text("backup-state"), "À jour");

  // An update replaces the image; the folder follows without a click.
  await save(version("2026-12-18T10:00:00.000Z",
    [message("gemini-user-t1", "user", "Q1"), message("gemini-assistant-t1", "assistant", "R1 refaite", { attachmentRefs: ["image-0002"] })],
    [image("image-0002", "gemini-assistant-t1")]), ["image-0001"]);
  doc.dispatchEvent(new page.Event("visibilitychange"));
  await until(() => /R1 refaite/.test(Buffer.from(root.file(folder + "/conversation.md").data).toString()), "update mirrored");
  assert.deepEqual([...root.file(folder + "/assets").entries.keys()], ["image-0002.png"]);

  // After a browser restart Chrome asks again: nothing is written until access is given back.
  root.permission = "prompt";
  await save(version("2026-12-18T11:00:00.000Z",
    [message("gemini-user-t1", "user", "Q1"), message("gemini-assistant-t1", "assistant", "R1 refaite", { attachmentRefs: ["image-0002"] }),
     message("gemini-user-t2", "user", "<b>Q2</b>")],
    [image("image-0002", "gemini-assistant-t1")]));
  doc.dispatchEvent(new page.Event("visibilitychange"));
  await until(() => /demande à nouveau l’accès/.test(text("backup-status")), "disconnected state shown");
  assert.equal(text("backup-state"), "Accès à redonner");
  assert.match(text("backup-status"), /1 modification en attente/);
  assert.equal(root.requests, 0);
  const sync = doc.getElementById("backup-sync");
  assert.equal(sync.textContent, "Redonner l’accès et synchroniser");
  sync.click();
  await until(() => text("backup-state") === "À jour", "reconnected");
  assert.equal(root.requests, 1);
  const json = root.file(folder + "/conversation.json");
  const backup = JSON.parse(Buffer.from(json.data).toString());
  assert.equal(backup.messages.length, 3);

  // The extension is removed and installed again: an empty library restores from the folder.
  backup.messages[2].html = '<p>Q2</p><img src="x" onerror="alert(1)">';
  json.data = Buffer.from(JSON.stringify(backup));
  const { IDBFactory } = await import("fake-indexeddb");
  const fresh = openPage(new IDBFactory());
  const freshDoc = fresh.document;
  await until(() => !freshDoc.getElementById("empty").hidden, "fresh library empty");
  freshDoc.getElementById("backup-choose").click();
  await until(() => /Importer depuis le dossier/.test(freshDoc.getElementById("status").textContent), "folder chosen");
  assert.equal(root.entries.size, 1, "choosing the folder again overwrites nothing");
  freshDoc.getElementById("backup-import").click();
  await until(() => /1 archive restaurée/.test(freshDoc.getElementById("status").textContent), "restored");
  await until(() => freshDoc.querySelector(".archive"), "restored archive listed");
  assert.match(freshDoc.querySelector(".archive .figures").textContent, /^3 messages · 1 image · /);
  freshDoc.querySelector(".archive .open").click();
  await until(() => freshDoc.getElementById("reader-content").shadowRoot?.querySelector("main"), "restored archive readable");
  assert.doesNotMatch(freshDoc.getElementById("reader-content").shadowRoot.innerHTML, /onerror/);

  // Deleting an archive removes its copy too.
  doc.querySelector(".archive .delete").click();
  await until(() => root.entries.size === 0, "copy removed with the archive");
});

test("without folder access, the panel states why and each archive's ZIP restores it", async t => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const { IDBFactory } = await import("fake-indexeddb");
  const until = async (check, label) => {
    const deadline = Date.now() + 3000;
    while (!check()) {
      assert.ok(Date.now() < deadline, label);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  const openPage = (factory, brave) => {
    const page = new JSDOM(readFileSync("src/library/library.html"), { url: "https://archivist.test/src/library/library.html", runScripts: "outside-only", pretendToBeVisual: true }).window;
    t.after(() => page.close());
    const blobs = new Map();
    const downloads = [];
    Object.assign(page, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File, Response, DecompressionStream });
    if (brave) page.navigator.brave = {};
    page.URL.createObjectURL = blob => { const url = "blob:" + blobs.size; blobs.set(url, blob); return url; };
    page.URL.revokeObjectURL = () => {};
    page.HTMLAnchorElement.prototype.click = function () { downloads.push({ name: this.download, blob: blobs.get(this.href) }); };
    page.eval(bundles["library/library"]);
    return { page, doc: page.document, downloads };
  };
  const importFiles = async ({ page, doc }, files) => {
    const input = doc.getElementById("import-file");
    Object.defineProperty(input, "files", { value: files, configurable: true });
    input.dispatchEvent(new page.Event("change"));
  };

  // A library holding one archive with an image, written through the service worker.
  const library = new IDBFactory();
  const worker = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => worker.close());
  const listeners = [];
  Object.assign(worker, { indexedDB: library, IDBKeyRange, structuredClone });
  worker.chrome = { runtime: { id: "archivist", onMessage: { addListener(fn) { listeners.push(fn); } } } };
  worker.eval(bundles["background/service-worker"]);
  const toWorker = message => new Promise(resolve => {
    for (const listener of listeners) if (listener(message, { id: "archivist", origin: "https://gemini.google.com" }, resolve) === true) return;
  });
  await toWorker({ type: "ARCHIVIST_LIBRARY_FILE", key: "gemini:zip", id: "image-0001", mime: "image/png", base64: png.toString("base64") });
  const archive = {
    ...stored([message("gemini-user-t1", "user", "Question"), message("gemini-assistant-t1", "assistant", "Réponse", { attachmentRefs: ["image-0001"] })], {
      attachments: [{ id: "image-0001", messageId: "gemini-assistant-t1", originalUrl: "https://x/1", localPath: "assets/image-0001.png", status: "downloaded", mimeType: "image/png", sizeBytes: png.length, warnings: [] }]
    }),
    key: "gemini:zip"
  };
  assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);

  const source = openPage(library, true);
  const { doc, downloads } = source;
  await until(() => doc.querySelector(".archive") && doc.getElementById("backup").dataset.state, "page ready");
  assert.equal(doc.getElementById("backup").hidden, false);
  assert.equal(doc.getElementById("backup-state").textContent, "Indisponible");
  assert.equal(doc.getElementById("backup-choose").disabled, true);
  assert.match(doc.getElementById("backup-status").textContent, /brave:\/\/flags\/#file-system-access-api/);
  // The masthead says so, and opens the settings where the panel lives.
  const indicator = doc.getElementById("sync-indicator");
  await until(() => indicator.dataset.state === "unsupported", "indicator shown");
  assert.equal(indicator.textContent, "Sauvegarde indisponible");
  assert.equal(indicator.querySelector(".place-icon").dataset.kind, "none");
  // (click() on links is taken over above, to catch downloads.)
  indicator.dispatchEvent(new source.page.MouseEvent("click", { bubbles: true, cancelable: true }));
  await until(() => !doc.getElementById("settings-view").hidden, "settings opened");
  assert.equal(doc.getElementById("list-view").hidden, true);
  assert.match(source.page.location.search, /settings/);
  assert.equal(doc.getElementById("sync-now").disabled, true);
  // The extension ships its Google client ID: people are only asked to sign in, never to set anything up.
  doc.getElementById("change-base").click();
  await until(() => /Se connecter avec votre compte Google/.test(doc.querySelector("#base-gdrive .place-path").textContent), "Drive offered");
  assert.equal(doc.getElementById("base-gdrive").disabled, false);
  assert.doesNotMatch(doc.getElementById("base-dialog").textContent, /Google Cloud|ID client/);
  doc.getElementById("settings-back").dispatchEvent(new source.page.MouseEvent("click", { bubbles: true, cancelable: true }));
  await until(() => !doc.getElementById("list-view").hidden, "back to the list");
  assert.equal(doc.getElementById("settings-view").hidden, true);

  doc.querySelector(".archive .download").click();
  await until(() => downloads.length === 1, "archive ZIP saved");
  const zip = new File([await downloads[0].blob.arrayBuffer()], downloads[0].name);
  const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  const plain = (await import("fflate")).zipSync({ "export/conversation.json": new TextEncoder().encode(JSON.stringify({ messages: [] })) });

  // An empty library (the extension installed again) restores it; a plain export is explained.
  const fresh = openPage(new IDBFactory(), false);
  await until(() => !fresh.doc.getElementById("empty").hidden, "empty library");
  assert.doesNotMatch(fresh.doc.getElementById("backup-status").textContent, /brave/i);
  await importFiles(fresh, [zip, new File([plain], "export-simple.zip")]);
  await until(() => /1 archive restaurée/.test(fresh.doc.getElementById("status").textContent), "restored from ZIP");
  assert.match(fresh.doc.getElementById("status").textContent, /export-simple\.zip : export — export simple, sans suivi/);
  await until(() => fresh.doc.querySelector(".archive"), "restored archive listed");
  assert.match(fresh.doc.querySelector(".archive .figures").textContent, /^2 messages · 1 image · /);
  await importFiles(fresh, [zip]);
  await until(() => /1 archive déjà à jour/.test(fresh.doc.getElementById("status").textContent), "same copy skipped");

  // A ZIP re-made by hand (deflated, inside another folder) restores too.
  const rezipped = (await import("fflate")).zipSync(Object.fromEntries(Object.entries(entries).map(([path, data]) => ["Copie/" + path, data])), { level: 6 });
  const other = openPage(new IDBFactory(), false);
  await until(() => !other.doc.getElementById("empty").hidden, "second empty library");
  await importFiles(other, [new File([rezipped], "copie.zip")]);
  await until(() => other.doc.querySelector(".archive"), "restored from re-made ZIP");
});

test("where folders cannot be picked, the copy goes to Downloads and restores from a picked folder", async t => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const { IDBFactory } = await import("fake-indexeddb");
  const until = async (check, label) => {
    const deadline = Date.now() + 3000;
    while (!check()) {
      assert.ok(Date.now() < deadline, label);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };

  // The browser's downloads: files on disk, and the entries of its download list.
  const disk = new Map();
  const items = new Map();
  const changed = new Set();
  let nextId = 1;
  const downloads = {
    async download({ url, filename, conflictAction, saveAs }) {
      assert.equal(conflictAction, "overwrite");
      assert.equal(saveAs, false);
      const id = nextId++;
      disk.set(filename, Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
      items.set(id, { id, filename, state: "in_progress" });
      setTimeout(() => {
        items.get(id).state = "complete";
        for (const listener of changed) listener({ id, state: { current: "complete" } });
      }, 1);
      return id;
    },
    async search({ id }) { return items.has(id) ? [items.get(id)] : []; },
    async erase({ id }) { items.delete(id); return [id]; },
    async removeFile(id) { disk.delete(items.get(id).filename); },
    onChanged: { addListener: fn => changed.add(fn), removeListener: fn => changed.delete(fn) }
  };

  const library = new IDBFactory();
  const worker = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => worker.close());
  const listeners = [];
  Object.assign(worker, { indexedDB: library, IDBKeyRange, structuredClone });
  worker.chrome = { runtime: { id: "archivist", onMessage: { addListener(fn) { listeners.push(fn); } } } };
  worker.eval(bundles["background/service-worker"]);
  const toWorker = message => new Promise(resolve => {
    for (const listener of listeners) if (listener(message, { id: "archivist", origin: "https://gemini.google.com" }, resolve) === true) return;
  });
  const image = id => ({ id, messageId: "gemini-assistant-t1", originalUrl: "https://x/" + id, localPath: "assets/" + id + ".png", status: "downloaded", mimeType: "image/png", sizeBytes: png.length, warnings: [] });
  const save = async (updatedAt, reply, id, dropped = []) => {
    await toWorker({ type: "ARCHIVIST_LIBRARY_FILE", key: "gemini:dl", id, mime: "image/png", base64: png.toString("base64") });
    const archive = { ...stored([message("gemini-user-t1", "user", "Question"), message("gemini-assistant-t1", "assistant", reply, { attachmentRefs: [id] })], { attachments: [image(id)] }), key: "gemini:dl", updatedAt };
    assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped })).error, undefined);
  };
  await save("2026-12-18T09:00:00.000Z", "Réponse", "image-0001");

  const openPage = (factory, withDownloads) => {
    const page = new JSDOM(readFileSync("src/library/library.html"), { url: "https://archivist.test/src/library/library.html", runScripts: "outside-only", pretendToBeVisual: true }).window;
    t.after(() => page.close());
    Object.assign(page, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File });
    page.navigator.brave = {};
    if (withDownloads) page.chrome = { downloads };
    page.URL.createObjectURL = () => "blob:x";
    page.URL.revokeObjectURL = () => {};
    answerQuestions(page);
    page.eval(bundles["library/library"]);
    return { page, doc: page.document };
  };
  const { page, doc } = openPage(library, true);
  const text = id => doc.getElementById(id).textContent;
  await until(() => doc.getElementById("backup").dataset.state === "none", "offered");
  assert.match(text("backup-status"), /^Brave ne laisse pas l’extension choisir un dossier\. La copie peut aller dans Téléchargements\/Conversation Archivist/);
  assert.equal(doc.querySelector("#backup-choose .place-name").textContent, "Téléchargements");
  doc.getElementById("backup-choose").click();
  await until(() => text("backup-state") === "À jour", "copied to Downloads");
  const folder = "Conversation Archivist/2026-12-01_gemini_test";
  assert.deepEqual(disk.get(folder + "/assets/image-0001.png"), png);
  assert.match(disk.get(folder + "/conversation.md").toString(), /Réponse/);
  assert.ok(disk.has(folder + "/conversation.html") && disk.has(folder + "/conversation.json"));
  assert.equal(doc.getElementById("backup-choose").getAttribute("aria-pressed"), "true", "the option in use");
  assert.equal(doc.getElementById("backup-choose").disabled, true);
  assert.equal(doc.getElementById("backup-import").hidden, true);

  // An update overwrites the text, adds the new image and deletes the replaced one.
  await save("2026-12-18T10:00:00.000Z", "Réponse refaite", "image-0002", ["image-0001"]);
  doc.dispatchEvent(new page.Event("visibilitychange"));
  // conversation.json is written last: once it is there, the whole copy is.
  await until(() => /refaite/.test(disk.get(folder + "/conversation.json")?.toString()), "update copied");
  await until(() => !disk.has(folder + "/assets/image-0001.png"), "replaced image deleted");
  assert.ok(disk.has(folder + "/assets/image-0002.png"));
  // One entry per file in the browser's download list.
  assert.deepEqual([...items.values()].map(item => item.filename).sort(), [...disk.keys()].sort());

  // A picked folder restores the archive into an empty library.
  const files = [...disk].map(([path, bytes]) => {
    const file = new File([bytes], path.split("/").pop());
    Object.defineProperty(file, "webkitRelativePath", { value: path });
    return file;
  });
  const fresh = openPage(new IDBFactory(), false);
  await until(() => !fresh.doc.getElementById("empty").hidden, "empty library");
  const input = fresh.doc.getElementById("import-directory");
  Object.defineProperty(input, "files", { value: files, configurable: true });
  input.dispatchEvent(new fresh.page.Event("change"));
  await until(() => /1 archive restaurée/.test(fresh.doc.getElementById("status").textContent), "restored from folder");
  await until(() => fresh.doc.querySelector(".archive"), "restored archive listed");
  assert.match(fresh.doc.querySelector(".archive .figures").textContent, /^2 messages · 1 image · /);

  // Deleting the archive deletes its copy.
  doc.querySelector(".archive .delete").click();
  await until(() => disk.size === 0, "copy deleted with the archive");
});
