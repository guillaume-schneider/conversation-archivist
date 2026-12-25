import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { JSDOM } from "jsdom";
import { bundleCode, loadModule } from "./bundle.mjs";

const bundles = {};
let filters;
let groups;

before(async () => {
  filters = await loadModule("src/views/library/list-filters.ts");
  groups = await loadModule("src/views/library/list-groups.ts");
  for (const name of ["background/service-worker", "views/library/library"]) bundles[name] = await bundleCode(name, "iife");
});

const summary = (key, provider, title, extra = {}) => ({
  key, provider, title, url: "https://example.test/" + key,
  createdAt: "2026-12-20T10:00:00.000Z", updatedAt: "2026-12-20T10:00:00.000Z",
  messageCount: 2, imageCount: 0, fileCount: 0, sizeBytes: 1000,
  ...extra
});

const archive = (key, provider, title, texts, extra = {}) => {
  const updatedAt = extra.updatedAt ?? "2026-12-23T10:00:00.000Z";
  const messages = texts.map((text, index) => ({
    id: key + "-m" + index, index, role: index % 2 ? "assistant" : "user", text, markdown: text, html: "<p>" + text + "</p>",
    sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: []
  }));
  const urls = {
    chatgpt: "https://chatgpt.com/c/",
    claude: "https://claude.ai/chat/",
    gemini: "https://gemini.google.com/app/",
    brinfolio: "https://brinfolio.local/c/"
  };
  return {
    schemaVersion: "1.0.0", provider, key, createdAt: updatedAt, updatedAt, revisions: [],
    conversation: { title, url: (urls[provider] ?? "https://example.test/") + key.split(":")[1], exportedAt: updatedAt },
    messages, sources: [], attachments: extra.attachments ?? [], artifacts: [],
    diagnostics: { status: "complete", provider, messageCount: messages.length, sourceCount: 0, attachmentCount: (extra.attachments ?? []).length, artifactCount: 0, warnings: [] },
    ...extra
  };
};

test("filterListItems filters by sources, properties, and period", () => {
  const now = new Date("2026-12-23T15:00:00.000Z");
  const items = [
    summary("gemini:1", "gemini", "Gemini images", { imageCount: 3, updatedAt: "2026-12-23T12:00:00.000Z" }),
    summary("chatgpt:1", "chatgpt", "ChatGPT files", { fileCount: 1, brinCount: 2, updatedAt: "2026-12-18T12:00:00.000Z" }),
    summary("claude:1", "claude", "Claude analyst", { updatedAt: "2026-12-01T12:00:00.000Z" }),
    summary("brinfolio:1", "brinfolio", "Old Brinfolio", { updatedAt: "2025-11-01T12:00:00.000Z" }),
    {
      consultation: { id: "c1", turns: [{ createdAt: "2026-12-22T12:00:00.000Z", question: "Compare", answers: [], analysis: [{ createdAt: "2026-12-22T12:05:00.000Z", question: "Bilan", answers: [] }] }] },
      title: "Compare", provider: "Consultation", participants: ["chatgpt", "claude"],
      sources: [summary("chatgpt:s", "chatgpt", "Source", { imageCount: 1 })],
      sizeBytes: 500, createdAt: "2026-12-22T12:00:00.000Z", updatedAt: "2026-12-22T12:05:00.000Z"
    }
  ];
  const dialogues = new Map([["claude:1", { key: "claude:1", updatedAt: "2026-12-01T12:00:00.000Z", turns: [{ createdAt: "2026-12-01T12:00:00.000Z", question: "Analyse", archiveVersion: "2026-12-01T12:00:00.000Z", answers: [] }] }]]);
  const keys = list => list.map(item => "consultation" in item ? item.consultation.id : item.key);

  assert.deepEqual(keys(filters.filterListItems(items, { ...filters.EMPTY_FILTERS, sources: ["gemini", "claude"] }, dialogues, now)), ["gemini:1", "claude:1", "c1"]);
  assert.deepEqual(keys(filters.filterListItems(items, { ...filters.EMPTY_FILTERS, type: "consultations" }, dialogues, now)), ["c1"]);
  assert.deepEqual(keys(filters.filterListItems(items, { ...filters.EMPTY_FILTERS, type: "conversations", sources: ["claude"] }, dialogues, now)), ["claude:1"]);
  assert.deepEqual(keys(filters.filterListItems(items, { ...filters.EMPTY_FILTERS, images: true }, dialogues, now)), ["gemini:1", "c1"]);
  assert.deepEqual(keys(filters.filterListItems(items, { ...filters.EMPTY_FILTERS, files: true }, dialogues, now)), ["chatgpt:1"]);
  assert.deepEqual(keys(filters.filterListItems(items, { ...filters.EMPTY_FILTERS, brins: true }, dialogues, now)), ["chatgpt:1"]);
  assert.deepEqual(keys(filters.filterListItems(items, { ...filters.EMPTY_FILTERS, analyst: true }, dialogues, now)), ["claude:1", "c1"]);
  assert.deepEqual(keys(filters.filterListItems(items, { ...filters.EMPTY_FILTERS, period: "today" }, dialogues, now)), ["gemini:1"]);
  assert.deepEqual(keys(filters.filterListItems(items, { ...filters.EMPTY_FILTERS, period: "7d" }, dialogues, now)), ["gemini:1", "chatgpt:1", "c1"]);
  assert.deepEqual(keys(filters.filterListItems(items, { ...filters.EMPTY_FILTERS, period: "30d" }, dialogues, now)), ["gemini:1", "chatgpt:1", "claude:1", "c1"]);
  assert.deepEqual(keys(filters.filterListItems(items, { ...filters.EMPTY_FILTERS, period: "year" }, dialogues, now)), ["gemini:1", "chatgpt:1", "claude:1", "c1"]);
  assert.deepEqual(keys(filters.filterListItems(items, { ...filters.EMPTY_FILTERS, images: true, analyst: true }, dialogues, now)), ["c1"]);

  // URL round-trip
  const params = new URLSearchParams();
  filters.writeFiltersToParams(params, { type: "consultations", sources: ["gemini", "claude"], images: true, files: false, analyst: true, brins: false, period: "7d" });
  assert.equal(params.toString(), "type=consultations&source=gemini%2Cclaude&images=1&analyst=1&period=7d");
  assert.deepEqual(filters.filtersFromParams(params), { type: "consultations", sources: ["gemini", "claude"], images: true, files: false, analyst: true, brins: false, period: "7d" });
  assert.deepEqual(filters.filtersFromParams(new URLSearchParams("type=bogus&source=consultation,chatgpt&period=nope")), { ...filters.EMPTY_FILTERS, sources: ["chatgpt"] });
});

