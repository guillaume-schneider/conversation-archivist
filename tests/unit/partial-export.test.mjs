import assert from "node:assert/strict";
import { before, test } from "node:test";
import { JSDOM } from "jsdom";
import { unzipSync, strFromU8 } from "fflate";
import { loadModule } from "./bundle.mjs";

const modules = {};
before(async () => {
  for (const name of [
    "views/export/partial-export",
    "views/export/ai-exporter",
    "views/export/markdown-exporter",
    "views/export/html-exporter",
    "views/export/json-exporter",
    "views/export/zip-exporter",
    "views/library/export-picker"
  ]) {
    modules[name] = await loadModule(name);
  }
});

const msg = (index, id, role, text, extra = {}) => ({
  id,
  index,
  role,
  text,
  markdown: text,
  html: `<p>${text}</p>`,
  sourceRefs: [],
  attachmentRefs: [],
  artifactRefs: [],
  warnings: [],
  ...extra
});

const sampleArchive = () => ({
  schemaVersion: "2.0.0",
  provider: "claude",
  key: "claude:partial",
  createdAt: "2026-12-20T10:00:00.000Z",
  updatedAt: "2026-12-20T10:30:00.000Z",
  revisions: [],
  conversation: {
    title: "Architecture d’export",
    url: "https://claude.ai/chat/partial",
    exportedAt: "2026-12-20T10:30:00.000Z"
  },
  messages: [
    msg(0, "m1", "user", "Question initiale", { attachmentRefs: ["att1"] }),
    msg(1, "m2", "assistant", "Réponse importante avec source", { sourceRefs: ["s2"], artifactRefs: ["art2"] }),
    msg(2, "m3", "user", "Précision intermédiaire"),
    msg(3, "m4", "assistant", "Conclusion retenue", { sourceRefs: ["s4"] })
  ],
  sources: [
    { id: "s2", messageId: "m2", title: "Doc deux", url: "https://example.test/2", extractionMethod: "anchor", warnings: [] },
    { id: "s4", messageId: "m4", title: "Doc quatre", url: "https://example.test/4", extractionMethod: "anchor", warnings: [] }
  ],
  attachments: [
    { id: "att1", messageId: "m1", filename: "brief.pdf", status: "downloaded", localPath: "assets/att1.pdf", warnings: [] }
  ],
  artifacts: [
    { id: "art2", messageId: "m2", title: "Plan", artifactType: "code", language: "ts", text: "export const ok = true;", warnings: [] }
  ],
  brins: [
    { id: "b1", messageId: "m1", createdAt: "2026-12-20T10:31:00.000Z", updatedAt: "2026-12-20T10:31:00.000Z", markdown: "Question initiale", quote: { exact: "Question initiale", prefix: "", suffix: "" } },
    { id: "b2", messageId: "m4", createdAt: "2026-12-20T10:32:00.000Z", updatedAt: "2026-12-20T10:32:00.000Z", markdown: "Conclusion retenue", quote: { exact: "Conclusion retenue", prefix: "", suffix: "" }, note: "À garder" }
  ],
  diagnostics: {
    status: "complete",
    provider: "claude",
    messageCount: 4,
    sourceCount: 2,
    attachmentCount: 1,
    artifactCount: 1,
    warnings: [
      { code: "W1", messageId: "m1", details: "warning m1" },
      { code: "W2", messageId: "m2", details: "warning m2" },
      { code: "WG", details: "warning global" }
    ]
  }
});

