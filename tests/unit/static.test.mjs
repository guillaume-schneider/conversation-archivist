import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import test from "node:test";

test("manifest keeps permissions minimal and CSP local", () => {
  const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
  assert.deepEqual(manifest.permissions, ["activeTab", "scripting"]);
  const sites = ["https://chatgpt.com/*", "https://claude.ai/*", "https://gemini.google.com/*"];
  assert.deepEqual(manifest.host_permissions, [...sites, "https://lh3.googleusercontent.com/*"]);
  assert.deepEqual(manifest.content_scripts[0].matches, sites);
  assert.match(manifest.content_security_policy.extension_pages, /script-src 'self'/);
  assert.doesNotMatch(manifest.content_security_policy.extension_pages, /https:\/\/(?!chatgpt\.com|claude\.ai|lh3\.googleusercontent\.com)/);
});

test("required source layout exists", () => {
  for (const path of [
    "src/adapters/chatgpt-adapter.ts",
    "src/adapters/claude-adapter.ts",
    "src/adapters/gemini-adapter.ts",
    "src/export/zip-exporter.ts",
    "src/diagnostics/extraction-report.ts",
    "docs/schema.md",
    "docs/selectors.md"
  ]) {
    assert.equal(existsSync(path), true, `${path} missing`);
  }
});

test("zip exporter is implemented without remote runtime dependency", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  assert.equal(pkg.dependencies, undefined);
  const zip = readFileSync("src/export/zip-exporter.ts", "utf8");
  assert.match(zip, /0x04034b50/);
  assert.match(zip, /crc32/);
});