test("renderListFilters shows top 5 sources with an expandable searchable vertical list for overflow", () => {
  const dom = new JSDOM("<!doctype html><body><button id='t'></button><span id='b'></span><div id='p'></div><div id='a'></div></body>");
  const prevDoc = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    const many = ["chatgpt", "claude", "gemini", "claude-code", "brinfolio", "ollama-qwen"].map((provider, i) =>
      summary(`${provider}:${i}`, provider, `Conv ${i}`)
    );
    const knownEngines = [
      { id: "relay:chatgpt", name: "ChatGPT", kind: "relay", site: "chatgpt" },
      { id: "eng-mistral", name: "Mistral API", kind: "openai" },
      { id: "eng-qwen", name: "Qwen3 14B local", kind: "openai" }
    ];
    const popover = dom.window.document.getElementById("p");
    filters.renderListFilters(
      { toggle: dom.window.document.getElementById("t"), badge: dom.window.document.getElementById("b"), popover, activeBar: dom.window.document.getElementById("a") },
      many, filters.EMPTY_FILTERS, new Map(), () => {}, undefined, knownEngines
    );
    // Collapsed: top 5 pills + "+ 3 autres…" button
    assert.equal(popover.querySelectorAll("[data-filter-source]").length, 5, "only top 5 pills shown initially");
    const moreBtn = popover.querySelector(".filter-more-btn");
    assert.ok(moreBtn, "+ N autres… button shown");
    assert.equal(moreBtn.textContent, "+ 3 autres…");

    // Expand to vertical searchable list
    moreBtn.click();
    assert.ok(popover.querySelector('[data-filter-source="eng-mistral"]'), "configured custom engine appears in expanded list");
    assert.ok(popover.querySelector('[data-filter-source="eng-qwen"]'), "configured local engine appears in expanded list");
    assert.equal(popover.querySelector('[data-filter-source="relay:chatgpt"]'), null, "implicit relay engine is not duplicated");
    const searchInput = popover.querySelector(".filter-source-search");
    assert.ok(searchInput, "search input shown when expanded");
    assert.ok(popover.querySelector(".filter-source-list"), "vertical scrollable list shown");
    searchInput.value = "mistral";
    searchInput.dispatchEvent(new dom.window.Event("input"));
    const visible = [...popover.querySelectorAll(".filter-source-row")].filter(el => !el.hidden).map(el => el.dataset.filterSource);
    assert.deepEqual(visible, ["eng-mistral"]);

    // Collapse back to top 5
    popover.querySelector(".filter-more-link").click();
    assert.equal(popover.querySelectorAll("[data-filter-source]").length, 5);
  } finally {
    globalThis.document = prevDoc;
    dom.window.close();
  }
});

