import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { before, test } from "node:test";
import { IDBFactory } from "fake-indexeddb";
import { JSDOM } from "jsdom";
import { build } from "vite";
import { frame, handle, messages } from "../../host/archivist-host.mjs";

const bundles = {};
before(async () => {
  for (const name of ["background/service-worker", "library/library", "library/offscreen"]) {
    const result = await build({
      configFile: false, logLevel: "silent",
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

  assert.deepEqual(await ask({ op: "hello" }), { id: 1, version: 1, root: resolve(root) });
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

  child.stdin.end();
  assert.equal(await new Promise(done => child.on("exit", done)), 0);
});

test("browsers share the central base: copies, updates, conflicts and deletions travel both ways", async t => {
  const root = join(temporary(t), "Conversation Archivist");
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
      Object.assign(window, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File, DOMException });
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
        handle(root, request).then(reply => ({ id: request.id, ...reply }), error => ({ id: request.id, error: error.message }))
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
        offscreen.eval(bundles["library/offscreen"]);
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

    const page = new JSDOM(readFileSync("src/library/library.html"), { url: "https://archivist.test/src/library/library.html", runScripts: "outside-only", pretendToBeVisual: true }).window;
    t.after(() => page.close());
    context(page, "src/library/library.html");
    page.confirm = () => true;
    page.eval(bundles["library/library"]);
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
  assert.equal(chrome.text("backup-state"), "Base centrale");
  assert.match(chrome.text("backup-status"), /partagée par tous vos navigateurs/);
  assert.equal(chrome.doc.getElementById("backup-choose").hidden, true);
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
  // another. The two are merged, each image taken from the side that had it.
  await chrome.save("2026-12-18T11:00:00.000Z", ["R0", "R1", "R2"], { images: [[0, png("A")], [2, png("B")]] });
  await until(() => version() === "2026-12-18T11:00:00.000Z", "Chrome's version pushed");
  await brave.save("2026-12-18T12:00:00.000Z", ["R0", "Autre R1"], { images: [[0, png("A")], [1, png("C")]] });
  await until(() => version() > "2026-12-18T12:00:00.000Z", "merged version pushed");
  const merged = stored();
  assert.deepEqual(merged.messages.filter(m => m.role === "assistant").map(m => m.text), ["R0", "Autre R1", "R2"]);
  assert.deepEqual(merged.revisions.map(r => [r.text, r.reason]), [["R1", "edited"]]);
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
});
