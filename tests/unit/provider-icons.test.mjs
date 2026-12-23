import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { loadModule } from "./bundle.mjs";

const { providerIcon } = await loadModule("shared/provider-icons");

test("the six web providers use distinct local vector logos", () => {
  const paths = new Set();
  for (const provider of ["chatgpt", "claude", "gemini", "deepseek", "perplexity", "mistral"]) {
    const markup = providerIcon(provider);
    const dom = new JSDOM(markup);
    try {
      const svg = dom.window.document.querySelector("svg.provider-icon");
      assert.ok(svg, provider);
      assert.equal(svg.getAttribute("viewBox"), "0 0 24 24");
      const path = svg.querySelector("path");
      assert.ok(path?.getAttribute("d"), provider);
      assert.equal(svg.querySelector("text"), null);
      assert.equal(svg.querySelector("image, use, script"), null);
      paths.add(path.getAttribute("d"));
    } finally { dom.window.close(); }
  }
  assert.equal(paths.size, 6);
});
