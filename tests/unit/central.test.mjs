import "fake-indexeddb/auto";
import { answerQuestions } from "./dialogs.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { before, test } from "node:test";
import { IDBFactory } from "fake-indexeddb";
import { JSDOM } from "jsdom";
import { build } from "vite";
import { brinfolioPlugins } from "../../scripts/brinfolio-plugins.mjs";
import { changeRoot, frame, handle, isCopyOf, messages, places } from "../../host/archivist-host.mjs";

const bundles = {};
before(async () => {
  for (const name of ["background/service-worker", "views/library/library", "sync/offscreen"]) {
    const result = await build({
      configFile: false, logLevel: "silent",
      plugins: [brinfolioPlugins()],
      // The extension's Google client ID, as the build gives it.
      define: { __GOOGLE_CLIENT_ID__: JSON.stringify("client-1.apps.googleusercontent.com") },
      build: { write: false, minify: false, rollupOptions: { input: "src/" + name + ".ts", output: { format: "iife", inlineDynamicImports: true } } }
    });
    bundles[name] = result.output.find(entry => entry.type === "chunk").code;
  }
});

const temporary = t => {
  const dir = mkdtempSync(join(tmpdir(), "archivist-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test("the native host speaks length-prefixed JSON and stays inside its base", async t => {
  // Installed as install.ps1 does: the script with its config.json beside it.
  const install = temporary(t);
  const root = join(install, "base");
  copyFileSync("host/archivist-host.mjs", join(install, "archivist-host.mjs"));
  writeFileSync(join(install, "config.json"), "\uFEFF" + JSON.stringify({ root }));
  const child = spawn(process.execPath, [join(install, "archivist-host.mjs")], { stdio: ["pipe", "pipe", "inherit"] });
  t.after(() => child.kill());
  const waiting = new Map();
  messages(child.stdout, reply => { waiting.get(reply.id)(reply); waiting.delete(reply.id); });
  let next = 0;
  const ask = request => new Promise(done => {
    const id = ++next;
    waiting.set(id, done);
    child.stdin.write(frame({ id, ...request }));
  });

  assert.deepEqual(await ask({ op: "hello" }), { id: 1, version: 7, root: resolve(root) });
  // A file larger than one reply arrives in parts, and goes out in parts too.
  const big = Buffer.alloc(1_500_000, 7);
  big.write("début", 0);
  await ask({ op: "write", path: "a/b.bin", data: big.subarray(0, 1_000_000).toString("base64"), final: false });
  assert.deepEqual((await ask({ op: "list", path: "a" })).entries, [], "an unfinished file is not listed");
  await ask({ op: "write", path: "a/b.bin", data: big.subarray(1_000_000).toString("base64"), append: true, final: true });
  assert.deepEqual((await ask({ op: "list", path: "a" })).entries, [{ name: "b.bin", kind: "file" }]);
  const parts = [];
  for (let offset = 0; ;) {
    const reply = await ask({ op: "read", path: "a/b.bin", offset });
    assert.ok(JSON.stringify(reply).length < 1024 * 1024, "each reply fits the browser's 1 MB limit");
    parts.push(Buffer.from(reply.data, "base64"));
    offset = reply.next;
    if (offset >= reply.size) break;
  }
  assert.ok(parts.length > 1);
  assert.deepEqual(Buffer.concat(parts), big);

  for (const path of ["../dehors.txt", "a/../../dehors.txt", resolve(install, "x.txt")]) {
    assert.equal((await ask({ op: "write", path, data: "", final: true })).error, "Chemin refusé", path);
  }
  assert.equal((await ask({ op: "remove", path: "" })).error, "Chemin refusé", "the base itself cannot be removed");
  assert.equal(existsSync(join(install, "dehors.txt")), false);
  assert.equal((await ask({ op: "list", path: "absent" })).entries, null);

  // Two browsers updating the index at once: neither entry is lost.
  const entry = folder => ({ folder, updatedAt: "2026-12-18T10:00:00.000Z", title: folder, provider: "gemini" });
  await Promise.all([handle(root, { op: "indexSet", key: "gemini:1", entry: entry("un") }), handle(root, { op: "indexSet", key: "gemini:2", entry: entry("deux") })]);
  await ask({ op: "indexSet", key: "chatgpt:3", entry: entry("trois") });
  await ask({ op: "indexRemove", key: "gemini:1" });
  assert.deepEqual(Object.keys((await ask({ op: "index" })).index).sort(), ["chatgpt:3", "gemini:2"]);
  assert.equal(existsSync(join(root, ".index.lock")), false);

  // Moved elsewhere: this host serves the new folder at once, and the config keeps it.
  const moved = join(install, "Mon Drive", "Conversation Archivist");
  assert.deepEqual(await ask({ op: "setRoot", root: moved }), { id: next, root: moved });
  assert.equal(JSON.parse(readFileSync(join(install, "config.json"), "utf8")).root, moved);
  await ask({ op: "write", path: "ici.txt", data: "", final: true });
  assert.equal(existsSync(join(moved, "ici.txt")), true);
  assert.match((await ask({ op: "setRoot", root: "relatif" })).error, /chemin complet/);

  child.stdin.end();
  assert.equal(await new Promise(done => child.on("exit", done)), 0);
});

test("the host finds the folders cloud apps keep in step, and absorbs the copies they leave", async t => {
  const home = temporary(t);
  const config = join(home, "config.json");
  writeFileSync(config, JSON.stringify({ root: join(home, "Documents", "Conversation Archivist"), documents: join(home, "OneDrive", "Documents") }));
  mkdirSync(join(home, "My Drive"));
  mkdirSync(join(home, "OneDrive", "Documents"), { recursive: true });
  mkdirSync(join(home, "Dropbox perso"));
  mkdirSync(join(home, "AppData"));
  mkdirSync(join(home, "AppData", "Dropbox"));
  writeFileSync(join(home, "AppData", "Dropbox", "info.json"), JSON.stringify({ personal: { path: join(home, "Dropbox perso") } }));
  const found = await places(config, { OneDrive: join(home, "OneDrive"), APPDATA: join(home, "AppData") }, home, []);
  assert.deepEqual(found.map(place => [place.kind, place.path]), [
    ["documents", join(home, "OneDrive", "Documents", "Conversation Archivist")],
    ["gdrive", join(home, "My Drive", "Conversation Archivist")],
    ["onedrive", join(home, "OneDrive", "Conversation Archivist")],
    ["dropbox", join(home, "Dropbox perso", "Conversation Archivist")]
  ]);
  assert.equal(await changeRoot(config, join(home, "Dropbox perso", "Conversation Archivist")), join(home, "Dropbox perso", "Conversation Archivist"));
  assert.equal(JSON.parse(readFileSync(config, "utf8")).documents, join(home, "OneDrive", "Documents"), "the rest of the config stays");

  for (const name of ["index (1).json", "index-PC-BUREAU.json", "index (PC's conflicted copy 2026-12-18).json", "conversation (2).json"]) {
    assert.equal(isCopyOf(name, name.startsWith("index") ? "index.json" : "conversation.json"), true, name);
  }
  for (const name of ["index.json", "index.json.part", "indexes.json", "conversation.md", "index (1).md"]) assert.equal(isCopyOf(name, "index.json"), false, name);

  // Two computers wrote the index at once: the copy's entries count, unless their folder is gone.
  const root = join(home, "base");
  const entry = (folder, updatedAt) => ({ folder, updatedAt, title: folder, provider: "claude" });
  for (const folder of ["a", "b", "c"]) mkdirSync(join(root, folder), { recursive: true });
  writeFileSync(join(root, "index.json"), JSON.stringify({ "claude:a": entry("a", "2026-12-18T10:00:00Z"), "claude:b": entry("b", "2026-12-18T10:00:00Z") }));
  writeFileSync(join(root, "index (1).json"), JSON.stringify({
    "claude:a": entry("a", "2026-12-18T09:00:00Z"), "claude:b": entry("b", "2026-12-18T11:00:00Z"),
    "claude:c": entry("c", "2026-12-18T11:00:00Z"), "claude:d": entry("d", "2026-12-18T11:00:00Z"), "claude:x": entry("..", "2026-12-18T11:00:00Z")
  }));
  const merged = (await handle(root, { op: "index" })).index;
  assert.deepEqual(Object.fromEntries(Object.entries(merged).map(([key, value]) => [key, value.updatedAt])), {
    "claude:a": "2026-12-18T10:00:00Z", "claude:b": "2026-12-18T11:00:00Z", "claude:c": "2026-12-18T11:00:00Z"
  });
  await handle(root, { op: "indexSet", key: "claude:e", entry: entry("e", "2026-12-18T12:00:00Z") });
  assert.deepEqual(readdirSync(root).filter(name => name.endsWith(".json")), ["index.json"], "the copy is folded into the index");
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(root, "index.json"), "utf8"))).sort(), ["claude:a", "claude:b", "claude:c", "claude:e"]);

  writeFileSync(join(root, "a", "conversation.json"), "{}");
  writeFileSync(join(root, "a", "conversation (1).json"), "{}");
  writeFileSync(join(root, "a", "conversation (1).md"), "");
  writeFileSync(join(root, "b", "conversation-PC.html"), "");
  assert.deepEqual((await handle(root, { op: "copies" })).copies, ["a/conversation (1).json"]);
  assert.deepEqual(readdirSync(join(root, "a")).sort(), ["conversation (1).json", "conversation.json"], "copies of the files written from the JSON go");
  assert.deepEqual(readdirSync(join(root, "b")), []);
});