test("sliceArchive filters messages, related items, brins, and computes suffixes", () => {
  const { sliceArchive, excerptFilenameSuffix, excerptLabel, normalizePick } = modules["views/export/partial-export"];
  assert.deepEqual(normalizePick([4, 2, 2, 0, 99], 4), [2, 4]);

  const full = sampleArchive();
  const whole = sliceArchive(full, [1, 2, 3, 4]);
  assert.equal(whole.partial, false);
  assert.equal(whole.archive, full);

  const single = sliceArchive(full, [2]);
  assert.equal(single.partial, true);
  assert.equal(excerptFilenameSuffix(single.excerpt), "-m2");
  assert.equal(excerptLabel(single.excerpt), "Extrait : message 2 sur 4");

  const range = sliceArchive(full, [2, 3]);
  assert.equal(excerptFilenameSuffix(range.excerpt), "-m2-3");

  const disjoint = sliceArchive(full, [4, 2]);
  assert.equal(disjoint.partial, true);
  assert.deepEqual(disjoint.excerpt, { numbers: [2, 4], total: 4 });
  assert.equal(excerptFilenameSuffix(disjoint.excerpt), "-extrait");
  assert.equal(excerptLabel(disjoint.excerpt), "Extrait : messages 2 et 4 sur 4");
  assert.deepEqual(disjoint.archive.messages.map(m => m.id), ["m2", "m4"]);
  assert.deepEqual(disjoint.archive.sources.map(s => s.id), ["s2", "s4"]);
  assert.deepEqual(disjoint.archive.attachments, []);
  assert.deepEqual(disjoint.archive.artifacts.map(a => a.id), ["art2"]);
  assert.deepEqual(disjoint.archive.brins.map(b => b.id), ["b2"]);
  assert.deepEqual(disjoint.archive.diagnostics.warnings.map(w => w.code), ["W2", "WG"]);
  assert.equal(disjoint.archive.diagnostics.messageCount, 2);
});

test("Markdown, HTML, JSON, AI, and ZIP exports preserve original message numbers and excerpt metadata", async () => {
  const { sliceArchive } = modules["views/export/partial-export"];
  const { exportForAi } = modules["views/export/ai-exporter"];
  const { exportMarkdown } = modules["views/export/markdown-exporter"];
  const { exportHtml } = modules["views/export/html-exporter"];
  const { exportJson } = modules["views/export/json-exporter"];
  const { exportZip } = modules["views/export/zip-exporter"];

  const full = sampleArchive();
  const { archive, excerpt } = sliceArchive(full, [2, 4]);

  // Format IA
  const ai = exportForAi(full, { numbers: excerpt.numbers });
  assert.match(ai, /Extrait : messages 2 et 4 sur 4\./);
  assert.match(ai, /<message n="2" role="assistant">/);
  assert.match(ai, /<message n="4" role="assistant">/);
  assert.doesNotMatch(ai, /Question initiale/);

  // Markdown
  const md = exportMarkdown(archive, excerpt);
  assert.match(md, /- Extrait : messages 2 et 4 sur 4/);
  assert.match(md, /### 2\. assistant/);
  assert.match(md, /### 4\. assistant/);
  assert.match(md, /Message 4 · retenu le 2026-12-20/);
  assert.doesNotMatch(md, /Question initiale/);
  assert.doesNotMatch(md, /brief\.pdf/);

  // HTML
  const html = exportHtml(archive, excerpt);
  assert.match(html, /Extrait : messages 2 et 4 sur 4/);
  assert.match(html, /№ 2/);
  assert.match(html, /№ 4/);
  assert.match(html, /Message 4/);
  assert.doesNotMatch(html, /Question initiale/);

  // JSON
  const parsed = JSON.parse(exportJson(archive, excerpt));
  assert.deepEqual(parsed.excerpt, { messages: [2, 4], total: 4 });
  assert.deepEqual(parsed.messages.map(m => m.id), ["m2", "m4"]);

  // ZIP
  const zipBytes = await exportZip(archive, "conv-extrait", false, undefined, false, [], excerpt);
  const files = unzipSync(zipBytes);
  assert.ok(files["conv-extrait/raw/messages/m2.html"]);
  assert.ok(files["conv-extrait/raw/messages/m4.html"]);
  assert.equal(files["conv-extrait/raw/messages/m1.html"], undefined);
  assert.match(strFromU8(files["conv-extrait/conversation.md"]), /- Extrait : messages 2 et 4 sur 4/);
  assert.match(strFromU8(files["conv-extrait/conversation.html"]), /№ 4/);
  assert.deepEqual(JSON.parse(strFromU8(files["conv-extrait/conversation.json"])).excerpt, { messages: [2, 4], total: 4 });
});

test("export-picker lets the user tick messages, switch format in the bar, and export the subset", async t => {
  const { attachExportPicker } = modules["views/library/export-picker"];
  const dom = new JSDOM(`<!doctype html><div id="host"></div><span class="export">
    <select>
      <option value="zip">ZIP complet</option>
      <option value="markdown">Markdown</option>
      <option value="ai">Format IA (.md)</option>
      <option value="ai-copy">Format IA, copier</option>
      <option value="html">HTML autonome</option>
      <option value="json">JSON</option>
    </select>
    <button class="download" type="button">Exporter</button>
  </span>`);
  t.after(() => dom.window.close());
  const prevDocument = globalThis.document;
  globalThis.document = dom.window.document;
  t.after(() => { globalThis.document = prevDocument; });

  const host = dom.window.document.getElementById("host");
  const root = host.attachShadow({ mode: "open" });
  const archive = sampleArchive();
  root.innerHTML = `<div class="thread">${archive.messages.map(m => `<article id="${m.id}" class="message ${m.role}"><p>${m.text}</p></article>`).join("")}</div>`;

  const exporter = dom.window.document.querySelector(".export");
  const calls = [];
  const controller = attachExportPicker(exporter, {
    root,
    archive,
    onExport: (format, numbers, _button, withAnalyst) => {
      calls.push({ format, numbers, withAnalyst });
    }
  });

  const pickBtn = exporter.querySelector(".export-pick");
  assert.ok(pickBtn);
  pickBtn.click();

  const bar = root.querySelector(".pick-bar");
  assert.ok(bar);
  const actionBtn = bar.querySelector(".pick-join");
  const barSelect = bar.querySelector("select");
  assert.equal(actionBtn.disabled, true);
  assert.equal(actionBtn.textContent, "Exporter");

  // Switch format to ai-copy right in the bar
  barSelect.value = "ai-copy";
  barSelect.dispatchEvent(new dom.window.Event("change"));
  assert.equal(actionBtn.textContent, "Copier");

  // Tick message 2 and Shift+click message 4 -> selects [2, 3, 4]
  const boxes = root.querySelectorAll(".pick-box");
  boxes[1].click();
  boxes[3].dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, shiftKey: true }));
  assert.equal(actionBtn.disabled, false);
  assert.match(bar.querySelector(".pick-bar-said").textContent, /3 messages/);
  assert.match(bar.querySelector(".pick-bar-said").textContent, /messages 2 à 4/);

  // Confirm export
  actionBtn.click();
  assert.deepEqual(calls, [{ format: "ai-copy", numbers: [2, 3, 4], withAnalyst: false }]);
  assert.equal(root.querySelector(".pick-bar"), null);
  controller.stop();
});