test("the archives page filters the list by source, property, and search together", async t => {
  const factory = new IDBFactory();
  const worker = new JSDOM("", { runScripts: "outside-only" }).window;
  t.after(() => worker.close());
  const listeners = [];
  Object.assign(worker, { indexedDB: factory, IDBKeyRange, structuredClone });
  worker.chrome = { runtime: { id: "archivist", onMessage: { addListener(fn) { listeners.push(fn); } } } };
  worker.eval(bundles["background/service-worker"]);
  const save = item => new Promise(resolve => {
    for (const fn of listeners) if (fn({ type: "ARCHIVIST_LIBRARY_SAVE", archive: item, dropped: [] }, { id: "archivist", origin: new URL(item.conversation.url).origin }, resolve) === true) return;
  });

  const nowIso = new Date().toISOString();
  await save(archive("gemini:one", "gemini", "Voyage Kyoto", ["Que voir à Kyoto ?", "Des temples."], {
    updatedAt: nowIso,
    attachments: [{ id: "image-1", mimeType: "image/png", status: "downloaded", warnings: [] }]
  }));
  await save(archive("chatgpt:two", "chatgpt", "Budget Kyoto", ["Combien pour Kyoto ?", "Environ 2000 euros."], {
    updatedAt: nowIso
  }));
  await save(archive("claude:three", "claude", "Recette ramen", ["Recette simple ?", "Bouillon et nouilles."], {
    updatedAt: "2024-01-10T10:00:00.000Z"
  }));

  const page = new JSDOM(readFileSync("src/views/library/library.html"), { url: "https://archivist.test/src/library/library.html", runScripts: "outside-only", pretendToBeVisual: true }).window;
  t.after(() => page.close());
  Object.assign(page, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File });
  page.URL.createObjectURL = () => "blob:x";
  page.URL.revokeObjectURL = () => {};
  page.eval(bundles["views/library/library"]);
  const doc = page.document;
  const until = async (check, label) => {
    const deadline = Date.now() + 4000;
    while (!check()) {
      assert.ok(Date.now() < deadline, typeof label === "function" ? label() : label);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  const titles = () => [...doc.querySelectorAll("#archives .archive .title")].map(node => node.textContent);

  await until(() => titles().length === 3, "three archives listed");
  const filterWrap = doc.getElementById("filter-wrap");
  const filterToggle = doc.getElementById("filter-toggle");
  const filterBadge = doc.getElementById("filter-badge");
  const popover = doc.getElementById("filter-popover");
  const activeBar = doc.getElementById("active-filters");

  // Clean at rest: popover closed, no active-filters strip, no badge.
  assert.equal(filterWrap.hidden, false);
  assert.equal(popover.hidden, true);
  assert.equal(activeBar.hidden, true);
  assert.equal(filterBadge.hidden, true);

  // Open popover, check sections, close with Escape, reopen.
  filterToggle.click();
  assert.equal(popover.hidden, false);
  assert.equal(filterToggle.getAttribute("aria-expanded"), "true");
  assert.ok(popover.querySelector('[data-filter-source="chatgpt"]'));
  assert.ok(popover.querySelector('[data-filter-source="claude"]'));
  assert.ok(popover.querySelector('[data-filter-source="gemini"]'));
  assert.ok(popover.querySelector('[data-filter-prop="images"]'));
  assert.equal(popover.querySelector('[data-filter-prop="files"]'), null, "only relevant property chips are shown");
  page.document.dispatchEvent(new page.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(popover.hidden, true);
  assert.equal(filterToggle.getAttribute("aria-expanded"), "false");

  // Reopen and filter by source: ChatGPT
  filterToggle.click();
  popover.querySelector('[data-filter-source="chatgpt"]').click();
  await until(() => titles().join() === "Budget Kyoto", () => "chatgpt filter: " + titles().join());
  assert.equal(doc.getElementById("search-count").textContent, "1 conversation sur 3");
  assert.equal(filterBadge.hidden, false);
  assert.equal(filterBadge.textContent, "1");
  assert.equal(activeBar.hidden, false);
  assert.ok(activeBar.querySelector('[data-active-source="chatgpt"]'));

  // Multi-select source: add Gemini
  popover.querySelector('[data-filter-source="gemini"]').click();
  await until(() => titles().length === 2, () => "chatgpt + gemini: " + titles().join());
  assert.equal(doc.getElementById("search-count").textContent, "2 conversations sur 3");
  assert.equal(filterBadge.textContent, "2");

  // Combine with "Avec images"
  popover.querySelector('[data-filter-prop="images"]').click();
  await until(() => titles().join() === "Voyage Kyoto", () => "with images: " + titles().join());
  assert.equal(filterBadge.textContent, "3");

  // Remove one active filter directly from the active-filters strip
  activeBar.querySelector('[data-active-source="chatgpt"]').click();
  await until(() => filterBadge.textContent === "2", "removed chatgpt chip");
  assert.equal(activeBar.querySelector('[data-active-source="chatgpt"]'), null);

  // Combine with text search
  const field = doc.getElementById("search");
  const type = value => { field.value = value; field.dispatchEvent(new page.Event("input")); };
  type("kyoto");
  await until(() => doc.getElementById("search-count").textContent.includes("passage"), "search + filters match");
  assert.deepEqual(titles(), ["Voyage Kyoto"]);

  // Search that doesn't match the filtered subset
  type("ramen");
  await until(() => titles().length === 0, "search + filters no match");
  assert.equal(doc.getElementById("search-count").textContent, "Aucune archive ne contient « ramen » avec ces filtres.");

  // Reset all filters while keeping search finds the Claude archive
  activeBar.querySelector(".filter-reset").click();
  await until(() => titles().join() === "Recette ramen", () => "after reset: " + titles().join());
  assert.equal(activeBar.hidden, true);
  assert.equal(filterBadge.hidden, true);

  // Clear search and filter by period ("today")
  type("");
  await until(() => titles().length === 3, "all three back");
  popover.querySelector('[data-filter-period="today"]').click();
  await until(() => titles().length === 2, () => "today period: " + titles().join());
  assert.ok(!titles().includes("Recette ramen"), "2024 archive excluded by today filter");
  activeBar.querySelector('[data-active-period="today"]').click();
  await until(() => titles().length === 3, "period cleared");

  // Clicking a row's provider badge filters by that source without opening the reader, and persists in URL
  const claudeBadge = [...doc.querySelectorAll("#archives .archive")].find(el => el.querySelector(".title").textContent === "Recette ramen").querySelector(".provider");
  claudeBadge.click();
  await until(() => titles().join() === "Recette ramen", () => "provider badge click: " + titles().join());
  assert.equal(doc.getElementById("reader").hidden, true, "did not open reader");
  assert.ok(activeBar.querySelector('[data-active-source="claude"]'));
  assert.equal(new URL(page.location.href).searchParams.get("source"), "claude", "persisted in URL");

  // Clear filter, test quick sort inside popover, and test '/' shortcut to focus search
  activeBar.querySelector('[data-active-source="claude"]').click();
  await until(() => titles().length === 3, "cleared filter");
  assert.equal(page.location.search, "", "URL cleaned when filters cleared");
  popover.querySelector('[data-filter-sort="title"]').click();
  await until(() => titles().join() === "Budget Kyoto,Recette ramen,Voyage Kyoto", () => "sorted by title: " + titles().join());
  assert.equal(doc.getElementById("list-sort").value, "title", "synced with settings sort");

  doc.body.dispatchEvent(new page.KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }));
  assert.equal(doc.activeElement, field, "'/' shortcut focuses the search input");
});

test("dateGroupLabel buckets dates chronologically in French", () => {
  const now = new Date("2026-12-23T15:00:00.000Z");
  assert.equal(groups.dateGroupLabel("2026-12-23T10:00:00.000Z", now), "Aujourd’hui");
  assert.equal(groups.dateGroupLabel("2026-12-22T10:00:00.000Z", now), "Hier");
  assert.equal(groups.dateGroupLabel("2026-12-19T10:00:00.000Z", now), "Cette semaine");
  assert.equal(groups.dateGroupLabel("2026-12-02T10:00:00.000Z", now), "Ce mois-ci");
  assert.equal(groups.dateGroupLabel("2026-10-15T10:00:00.000Z", now), "Octobre");
  assert.equal(groups.dateGroupLabel("2025-11-15T10:00:00.000Z", now), "Novembre 2025");
});