test("browsers share the central base: copies, updates, conflicts and deletions travel both ways", async t => {
  const install = temporary(t);
  let root = join(install, "Conversation Archivist");
  const config = join(install, "config.json");
  writeFileSync(config, JSON.stringify({ root }));
  const google = fakeGoogle();
  const until = async (check, label) => {
    const deadline = Date.now() + 5000;
    while (!(await check())) {
      assert.ok(Date.now() < deadline, label);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  // One browser: the service worker, its offscreen document and the archives page, talking
  // as Chrome has them talk (messages to every other context, ports, the native host).
  const browser = (id, installed = true) => {
    const factory = new IDBFactory();
    const origin = "chrome-extension://" + id;
    const contexts = new Set();
    const later = fn => setTimeout(fn, 0);
    const clone = value => JSON.parse(JSON.stringify(value));
    const portPair = (name, sender) => {
      const ends = [0, 1].map(() => ({ message: [], disconnect: [], closed: false }));
      const port = (self, other) => ({
        name, sender,
        onMessage: { addListener: fn => self.message.push(fn) },
        onDisconnect: { addListener: fn => self.disconnect.push(fn) },
        postMessage: message => { const copy = clone(message); later(() => { if (!other.closed) other.message.forEach(fn => fn(copy)); }); },
        disconnect: () => {
          if (self.closed) return;
          self.closed = true;
          later(() => { if (!other.closed) { other.closed = true; other.disconnect.forEach(fn => fn()); } });
        }
      });
      return [port(ends[0], ends[1]), port(ends[1], ends[0])];
    };
    let worker;
    const context = (window, url) => {
      const self = { window, message: [], connect: [] };
      contexts.add(self);
      const sender = { id, url: origin + "/" + url, origin };
      window.chrome = {
        runtime: {
          id,
          getURL: path => origin + "/" + path,
          onMessage: { addListener: fn => self.message.push(fn) },
          onConnect: { addListener: fn => self.connect.push(fn) },
          sendMessage: message => new Promise(resolve => {
            let waiting = false;
            for (const other of contexts) if (other !== self) {
              for (const fn of other.message) if (fn(clone(message), sender, resolve) === true) waiting = true;
            }
            if (!waiting) resolve(undefined);
          }),
          connect: ({ name }) => {
            const [mine, theirs] = portPair(name, sender);
            later(() => worker.connect.forEach(fn => fn(theirs)));
            return mine;
          }
        }
      };
      Object.assign(window, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File, DOMException, fetch: google.fetch });
      // As in Chrome, the offscreen document has no chrome.identity: it asks the service worker.
      if (!url.includes("offscreen")) window.chrome.identity = google.identity(id);
      return self;
    };

    const workerWindow = new JSDOM("", { runScripts: "outside-only" }).window;
    t.after(() => workerWindow.close());
    worker = context(workerWindow, "assets/service-worker.js");
    // The native port, backed by the host's own request handler; missing, it closes at once.
    workerWindow.chrome.runtime.connectNative = () => {
      const [mine, host] = portPair("native");
      if (!installed) {
        later(() => {
          workerWindow.chrome.runtime.lastError = { message: "Specified native messaging host not found." };
          host.disconnect();
          later(() => { delete workerWindow.chrome.runtime.lastError; });
        });
        return mine;
      }
      host.onMessage.addListener(request => {
        handle(root, request, config).then(reply => {
          if (request.op === "setRoot") root = reply.root;
          return { id: request.id, ...reply };
        }, error => ({ id: request.id, error: error.message }))
          .then(reply => host.postMessage(reply));
      });
      return mine;
    };
    let offscreen;
    workerWindow.chrome.offscreen = {
      async createDocument({ url }) {
        if (offscreen) throw new Error("Only a single offscreen document may be created.");
        offscreen = new JSDOM("", { url: "https://archivist.test/" + url, runScripts: "outside-only" }).window;
        offscreen.self = context(offscreen, url);
        offscreen.eval(bundles["sync/offscreen"]);
      },
      async closeDocument() {
        if (!offscreen) throw new Error("No offscreen document");
        contexts.delete(offscreen.self);
        offscreen.close();
        offscreen = undefined;
      }
    };
    t.after(() => offscreen?.close());
    workerWindow.eval(bundles["background/service-worker"]);
    const fromSite = message => new Promise(resolve => {
      for (const fn of worker.message) if (fn(message, { id, origin: "https://gemini.google.com", url: "https://gemini.google.com/app/shared" }, resolve) === true) return;
    });

    const page = new JSDOM(readFileSync("src/views/library/library.html"), { url: "https://archivist.test/src/library/library.html", runScripts: "outside-only", pretendToBeVisual: true }).window;
    t.after(() => page.close());
    context(page, "src/views/library/library.html");
    answerQuestions(page);
    page.eval(bundles["views/library/library"]);
    const doc = page.document;
    return {
      doc,
      fromSite,
      offscreenOpen: () => Boolean(offscreen),
      text: id => doc.getElementById(id).textContent,
      count: () => doc.querySelectorAll(".archive").length,
      figures: () => doc.querySelector(".archive .figures")?.textContent ?? "",
      refresh: () => doc.dispatchEvent(new page.Event("visibilitychange")),
      async save(updatedAt, replies, { tag = "t", ...extra } = {}) {
        const messages = replies.flatMap((reply, n) => [
          { id: "gemini-user-" + tag + n, index: 0, role: "user", text: "Q" + n, markdown: "Q" + n, html: "<p>Q" + n + "</p>", sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] },
          { id: "gemini-assistant-" + tag + n, index: 0, role: "assistant", text: reply, markdown: reply, html: "<p>" + reply + "</p>", sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] }
        ]);
        const archive = {
          schemaVersion: "1.0.0", provider: "gemini", key: "gemini:shared", createdAt: "2026-12-01T00:00:00.000Z", updatedAt, revisions: [],
          conversation: { title: "Partagée", url: "https://gemini.google.com/app/shared", exportedAt: updatedAt },
          messages, sources: [], attachments: [], artifacts: [],
          diagnostics: { status: "complete", provider: "gemini", messageCount: messages.length, sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: [] },
          ...extra
        };
        if (extra.images) {
          delete archive.images;
          for (const [n, bytes] of extra.images) {
            const image = { id: "image-000" + n, messageId: "gemini-assistant-t" + n, filename: "i.png", originalUrl: "https://x/" + n, localPath: "assets/image-000" + n + ".png", status: "downloaded", mimeType: "image/png", sizeBytes: bytes.length, warnings: [] };
            archive.attachments.push(image);
            messages[n * 2 + 1].attachmentRefs.push(image.id);
            assert.equal((await fromSite({ type: "ARCHIVIST_LIBRARY_FILE", key: archive.key, id: image.id, mime: "image/png", base64: bytes.toString("base64") })).error, undefined);
          }
        }
        // Saved as the content script saves: the service worker then syncs it on its own.
        assert.equal((await fromSite({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);
      }
    };
  };
  const index = () => existsSync(join(root, "index.json")) ? JSON.parse(readFileSync(join(root, "index.json"), "utf8")) : {};
  // The index changes last, once the subfolder is written: other browsers go by it.
  const version = () => index()["gemini:shared"]?.updatedAt;
  const stored = () => JSON.parse(readFileSync(join(root, index()["gemini:shared"].folder, "conversation.json"), "utf8"));

  const png = n => Buffer.from("image " + n);
  const asset = name => readFileSync(join(root, index()["gemini:shared"].folder, "assets", name)).toString();

  // Chrome archives a conversation: the service worker sends it to the base on its own.
  const chrome = browser("chrome-id");
  await chrome.save("2026-12-18T09:00:00.000Z", ["R0"], { images: [[0, png("A")]] });
  await until(() => index()["gemini:shared"], "pushed to the base");
  const { folder } = index()["gemini:shared"];
  assert.match(folder, /^2026-12-01_gemini_partagee$/);
  assert.match(readFileSync(join(root, folder, "conversation.md"), "utf8"), /R0/);
  assert.equal(asset("image-0000.png"), "image A");
  await until(() => !chrome.offscreenOpen(), "offscreen document closed once done");
  await until(() => chrome.doc.getElementById("backup").dataset.state === "central", "central state shown");
  assert.equal(chrome.text("backup-state"), "Connectée");
  assert.match(chrome.text("backup-status"), /partagée par tous vos navigateurs/);
  assert.equal(chrome.doc.getElementById("backup-choose").getAttribute("aria-pressed"), "false");
  assert.equal(chrome.doc.getElementById("central-setup").hidden, true);

  // Brave, with an empty library, receives it.
  const brave = browser("brave-id");
  await until(() => brave.count() === 1, "pulled into the second browser");
  assert.match(brave.figures(), /^2 messages · 1 image/);

  // The conversation goes on in Chrome. Brave updating it starts from Chrome's version.
  await chrome.save("2026-12-18T10:00:00.000Z", ["R0", "R1"], { images: [[0, png("A")]] });
  await until(() => version() === "2026-12-18T10:00:00.000Z", "update pushed");
  const read = await brave.fromSite({ type: "ARCHIVIST_LIBRARY_READ", key: "gemini:shared" });
  assert.equal(read.archive.messages.length, 4, "pulled before the update reads it");

  // Both change it apart: Chrome sees a new turn with an image, Brave an edited reply with
  // another, and each keeps a brin. The two are merged, each image taken from the side that
  // had it, and both brins kept.
  const brin = (id, at) => ({ id, messageId: "gemini-assistant-t0", quote: { exact: "R0", prefix: "", suffix: "" }, markdown: "R0", note: id, createdAt: at, updatedAt: at });
  await chrome.save("2026-12-18T11:00:00.000Z", ["R0", "R1", "R2"], { images: [[0, png("A")], [2, png("B")]], brins: [brin("chrome", "2026-12-18T11:00:00.000Z")] });
  await until(() => version() === "2026-12-18T11:00:00.000Z", "Chrome's version pushed");
  await brave.save("2026-12-18T12:00:00.000Z", ["R0", "Autre R1"], { images: [[0, png("A")], [1, png("C")]], brins: [brin("brave", "2026-12-18T12:00:00.000Z")] });
  await until(() => version() > "2026-12-18T12:00:00.000Z", "merged version pushed");
  const merged = stored();
  assert.deepEqual(merged.messages.filter(m => m.role === "assistant").map(m => m.text), ["R0", "Autre R1", "R2"]);
  assert.deepEqual(merged.revisions.map(r => [r.text, r.reason]), [["R1", "edited"]]);
  assert.deepEqual(merged.brins.map(item => item.id), ["chrome", "brave"]);
  const imageOf = n => merged.attachments.find(item => item.messageId === "gemini-assistant-t" + n);
  assert.equal(asset(imageOf(0).localPath.slice(7)), "image A");
  assert.equal(asset(imageOf(1).localPath.slice(7)), "image C");
  assert.equal(asset(imageOf(2).localPath.slice(7)), "image B");
  assert.equal(new Set(merged.attachments.map(item => item.id)).size, 3);
  assert.deepEqual(readdirSync(join(root, folder, "assets")).sort(), merged.attachments.map(item => item.localPath.slice(7)).sort());
  assert.equal(existsSync(join(root, folder, "conflicts")), false);
  await until(() => /^6 messages · 3 images/.test(brave.figures()), "Brave lists the merge");
  chrome.refresh();
  await until(() => /^6 messages · 3 images/.test(chrome.figures()), "Chrome takes the merge");

  // Versions with no message in common cannot be aligned: the newer wins, the other is kept.
  await chrome.save("2026-12-19T09:00:00.000Z", ["Autre fil"], { tag: "a" });
  await until(() => version() === "2026-12-19T09:00:00.000Z", "Chrome's rewrite pushed");
  await brave.save("2026-12-19T10:00:00.000Z", ["Encore un autre"], { tag: "b" });
  await until(() => version() === "2026-12-19T10:00:00.000Z", "Brave's newer version kept");
  assert.deepEqual(readdirSync(join(root, folder, "conflicts")), ["2026-12-19T09-00-00-000Z.json"]);
  assert.match(readFileSync(join(root, folder, "conflicts", "2026-12-19T09-00-00-000Z.json"), "utf8"), /Autre fil/);
  assert.match(readFileSync(join(root, folder, "conversation.md"), "utf8"), /Encore un autre/);

  // Deleted in Brave: gone from the base, then from Chrome.
  brave.doc.querySelector(".archive .delete").click();
  await until(() => !index()["gemini:shared"], "removed from the index");
  assert.equal(existsSync(join(root, folder)), false);
  chrome.refresh();
  await until(() => chrome.count() === 0, "deletion reaches the other browser");

  // A browser without the host explains how to install it, with its own extension id.
  const edge = browser("edge-id", false);
  await until(() => !edge.doc.getElementById("central-setup").hidden, "install instructions shown");
  assert.equal(edge.text("central-command"), "powershell -ExecutionPolicy Bypass -File host\\install.ps1 -ExtensionId edge-id");
  assert.equal(edge.text("central-reason"), "Pas encore installée dans ce navigateur.");

  // Chrome moves the base into a folder a cloud app keeps in step: its archives go there.
  await chrome.save("2026-12-20T09:00:00.000Z", ["R0", "R1"], { tag: "c" });
  await until(() => version() === "2026-12-20T09:00:00.000Z", "pushed before the move");
  const old = root;
  const moved = join(install, "Mon Drive", "Conversation Archivist");
  // « Changer de base » lists every option, the one in use pressed.
  chrome.doc.getElementById("open-settings").click();
  await until(() => !chrome.doc.getElementById("settings-view").hidden, "settings opened");
  const dialog = chrome.doc.getElementById("base-dialog");
  const pressedPlace = () => chrome.doc.querySelector("#central-place-list .place[aria-pressed='true'] .place-path")?.textContent;
  chrome.doc.getElementById("change-base").click();
  assert.equal(dialog.open, true);
  await until(() => pressedPlace(), "places listed, the current one pressed");
  assert.equal(pressedPlace(), resolve(old));
  assert.equal(chrome.doc.getElementById("backup-choose").getAttribute("aria-pressed"), "false");
  assert.equal(chrome.doc.getElementById("backup-forget").getAttribute("aria-pressed"), "false");
  assert.equal(chrome.doc.getElementById("central-path").value, resolve(old));
  assert.equal(chrome.doc.getElementById("central-upgrade").hidden, true);
  assert.equal(chrome.doc.getElementById("central-setup").hidden, true);
  chrome.doc.getElementById("central-path").value = moved;
  chrome.doc.getElementById("central-use").click();
  await until(() => /^Base centrale : « /.test(chrome.text("settings-status")), "moved");
  assert.equal(dialog.open, false, "the window closes on a choice");
  chrome.doc.getElementById("change-base").click();
  await until(() => pressedPlace() === moved, "the new folder is marked current");
  chrome.doc.getElementById("base-close").click();
  assert.equal(dialog.open, false);
  assert.equal(root, moved);
  assert.equal(JSON.parse(readFileSync(config, "utf8")).root, moved);
  assert.equal(version(), "2026-12-20T09:00:00.000Z", "the archive is in the new folder");
  assert.ok(existsSync(join(old, "index.json")), "the old folder stays");
  await until(() => chrome.text("backup-status").includes(moved), "the panel names the new folder");

  // Another computer added a turn at the same time: the sync app left its version beside ours.
  const theirs = stored();
  theirs.updatedAt = "2026-12-20T10:00:00.000Z";
  const turn = theirs.messages.slice(-2).map(message => ({ ...message, id: message.id + "-ailleurs", text: "D'ailleurs", markdown: "D'ailleurs", html: "<p>D'ailleurs</p>" }));
  theirs.messages.push(...turn);
  const where = join(root, index()["gemini:shared"].folder);
  writeFileSync(join(where, "conversation (1).json"), JSON.stringify(theirs));
  writeFileSync(join(where, "conversation (1).md"), "");
  chrome.doc.getElementById("sync-now").click();
  await until(() => !existsSync(join(where, "conversation (1).json")), "the copy is absorbed");
  await until(() => stored().messages.length === 6, "its turn is in the base");
  assert.equal(stored().messages.at(-1).text, "D'ailleurs");
  await until(() => version() > "2026-12-20T10:00:00.000Z", "the index names the merge");
  assert.deepEqual(readdirSync(where).filter(name => name.startsWith("conversation")).sort(), ["conversation.html", "conversation.json", "conversation.md"]);
  await until(() => /^6 messages/.test(chrome.figures()), "Chrome lists the merge");

  // The masthead shows the base is there; the settings turn automatic syncing off.
  chrome.doc.getElementById("space-conversations").click();
  await until(() => chrome.doc.getElementById("settings-view").hidden, "back to the list");
  assert.equal(chrome.doc.defaultView.location.search, "");
  const indicator = chrome.doc.getElementById("sync-indicator");
  assert.equal(indicator.dataset.state, "central");
  assert.equal(indicator.textContent, "Base centrale connectée");
  assert.equal(indicator.querySelector(".place-icon").dataset.kind, "folder", "the base's icon, first");
  assert.equal(indicator.firstElementChild.className, "place-icon");
  indicator.click();
  await until(() => !chrome.doc.getElementById("settings-view").hidden, "settings opened");
  await until(() => /^Dernière synchronisation à l’instant/.test(chrome.text("sync-last")), "last sync shown");
  const auto = chrome.doc.getElementById("sync-auto");
  assert.equal(auto.checked, true);
  auto.checked = false;
  auto.dispatchEvent(new chrome.doc.defaultView.Event("change"));
  await until(() => /désactivée/.test(chrome.text("settings-status")), "turned off");
  await until(() => /manuelle$/.test(indicator.textContent), "the indicator says syncing is manual");
  const before = version();
  // The preceding merge uses the real clock. Later edits must follow that version.
  const nextVersion = value => new Date(Date.parse(value) + 1000).toISOString();
  await chrome.save(nextVersion(before), ["R0", "R1", "R2"], { tag: "c" });
  await new Promise(resolve => setTimeout(resolve, 600));
  assert.equal(version(), before, "nothing synced without a click");
  chrome.doc.getElementById("sync-now").click();
  await until(() => version() > before, "synced on « Synchroniser maintenant »");
  await until(() => /^Dossier/.test(chrome.text("settings-status")), "reported in the settings");

  // No copy at all: the base is set aside in this browser, still installed.
  chrome.doc.getElementById("change-base").click();
  chrome.doc.getElementById("backup-forget").click();
  await until(() => /Base centrale quittée/.test(chrome.text("settings-status")), "left the base");
  // (This test browser has no other way to copy: « unavailable » rather than « none ».)
  await until(() => ["none", "unsupported"].includes(indicator.dataset.state), "the indicator no longer shows the base");
  assert.equal(chrome.doc.getElementById("backup-forget").getAttribute("aria-pressed"), "true");
  assert.equal(chrome.doc.getElementById("central-setup").hidden, true, "installed: no install instructions");
  const left = version();
  const returnVersion = nextVersion(left);
  await chrome.save(returnVersion, ["R0", "R1", "R2", "R3"], { tag: "c" });
  chrome.doc.getElementById("sync-now").click();
  await new Promise(resolve => setTimeout(resolve, 600));
  assert.equal(version(), left, "nothing reaches the base it left");

  // Back to it with one click on its folder: what changed meanwhile goes there.
  chrome.doc.getElementById("change-base").click();
  await until(() => chrome.doc.querySelector("#central-place-list .place") && pressedPlace() === undefined, "places offered, none in use");
  [...chrome.doc.querySelectorAll("#central-place-list .place")].find(button => button.querySelector(".place-path").textContent === moved).click();
  await until(() => version() >= returnVersion, "synced on return");
  assert.equal(stored().messages.filter(message => message.role === "assistant").at(-1).text, "R3");
  await until(() => indicator.dataset.state === "central", "connected again");

  // Google Drive, without the program and without any setup: one click, Google's window.
  const drivePath = page => page.doc.querySelector("#base-gdrive .place-path").textContent;
  const useDrive = async (page, label) => {
    page.doc.getElementById("change-base").click();
    await until(() => /Se connecter avec votre compte Google/.test(drivePath(page)), label + ": ready to sign in");
    page.doc.getElementById("base-gdrive").click();
    await until(() => /^Base : Google Drive\./.test(page.text("settings-status")), label + ": signed in and synced");
  };
  await useDrive(chrome, "Chrome");
  assert.equal(google.windows, 1, "one Google window");
  const driveEntry = () => google.index()["gemini:shared"];
  assert.equal(driveEntry().updatedAt, version(), "the archive is in Drive at the base's version");
  assert.match(google.text(driveEntry().folder, "conversation.md"), /R3/);
  await until(() => indicator.textContent.startsWith("Google Drive connecté"), "the masthead says so");
  assert.equal(chrome.doc.getElementById("backup-title").firstChild.textContent.trim(), "Google Drive");

  // Brave, on the same Google account, takes it up too; what it adds reaches Chrome through Drive.
  brave.doc.getElementById("open-settings").click();
  await until(() => !brave.doc.getElementById("settings-view").hidden, "Brave's settings");
  await useDrive(brave, "Brave");
  assert.equal(google.roots(), 1, "Brave found Chrome's folder in Drive");
  const braveVersion = nextVersion(driveEntry().updatedAt);
  await brave.save(braveVersion, ["R0", "R1", "R2", "R3", "Depuis Brave"], { tag: "c" });
  await until(() => driveEntry().updatedAt >= braveVersion, "Brave's change in Drive");
  chrome.doc.getElementById("sync-now").click();
  await until(() => /^10 messages/.test(chrome.figures()), "Chrome receives it");

  // Google ends the sign-in: a sync without a click says so, and one click signs in again.
  const braveIndicator = brave.doc.getElementById("sync-indicator");
  google.expire();
  brave.refresh();
  await until(() => braveIndicator.dataset.state === "disconnected", "sign-in to redo");
  assert.equal(braveIndicator.querySelector(".sync-label").textContent, "Google Drive : connexion à refaire");
  assert.equal(braveIndicator.querySelector(".place-icon").dataset.kind, "gdrive");
  const again = brave.doc.getElementById("backup-sync");
  assert.equal(again.hidden, false);
  assert.equal(again.textContent, "Se reconnecter à Google Drive");
  again.click();
  await until(() => braveIndicator.dataset.state === "central", "signed in again");
  assert.equal(google.windows, 3);
  // « Synchroniser maintenant » finding it ended opens Google's window at once.
  google.expire();
  chrome.doc.getElementById("sync-now").click();
  await until(() => google.windows === 4, "Google's window on the click");
  await until(() => /^Dossier « Google Drive »/.test(chrome.text("settings-status")), "synced after signing in");
  assert.equal(indicator.dataset.state, "central");
  await until(() => !chrome.doc.getElementById("sync-now").disabled, "the click done");

  // A long pass shows its progress and stops on « Annuler », between two conversations.
  for (const n of [1, 2, 3]) await chrome.save("2026-12-24T09:00:00.000Z", ["Autre " + n], { tag: "n" + n, key: "gemini:autre-" + n });
  let release;
  google.hold = new Promise(resolve => { release = resolve; });
  chrome.doc.getElementById("sync-now").click();
  await until(() => !chrome.doc.getElementById("sync-progress").hidden, "progress shown");
  assert.equal(chrome.doc.getElementById("sync-running").hidden, false, "in the masthead too");
  assert.match(chrome.text("sync-running-text"), /^Synchronisation · \d \/ 4 conversations$/);
  await until(() => google.held > 0, "an upload under way");
  chrome.doc.getElementById("sync-cancel").click();
  assert.equal(chrome.text("sync-cancel"), "Annulation…");
  delete google.hold;
  release();
  await until(() => /^Synchronisation annulée après 1 archive/.test(chrome.text("settings-status")), "cancelled");
  await until(() => chrome.doc.getElementById("sync-progress").hidden && chrome.doc.getElementById("sync-indicator").hidden === false, "progress gone");
  const others = () => Object.keys(google.index()).filter(key => key.startsWith("gemini:autre-")).length;
  assert.equal(others(), 1, "stopped after the conversation under way");
  await until(() => /annulée\.$/.test(chrome.text("sync-last")), "the last sync says it was cancelled");
  await until(() => !chrome.doc.getElementById("sync-now").disabled, "ready again");
  chrome.doc.getElementById("sync-now").click();
  await until(() => others() === 3, "the rest on the next sync");
  await until(() => !chrome.doc.getElementById("sync-now").disabled, "the click done");

  // A conversation's folder deleted by hand in Drive, or only its file: this browser's copy goes back.
  const folderOf = key => google.index()[key]?.folder;
  const lost = folderOf("gemini:autre-1");
  google.trash(lost);
  google.trash(folderOf("gemini:autre-2"), "conversation.json");
  chrome.doc.getElementById("sync-now").click();
  await until(() => /2 archives manquantes remises dans la base/.test(chrome.text("settings-status")), "sent back to Drive");
  assert.equal(folderOf("gemini:autre-1"), lost, "in its folder again");
  assert.match(google.text(lost, "conversation.md"), /Autre 1/);
  assert.match(google.text(folderOf("gemini:autre-2"), "conversation.json"), /Autre 2/);
  assert.ok(chrome.doc.querySelector('.archive[data-key="gemini:autre-1"]'), "still in the list");
  await until(() => !chrome.doc.getElementById("sync-now").disabled, "the click done");

  // Deleted from the extension: noted in Drive, so that Brave deletes it too rather than send it back.
  brave.doc.getElementById("sync-now").click();
  await until(() => brave.doc.querySelector('.archive[data-key="gemini:autre-3"]'), "Brave has them");
  await until(() => !brave.doc.getElementById("sync-now").disabled, "Brave's click done");
  chrome.doc.querySelector('.archive[data-key="gemini:autre-3"] .delete').click();
  // (Automatic sync was turned off above: the deletion waits for a click.)
  await until(() => !chrome.doc.getElementById("sync-now").disabled, "Chrome ready");
  chrome.doc.getElementById("sync-now").click();
  await until(() => !folderOf("gemini:autre-3") && google.has("suppressions"), "gone from Drive, the deletion noted");
  brave.doc.getElementById("sync-now").click();
  await until(() => /1 archive supprimée ailleurs/.test(brave.text("settings-status")), "Brave follows");
  // The list is drawn again after the report: wait for it rather than take it as done.
  await until(() => !brave.doc.querySelector('.archive[data-key="gemini:autre-3"]'), "gone from Brave's list");
  assert.equal(folderOf("gemini:autre-3"), undefined, "not sent back");
  await until(() => !brave.doc.getElementById("sync-now").disabled, "Brave's click done");

  // Leaving Drive: nothing is deleted there.
  chrome.doc.getElementById("change-base").click();
  chrome.doc.getElementById("backup-forget").click();
  await until(() => /Google Drive quitté/.test(chrome.text("settings-status")), "left Drive");
  assert.ok(driveEntry(), "the files stay in Drive");
});

/** Google's sign-in window and the parts of the Drive API the extension calls, in memory. */
function fakeGoogle() {
  const clientId = "client-1.apps.googleusercontent.com";
  const files = new Map();
  const sessions = new Map();
  const valid = new Set();
  let next = 0;
  let silentRefused = false;
  const google = {
    clientId,
    windows: 0,
    identity: id => ({
      getRedirectURL: () => "https://" + id + ".chromiumapp.org/",
      async launchWebAuthFlow({ url, interactive }) {
        const params = new URL(url).searchParams;
        assert.equal(params.get("client_id"), clientId);
        assert.equal(params.get("redirect_uri"), "https://" + id + ".chromiumapp.org/");
        assert.equal(params.get("scope"), "https://www.googleapis.com/auth/drive.file");
        if (!interactive && silentRefused) throw new Error("User interaction required.");
        if (interactive) {
          google.windows++;
          silentRefused = false;
        }
        const token = "token-" + ++next;
        valid.add(token);
        return params.get("redirect_uri") + "#access_token=" + token + "&token_type=Bearer&expires_in=3599";
      }
    }),
    expire() {
      valid.clear();
      silentRefused = true;
    },
    roots: () => [...files.values()].filter(file => file.parents.includes("root")).length,
    index() {
      const root = [...files.values()].find(file => file.parents.includes("root"));
      const index = {};
      for (const file of files.values()) {
        if (root && file.parents.includes(root.id) && file.appProperties?.archivistKey) index[file.appProperties.archivistKey] = { folder: file.name, ...file.appProperties };
      }
      return index;
    },
    /** Deleted by hand in Drive: a conversation's folder, or one file in it. */
    trash(folder, name) {
      const dir = [...files.values()].find(file => file.name === folder);
      const gone = [name ? [...files.values()].find(file => file.parents.includes(dir.id) && file.name === name).id : dir.id];
      for (let n = 0; n < gone.length; n++) for (const child of files.values()) if (child.parents.includes(gone[n])) gone.push(child.id);
      gone.forEach(item => files.delete(item));
    },
    has: name => [...files.values()].some(file => file.name === name),
    text(folder, name) {
      const dir = [...files.values()].find(file => file.name === folder);
      return [...files.values()].find(file => file.parents.includes(dir.id) && file.name === name).data.toString();
    },
    async fetch(input, init = {}) {
      const url = new URL(input);
      const method = init.method ?? "GET";
      const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json", ...headers } });
      const token = (init.headers?.Authorization ?? "").replace("Bearer ", "");
      if (!valid.has(token)) return json({ error: { message: "Invalid Credentials" } }, 401);
      const body = init.body === undefined ? Buffer.alloc(0) : Buffer.from(await new Response(init.body).arrayBuffer());
      const meta = file => ({ id: file.id, name: file.name, mimeType: file.mimeType, appProperties: file.appProperties, parents: file.parents });
      const create = (fields, data) => {
        const file = { id: "f" + ++next, name: fields.name, mimeType: fields.mimeType ?? "application/octet-stream", parents: fields.parents ?? [], appProperties: fields.appProperties ?? {}, data };
        files.set(file.id, file);
        return file;
      };
      // Uploads held back on demand, for a pass to be cancelled in the middle.
      if (google.hold && method === "PUT") {
        google.held = (google.held ?? 0) + 1;
        await google.hold;
      }
      const path = url.pathname;
      const id = decodeURIComponent(path.split("/files/")[1] ?? "");
      if (path === "/upload/drive/v3/files" && url.searchParams.has("upload_id")) {
        const session = sessions.get(url.searchParams.get("upload_id"));
        const file = session.id ? files.get(session.id) : create(session.fields, body);
        file.data = body;
        return json(meta(file));
      }
      if (path.startsWith("/upload/drive/v3/files")) {
        const session = String(++next);
        sessions.set(session, id ? { id } : { fields: JSON.parse(body.toString()) });
        return new Response("", { status: 200, headers: { Location: "https://www.googleapis.com/upload/drive/v3/files?upload_id=" + session } });
      }
      if (path === "/drive/v3/files" && method === "GET") {
        const q = url.searchParams.get("q");
        const parent = q.match(/'([^']+)' in parents/)?.[1];
        const name = q.match(/name='([^']*)'/)?.[1];
        const mime = q.match(/mimeType='([^']*)'/)?.[1];
        const prop = q.match(/appProperties has \{ key='([^']*)' and value='([^']*)' \}/);
        const found = [...files.values()].filter(file => (!parent || file.parents.includes(parent)) && (!name || file.name === name) &&
          (!mime || file.mimeType === mime) && (!prop || file.appProperties[prop[1]] === prop[2]));
        return json({ files: found.map(meta) });
      }
      if (path === "/drive/v3/files" && method === "POST") return json(meta(create(JSON.parse(body.toString()), Buffer.alloc(0))));
      const file = files.get(id);
      if (!file) return json({ error: { message: "File not found" } }, 404);
      if (method === "GET") return url.searchParams.get("alt") === "media" ? new Response(file.data) : json({ id: file.id, trashed: false });
      if (method === "PATCH") {
        for (const [key, value] of Object.entries(JSON.parse(body.toString()).appProperties ?? {})) {
          if (value === null) delete file.appProperties[key];
          else file.appProperties[key] = value;
        }
        return json(meta(file));
      }
      if (method === "DELETE") {
        const gone = [file.id];
        for (let n = 0; n < gone.length; n++) for (const child of files.values()) if (child.parents.includes(gone[n])) gone.push(child.id);
        gone.forEach(item => files.delete(item));
        return new Response(null, { status: 204 });
      }
      throw new Error("Drive call not faked: " + method + " " + url);
    }
  };
  return google;
}