test("parseMessageRanges, formatMessageRanges, and multi-range input stay synced and export on Enter", t => {
  const { parseMessageRanges, formatMessageRanges } = modules["views/export/partial-export"];
  const { attachExportPicker } = modules["views/library/export-picker"];

  assert.deepEqual(parseMessageRanges("1-3, 5, 8-10", 12), [1, 2, 3, 5, 8, 9, 10]);
  assert.deepEqual(parseMessageRanges("4 à 2; 6..7", 10), [2, 3, 4, 6, 7]);
  assert.deepEqual(parseMessageRanges("-2, 9-", 10), [1, 2, 9, 10]);
  assert.deepEqual(parseMessageRanges("", 10), []);
  assert.equal(formatMessageRanges([1, 2, 3, 5, 8, 9, 10]), "1-3, 5, 8-10");
  assert.equal(formatMessageRanges([4]), "4");
  assert.equal(formatMessageRanges([]), "");

  const dom = new JSDOM(`<!doctype html><div id="host"></div><span class="export">
    <select><option value="markdown">Markdown</option></select>
    <button class="download" type="button">Exporter</button>
  </span>`);
  t.after(() => dom.window.close());
  const prevDocument = globalThis.document;
  globalThis.document = dom.window.document;
  t.after(() => { globalThis.document = prevDocument; });

  const host = dom.window.document.getElementById("host");
  const root = host.attachShadow({ mode: "open" });
  const archive = sampleArchive();
  root.innerHTML = `<div class="thread">${archive.messages.map(m => `<article id="${m.id}" class="message ${m.role}"><p>${m.text}</p></article>`).join("")}</div>`;

  const exporter = dom.window.document.querySelector(".export");
  const calls = [];
  const controller = attachExportPicker(exporter, {
    root,
    archive,
    onExport: (format, numbers) => calls.push({ format, numbers })
  });

  // Open the bottom bar and type multiple ranges: "1-2, 4"
  exporter.querySelector(".export-pick").click();
  const ranges = root.querySelector(".pick-ranges");
  assert.ok(ranges);

  ranges.value = "1-2, 4";
  ranges.dispatchEvent(new dom.window.Event("input"));
  assert.deepEqual([...root.querySelectorAll("article.message.picked")].map(el => el.id), ["m1", "m2", "m4"]);

  // Pressing Enter in the ranges input exports immediately
  ranges.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  assert.deepEqual(calls, [{ format: "markdown", numbers: [1, 2, 4] }]);
  controller.stop();
});

