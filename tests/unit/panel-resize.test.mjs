import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { loadModule } from "./bundle.mjs";

const { attachPanelResize, clampPanelWidth, PANEL_MIN_WIDTH } = await loadModule("src/views/library/panel-resize.ts");

test("clampPanelWidth bounds panel width between minimum and viewport limits", () => {
  assert.equal(clampPanelWidth(120, 1400), PANEL_MIN_WIDTH);
  assert.equal(clampPanelWidth(460, 1400), 460);
  // 72% of 1400 = 1008, 1400 - 320 = 1080 -> max 1008
  assert.equal(clampPanelWidth(1200, 1400), 1008);
  // On a narrow 600px viewport, 600 - 320 = 280 -> max 280
  assert.equal(clampPanelWidth(500, 600), 280);
});

test("attachPanelResize supports keyboard resize, persistence, and double-click reset", () => {
  const dom = new JSDOM(`<!doctype html><body><section id="reader"><aside id="reader-analyst"></aside></section></body>`, {
    url: "https://brinfolio.local/"
  });
  Object.defineProperty(dom.window, "innerWidth", { value: 1400, configurable: true });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.localStorage = dom.window.localStorage;

  const reader = dom.window.document.getElementById("reader");
  const panel = dom.window.document.getElementById("reader-analyst");
  panel.getBoundingClientRect = () => ({ width: 420, height: 600, top: 0, left: 980, right: 1400, bottom: 600, x: 980, y: 0, toJSON() {} });

  const api = attachPanelResize(reader);
  assert.equal(reader.querySelector(".panel-resize-handle"), api.handle);
  assert.equal(api.getWidth(), undefined);

  // ArrowLeft widens the right panel by 28px.
  api.handle.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  assert.equal(api.getWidth(), 448);
  assert.equal(reader.style.getPropertyValue("--reader-panel-width"), "448px");
  assert.equal(dom.window.localStorage.getItem("brinfolio.reader.panel-width"), "448");

  // ArrowRight narrows it back by 28px.
  api.handle.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  assert.equal(api.getWidth(), 420);
  assert.equal(reader.style.getPropertyValue("--reader-panel-width"), "420px");

  // Re-attaching restores persisted width.
  const api2 = attachPanelResize(reader);
  assert.equal(api2.getWidth(), 420);
  assert.equal(reader.style.getPropertyValue("--reader-panel-width"), "420px");

  // Double-click resets to default width.
  api2.handle.dispatchEvent(new dom.window.MouseEvent("dblclick", { bubbles: true }));
  assert.equal(api2.getWidth(), undefined);
  assert.equal(reader.style.getPropertyValue("--reader-panel-width"), "");
  assert.equal(dom.window.localStorage.getItem("brinfolio.reader.panel-width"), null);

  dom.window.close();
});
