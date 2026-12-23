import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import test from "node:test";

test("manifest keeps permissions minimal and CSP local", () => {
  const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
  // unlimitedStorage keeps the library's archives from being evicted when the disk fills up;
  // downloads writes their backup copy where pages may not write to disk (Brave);
  // nativeMessaging reaches the central base shared by every browser (host/), synced in an
  // offscreen document (it needs the DOM) on startup and every half hour (alarms);
  // identity signs in to Google Drive, the base reached through www.googleapis.com;
  // Google's favicon service (and gstatic.com, where it redirects) gives the site icons of
  // ChatGPT's layouts, copied into the archive by the service worker (src/capture/favicons.ts);
  // images.openai.com holds the pictures of ChatGPT's search results, read by the service worker too;
  // storage keeps the moteurs' API keys on this device (chrome.storage.local, read by no sync).
  assert.deepEqual(manifest.permissions, ["activeTab", "scripting", "unlimitedStorage", "downloads", "nativeMessaging", "offscreen", "alarms", "identity", "storage"]);
  const sites = ["https://chatgpt.com/*", "https://claude.ai/*", "https://gemini.google.com/*", "https://chat.deepseek.com/*", "https://www.perplexity.ai/*", "https://chat.mistral.ai/*"];
  assert.deepEqual(manifest.host_permissions, [...sites, "https://lh3.googleusercontent.com/*", "https://lh3.google.com/*", "https://images.openai.com/*", "https://www.googleapis.com/*", "https://www.google.com/s2/favicons*", "https://*.gstatic.com/faviconV2*"]);
  assert.deepEqual(manifest.content_scripts[0].matches, sites);
  assert.match(manifest.content_security_policy.extension_pages, /script-src 'self'/);
  // The APIs a moteur with a key may call from the archives page (src/engines/engine.ts): named
  // one by one, never « https: »; their access is asked for only when such a moteur is saved.
  const apis = [...readFileSync("src/engines/engine.ts", "utf8").match(/export const directApis = \[([^\]]+)\]/)[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
  assert.ok(apis.length >= 2 && apis.every(api => /^https:\/\/[a-z.]+$/.test(api)));
  assert.deepEqual(manifest.optional_host_permissions, apis.map(api => api + "/*"));
  const policy = manifest.content_security_policy.extension_pages;
  for (const api of apis) assert.ok(policy.includes(" " + api + " "), api);
  const named = policy.replace(new RegExp(apis.map(api => " " + api.replaceAll(".", "\\.") + "(?= )").join("|"), "g"), "");
  assert.doesNotMatch(policy, /\shttps:[\s;]/, "never every https address");
  assert.doesNotMatch(named, /https:\/\/(?!chatgpt\.com|claude\.ai|lh3\.googleusercontent\.com|lh3\.google\.com|images\.openai\.com[;\s]|www\.googleapis\.com[;\s]|www\.google\.com\/s2\/favicons[;\s]|\*\.gstatic\.com\/faviconV2;)/);
});

test("required source layout exists", () => {
  for (const path of [
    "src/capture/chatgpt/adapter.ts",
    "src/capture/claude/adapter.ts",
    "src/capture/gemini/adapter.ts",
    "src/views/export/zip-exporter.ts",
    "src/capture/extraction-report.ts",
    "docs/schema.md",
    "docs/selectors.md"
  ]) {
    assert.equal(existsSync(path), true, `${path} missing`);
  }
});

test("zip exporter is implemented without remote runtime dependency", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  assert.equal(pkg.dependencies, undefined);
  const zip = readFileSync("src/views/export/zip-exporter.ts", "utf8");
  assert.match(zip, /0x04034b50/);
  assert.match(zip, /crc32/);
});

test("exported pages carry the same theme tokens as the extension's pages", async () => {
  const block = text => text.slice(text.indexOf(":root, :host {"), text.indexOf("}", text.indexOf(":root, :host {")) + 1);
  const shared = block(readFileSync("src/shared/tokens.css", "utf8"));
  assert.ok(shared.includes("--accent:"), "tokens found");
  const { build } = await import("vite");
  const result = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, rollupOptions: {
      input: "src/views/export/reader-styles.ts", preserveEntrySignatures: "strict", output: { format: "es" }
    } }
  });
  const code = result.output.find(entry => entry.type === "chunk").code;
  const { readerStyles } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
  assert.equal(block(readerStyles).replaceAll("\r\n", "\n"), shared.replaceAll("\r\n", "\n"));
  assert.equal(readerStyles.split("--accent:").length, 2, "one theme definition");
});
