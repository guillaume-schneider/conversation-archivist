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
  for (const name of ["background/service-worker", "library/library"]) {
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
  // The native port as Chrome gives it, backed by the host's own request handler.
  const connectNative = installed => () => {
    const listeners = { message: [], disconnect: [] };
    const port = {
      onMessage: { addListener: fn => listeners.message.push(fn) },
      onDisconnect: { addListener: fn => listeners.disconnect.push(fn) },
      postMessage(request) {
        if (!installed) return;
        const { id } = request;
        handle(root, JSON.parse(JSON.stringify(request))).then(reply => ({ id, ...reply }), error => ({ id, error: error.message }))
          .then(reply => listeners.message.forEach(fn => fn(JSON.parse(JSON.stringify(reply)))));
      },
      disconnect() {}
    };
    if (!installed) setTimeout(() => listeners.disconnect.forEach(fn => fn()), 0);
    return port;
  };

  const browser = (name, installed = true) => {
    const factory = new IDBFactory();
    const lastError = installed ? undefined : { message: "Specified native messaging host not found." };
    const worker = new JSDOM("", { runScripts: "outside-only" }).window;
    t.after(() => worker.close());
    const listeners = [];
    Object.assign(worker, { indexedDB: factory, IDBKeyRange, structuredClone });
    worker.chrome = { runtime: { id: "archivist", onMessage: { addListener(fn) { listeners.push(fn); } } } };
    worker.eval(bundles["background/service-worker"]);
    const toWorker = message => new Promise(resolve => {
      for (const listener of listeners) if (listener(message, { id: "archivist", origin: "https://gemini.google.com" }, resolve) === true) return;
    });
    const page = new JSDOM(readFileSync("src/library/library.html"), { url: "https://archivist.test/src/library/library.html", runScripts: "outside-only", pretendToBeVisual: true }).window;
    t.after(() => page.close());
    Object.assign(page, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File, DOMException });
    page.confirm = () => true;
    page.chrome = { runtime: { id: name, connectNative: connectNative(installed), get lastError() { return lastError; } } };
    page.eval(bundles["library/library"]);
    const doc = page.document;
    return {
      doc,
      text: id => doc.getElementById(id).textContent,
      titles: () => [...doc.querySelectorAll(".archive h2, .archive .title")].map(node => node.textContent),
      count: () => doc.querySelectorAll(".archive").length,
      refresh: () => doc.dispatchEvent(new page.Event("visibilitychange")),
      async save(updatedAt, replies) {
        const messages = replies.flatMap((reply, n) => [
          { id: "gemini-user-t" + n, index: 0, role: "user", text: "Q" + n, markdown: "Q" + n, html: "<p>Q" + n + "</p>", sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] },
          { id: "gemini-assistant-t" + n, index: 0, role: "assistant", text: reply, markdown: reply, html: "<p>" + reply + "</p>", sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] }
        ]);
        const archive = {
          schemaVersion: "1.0.0", provider: "gemini", key: "gemini:shared", createdAt: "2026-12-01T00:00:00.000Z", updatedAt, revisions: [],
          conversation: { title: "Partagée", url: "https://gemini.google.com/app/shared", exportedAt: updatedAt },
          messages, sources: [], attachments: [], artifacts: [],
          diagnostics: { status: "complete", provider: "gemini", messageCount: messages.length, sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: [] }
        };
        assert.equal((await toWorker({ type: "ARCHIVIST_LIBRARY_SAVE", archive, dropped: [] })).error, undefined);
      }
    };
  };
  const index = () => existsSync(join(root, "index.json")) ? JSON.parse(readFileSync(join(root, "index.json"), "utf8")) : {};
  // The index changes last, once the subfolder is written: other browsers go by it.
  const version = () => index()["gemini:shared"]?.updatedAt;
  const stored = () => JSON.parse(readFileSync(join(root, index()["gemini:shared"].folder, "conversation.json"), "utf8"));

  // Chrome archives a conversation: it reaches the base when the archives page opens.
  const chrome = browser("chrome-id");
  await chrome.save("2026-12-18T09:00:00.000Z", ["R0"]);
  chrome.refresh();
  await until(() => index()["gemini:shared"], "pushed to the base");
  const { folder } = index()["gemini:shared"];
  assert.match(folder, /^2026-12-01_gemini_partagee$/);
  assert.match(readFileSync(join(root, folder, "conversation.md"), "utf8"), /R0/);
  await until(() => chrome.doc.getElementById("backup").dataset.state === "central", "central state shown");
  assert.equal(chrome.text("backup-state"), "Base centrale");
  assert.match(chrome.text("backup-status"), /partagée par tous vos navigateurs/);
  assert.equal(chrome.doc.getElementById("backup-choose").hidden, true);
  assert.equal(chrome.doc.getElementById("central-setup").hidden, true);

  // Brave, with an empty library, receives it.
  const brave = browser("brave-id");
  await until(() => brave.count() === 1, "pulled into the second browser");
  assert.match(brave.doc.querySelector(".archive .figures").textContent, /^2 messages/);

  // The conversation goes on in Chrome; Brave follows.
  await chrome.save("2026-12-18T10:00:00.000Z", ["R0", "R1"]);
  chrome.refresh();
  await until(() => version() === "2026-12-18T10:00:00.000Z", "update pushed");
  assert.equal(stored().messages.length, 4);
  brave.refresh();
  await until(() => /^4 messages/.test(brave.doc.querySelector(".archive .figures")?.textContent ?? ""), "update pulled");

  // Both change it while apart: the newer wins, the other is kept in conflicts/.
  await chrome.save("2026-12-18T11:00:00.000Z", ["R0", "R1 Chrome"]);
  await brave.save("2026-12-18T12:00:00.000Z", ["R0", "R1 Brave", "R2"]);
  chrome.refresh();
  await until(() => version() === "2026-12-18T11:00:00.000Z", "Chrome's version pushed");
  brave.refresh();
  await until(() => version() === "2026-12-18T12:00:00.000Z", "Brave's newer version wins");
  assert.equal(stored().messages.length, 6);
  const conflicts = readdirSync(join(root, folder, "conflicts"));
  assert.deepEqual(conflicts, ["2026-12-18T11-00-00-000Z.json"]);
  assert.match(readFileSync(join(root, folder, "conflicts", conflicts[0]), "utf8"), /R1 Chrome/);
  chrome.refresh();
  await until(() => /^6 messages/.test(chrome.doc.querySelector(".archive .figures")?.textContent ?? ""), "Chrome takes the winner");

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
