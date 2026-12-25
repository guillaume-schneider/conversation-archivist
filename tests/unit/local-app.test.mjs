import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { createLocalServer } from "../../host/brinfolio-server.mjs";
import { loadModule } from "./bundle.mjs";

const central = await loadModule("src/sync/central.ts");
const keys = await loadModule("src/engines/keys.ts");

function fakeDist(t) {
  const dist = mkdtempSync(join(tmpdir(), "brinfolio-dist-"));
  t.after(() => rmSync(dist, { recursive: true, force: true }));
  mkdirSync(join(dist, "src", "views", "library"), { recursive: true });
  mkdirSync(join(dist, "assets"), { recursive: true });
  writeFileSync(
    join(dist, "src", "views", "library", "library.html"),
    '<!doctype html><html><head><script type="module" src="../../../assets/library.js"></script><link rel="stylesheet" href="../../../assets/library.css"></head><body>Brinfolio</body></html>'
  );
  writeFileSync(join(dist, "assets", "library.js"), "console.log('ok');");
  return dist;
}

test("local web app server serves library PWA, authenticated /api/host and companion /api/ingest", async t => {
  const root = mkdtempSync(join(tmpdir(), "brinfolio-root-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dist = fakeDist(t);
  const srv = await createLocalServer({ port: 0, root, dist, watchDisk: false });
  t.after(() => srv.close());

  // 1. Health endpoint + companion CORS.
  const extOrigin = "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const healthRes = await fetch(srv.url + "/api/health", { headers: { Origin: extOrigin } });
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get("access-control-allow-origin"), extOrigin);
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  assert.equal(health.name, "brinfolio");
  assert.equal(health.root, root);

  // 2. HTML injection + PWA manifest.
  const html = await (await fetch(srv.url + "/")).text();
  assert.match(html, /src="\/assets\/library\.js"/);
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest"/);
  assert.ok(html.includes(srv.token));
  const manifest = await (await fetch(srv.url + "/manifest.webmanifest")).json();
  assert.equal(manifest.display, "standalone");

  // 3. /api/host requires bearer token.
  const unauth = await fetch(srv.url + "/api/host", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op: "hello" })
  });
  assert.equal(unauth.status, 401);

  const authHello = await fetch(srv.url + "/api/host", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + srv.token },
    body: JSON.stringify({ op: "hello" })
  });
  assert.equal(authHello.status, 200);
  const helloData = await authHello.json();
  assert.equal(helloData.root, root);

  // 4. /api/ingest rejects unknown origin, accepts companion extension origin.
  const badIngest = await fetch(srv.url + "/api/ingest", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
    body: JSON.stringify({ archive: { key: "claude:x", messages: [] } })
  });
  assert.equal(badIngest.status, 401);

  const goodIngest = await fetch(srv.url + "/api/ingest", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: extOrigin },
    body: JSON.stringify({
      archive: {
        key: "claude:abc123",
        provider: "claude",
        conversation: { title: "Test compagnon" },
        messages: [{ id: "m1", role: "user", text: "Bonjour" }],
        updatedAt: "2026-12-25T03:00:00.000Z"
      }
    })
  });
  assert.equal(goodIngest.status, 200);
  const ingested = await goodIngest.json();
  assert.equal(ingested.ok, true);
  const indexOnDisk = JSON.parse(readFileSync(join(root, "index.json"), "utf8"));
  assert.equal(indexOnDisk["claude:abc123"].title, "Test compagnon");
  const convOnDisk = JSON.parse(readFileSync(join(root, ingested.folder, "conversation.json"), "utf8"));
  assert.equal(convOnDisk.messages[0].text, "Bonjour");
});

test("central.ts and keys.ts work without chrome.* in local web app mode", async t => {
  const root = mkdtempSync(join(tmpdir(), "brinfolio-client-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dist = fakeDist(t);
  const srv = await createLocalServer({ port: 0, root, dist, watchDisk: false });
  t.after(() => srv.close());

  const dom = new JSDOM("<!doctype html><body></body>", { url: srv.url });
  const prevWin = globalThis.window;
  const prevLS = globalThis.localStorage;
  const prevChrome = globalThis.chrome;
  globalThis.window = dom.window;
  globalThis.localStorage = dom.window.localStorage;
  globalThis.chrome = undefined;
  dom.window.__BRINFOLIO_APP__ = { token: srv.token, url: srv.url, root };

  try {
    const host = await central.openHost();
    assert.equal(host.root, root);
    assert.ok(host.version >= 8);
    const { index } = await host.request("index");
    assert.deepEqual(index, {});
    host.close();

    // API keys fall back to localStorage cleanly without chrome.storage.local.
    await keys.setEngineKey("eng-1", "sk-test-123");
    assert.equal(await keys.engineKey("eng-1"), "sk-test-123");
    await keys.forgetEngineKey("eng-1");
    assert.equal(await keys.engineKey("eng-1"), undefined);
  } finally {
    globalThis.window = prevWin;
    globalThis.localStorage = prevLS;
    globalThis.chrome = prevChrome;
  }
});