test("openForIds (from left-click selection bubble) opens the bottom bar with selected messages and ranges filled", t => {
  const { attachExportPicker } = modules["views/library/export-picker"];
  const dom = new JSDOM(`<!doctype html><div id="host"></div><span class="export">
    <select>
      <option value="markdown">Markdown</option>
      <option value="ai-copy">Format IA, copier</option>
    </select>
    <button class="download" type="button">Exporter</button>
  </span>`);
  t.after(() => dom.window.close());
  const prevDocument = globalThis.document;
  globalThis.document = dom.window.document;
  t.after(() => { globalThis.document = prevDocument; });

  const host = dom.window.document.getElementById("host");
  const root = host.attachShadow({ mode: "open" });
  const archive = sampleArchive();
  root.innerHTML = `<div class="thread">${archive.messages.map(m => `<article id="${m.id}" class="message ${m.role}"><p>${m.text}</p></article>`).join("")}</div>`;

  const exporter = dom.window.document.querySelector(".export");
  const calls = [];
  const controller = attachExportPicker(exporter, {
    root,
    archive,
    onExport: (format, numbers) => calls.push({ format, numbers })
  });

  controller.openForIds(["m2", "m3", "m4"]);
  assert.deepEqual([...root.querySelectorAll("article.message.picked")].map(el => el.id), ["m2", "m3", "m4"]);
  assert.equal(root.querySelector(".pick-ranges").value, "2-4");

  // Left-click drag starting on already-picked m3 down to m4 unticks [3, 4], leaving only m2.
  const articles = [...root.querySelectorAll("article.message")];
  articles[2].dispatchEvent(new dom.window.MouseEvent("mousedown", { bubbles: true, composed: true, button: 0, buttons: 1, clientX: 10, clientY: 30 }));
  articles[3].dispatchEvent(new dom.window.MouseEvent("mousemove", { bubbles: true, composed: true, button: 0, buttons: 1, clientX: 10, clientY: 90 }));
  articles[3].dispatchEvent(new dom.window.MouseEvent("mouseup", { bubbles: true, composed: true, button: 0, buttons: 0, clientX: 10, clientY: 90 }));
  assert.deepEqual([...root.querySelectorAll("article.message.picked")].map(el => el.id), ["m2"]);
  assert.equal(root.querySelector(".pick-ranges").value, "2");

  // Left-click drag from unpicked m1 down to m3 ticks [1, 2, 3].
  articles[0].dispatchEvent(new dom.window.MouseEvent("mousedown", { bubbles: true, composed: true, button: 0, buttons: 1, clientX: 10, clientY: 10 }));
  articles[2].dispatchEvent(new dom.window.MouseEvent("mousemove", { bubbles: true, composed: true, button: 0, buttons: 1, clientX: 10, clientY: 60 }));
  articles[2].dispatchEvent(new dom.window.MouseEvent("mouseup", { bubbles: true, composed: true, button: 0, buttons: 0, clientX: 10, clientY: 60 }));
  assert.deepEqual([...root.querySelectorAll("article.message.picked")].map(el => el.id), ["m1", "m2", "m3"]);
  assert.equal(root.querySelector(".pick-ranges").value, "1-3");

  root.querySelector(".pick-join").click();
  assert.deepEqual(calls, [{ format: "markdown", numbers: [1, 2, 3] }]);
  controller.stop();
});
