import assert from "node:assert/strict";
import { before, test } from "node:test";
import { JSDOM } from "jsdom";
import { loadModule } from "./bundle.mjs";

let integrity;
let dialogMod;

before(async () => {
  integrity = await loadModule("src/data/integrity.ts");
  dialogMod = await loadModule("src/views/library/integrity-dialog.ts");
});

const msg = (id, index, role, text) => ({
  id, index, role, text, markdown: text, html: "<p>" + text + "</p>",
  sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: []
});

const storedArchive = (key, messages, extra = {}) => ({
  schemaVersion: "2.0.0",
  provider: key.split(":")[0],
  key,
  createdAt: "2026-12-10T10:00:00.000Z",
  updatedAt: "2026-12-20T10:00:00.000Z",
  revisions: [],
  conversation: { title: "Ma conversation", url: "https://chatgpt.com/c/" + key.split(":")[1], exportedAt: "2026-12-20T10:00:00.000Z", ...(extra.conversation ?? {}) },
  messages,
  sources: [],
  attachments: extra.attachments ?? [],
  artifacts: [],
  diagnostics: {
    status: "complete",
    provider: key.split(":")[0],
    messageCount: messages.length,
    sourceCount: 0,
    attachmentCount: (extra.attachments ?? []).length,
    artifactCount: 0,
    warnings: [],
    ...(extra.diagnostics ?? {})
  },
  ...extra
});

test("auditArchive detects healthy, warning, and corrupted archives locally", () => {
  const clean = storedArchive("chatgpt:ok", [msg("m1", 0, "user", "Bonjour"), msg("m2", 1, "assistant", "Salut")]);
  assert.equal(integrity.auditArchive(clean).status, "ok");

  const empty = storedArchive("chatgpt:empty", []);
  const emptyReport = integrity.auditArchive(empty);
  assert.equal(emptyReport.status, "corrupted");
  assert.ok(emptyReport.issues.some(i => i.code === "empty"));

  const dup = storedArchive("chatgpt:dup", [msg("m1", 0, "user", "A"), msg("m1", 1, "assistant", "B")]);
  assert.equal(integrity.auditArchive(dup).status, "corrupted");
  assert.ok(integrity.auditArchive(dup).issues.some(i => i.code === "duplicate-ids"));

  const warn = storedArchive("gemini:warn", [msg("m1", 0, "user", ""), msg("m2", 5, "assistant", "Réponse")], {
    attachments: [{ id: "image-1", status: "failed", warnings: [] }]
  });
  const warnReport = integrity.auditArchive(warn);
  assert.equal(warnReport.status, "warning");
  assert.deepEqual(warnReport.issues.map(i => i.code), ["empty-messages", "broken-order", "failed-media"]);
});

test("compareWithSite detects missing, extra, modified, and reordered messages, and blocks unsafe captures", () => {
  const local = storedArchive("chatgpt:1", [
    msg("m1", 0, "user", "Question 1"),
    msg("foreign", 1, "assistant", "Message d’un autre fil"),
    msg("m2", 2, "assistant", "Réponse tronqu")
  ]);
  const site = storedArchive("chatgpt:1", [
    msg("m1", 0, "user", "Question 1"),
    msg("m2", 1, "assistant", "Réponse complète"),
    msg("m3", 2, "user", "Question 2")
  ]);
  const diff = integrity.compareWithSite(local, site);
  assert.equal(diff.status, "diverged");
  assert.equal(diff.safeToRepair, true);
  assert.equal(diff.missingOnLocal, 1);
  assert.equal(diff.extraOnLocal, 1);
  assert.equal(diff.modified, 1);

  // Identical site
  const same = integrity.compareWithSite(site, site);
  assert.equal(same.status, "ok");
  assert.equal(same.safeToRepair, false);

  // Guardrail: empty or failed site capture is never safe to repair
  const failedSite = storedArchive("chatgpt:1", [], { diagnostics: { status: "failed" } });
  const unsafe = integrity.compareWithSite(local, failedSite);
  assert.equal(unsafe.status, "unsafe");
  assert.equal(unsafe.safeToRepair, false);

  // Guardrail: partial site capture that would drop local messages is blocked
  const partialSite = storedArchive("chatgpt:1", [msg("m1", 0, "user", "Question 1")], { diagnostics: { status: "partial" } });
  const partialUnsafe = integrity.compareWithSite(local, partialSite);
  assert.equal(partialUnsafe.status, "unsafe");
  assert.equal(partialUnsafe.safeToRepair, false);
});

test("repairArchiveFromSite replaces messages while preserving Brinfolio metadata and downloaded attachments", () => {
  const local = storedArchive("chatgpt:1", [
    msg("m1", 0, "user", "Q1"),
    msg("foreign", 1, "assistant", "Intrus")
  ], {
    folderId: "folder-1",
    tags: ["projet", "important"],
    conversation: { title: "Mon titre renommé", providerTitle: "Titre site", url: "https://chatgpt.com/c/1", exportedAt: "2026-12-20T10:00:00.000Z" },
    brins: [{ id: "b1", messageId: "m1", quote: { exact: "Q1", prefix: "", suffix: "" }, markdown: "Q1", createdAt: "2026-12-20T10:00:00.000Z", updatedAt: "2026-12-20T10:00:00.000Z" }],
    attachments: [{ id: "image-1", messageId: "m1", originalUrl: "https://img/1.png", status: "downloaded", warnings: [] }]
  });
  const site = storedArchive("chatgpt:1", [
    msg("m1", 0, "user", "Q1"),
    msg("m2", 1, "assistant", "Vraie réponse")
  ], {
    conversation: { title: "Titre site", url: "https://chatgpt.com/c/1", exportedAt: "2026-12-23T10:00:00.000Z" }
  });

  const repaired = integrity.repairArchiveFromSite(local, site, "2026-12-23T12:00:00.000Z");
  assert.deepEqual(repaired.messages.map(m => m.id), ["m1", "m2"]);
  assert.equal(repaired.folderId, "folder-1");
  assert.deepEqual(repaired.tags, ["projet", "important"]);
  assert.equal(repaired.conversation.title, "Mon titre renommé");
  assert.equal(repaired.brins?.length, 1);
  assert.equal(repaired.attachments.length, 1);
  assert.equal(repaired.attachments[0].status, "downloaded");
  assert.equal(repaired.updatedAt, "2026-12-23T12:00:00.000Z");
});

test("openIntegrityDialog shows local report, compares with site, and repairs only selected archives", async () => {
  const dom = new JSDOM("<!doctype html><body><dialog id='d'></dialog></body>");
  const prevDoc = globalThis.document;
  globalThis.document = dom.window.document;
  const dialog = dom.window.document.getElementById("d");
  dialog.showModal = function () { this.open = true; };
  dialog.close = function () { this.open = false; };

  try {
    const a1 = storedArchive("chatgpt:1", [msg("m1", 0, "user", "Q1"), msg("bad", 1, "assistant", "Corrompu")]);
    const a2 = storedArchive("gemini:2", [msg("g1", 0, "user", "Salut"), msg("g2", 1, "assistant", "Bonjour")]);
    const store = new Map([[a1.key, a1], [a2.key, a2]]);
    const summaries = [
      { key: a1.key, provider: "chatgpt", title: "Conv 1", url: a1.conversation.url, createdAt: a1.createdAt, updatedAt: a1.updatedAt, messageCount: 2, imageCount: 0, fileCount: 0, sizeBytes: 100 },
      { key: a2.key, provider: "gemini", title: "Conv 2", url: a2.conversation.url, createdAt: a2.createdAt, updatedAt: a2.updatedAt, messageCount: 2, imageCount: 0, fileCount: 0, sizeBytes: 100 }
    ];
    let repairedCount = 0;

    await dialogMod.openIntegrityDialog(dialog, {
      summaries,
      readArchive: async key => store.get(key),
      saveArchive: async next => { store.set(next.key, next); return summaries[0]; },
      createSession: () => ({
        inspect: async summary => {
          if (summary.key === a1.key) {
            return { status: "captured", archive: storedArchive(a1.key, [msg("m1", 0, "user", "Q1"), msg("m2", 1, "assistant", "Réponse saine")]) };
          }
          return { status: "captured", archive: a2 };
        },
        stop: () => {},
        close: async () => {}
      }),
      onRepaired: count => { repairedCount = count; }
    });

    assert.equal(dialog.open, true);
    assert.equal(dialog.querySelector(".integrity-repair").disabled, true, "repair disabled before site verification");

    // Run site comparison
    dialog.querySelector(".integrity-check-site").click();
    await new Promise(resolve => setTimeout(resolve, 40));

    const repairBtn = dialog.querySelector(".integrity-repair");
    assert.equal(repairBtn.disabled, false);
    assert.equal(repairBtn.textContent, "Réparer la sélection (1)");
    assert.equal(dialog.querySelector('[data-key="chatgpt:1"] .integrity-badge').textContent, "Différences avec le site");
    assert.equal(dialog.querySelector('[data-key="gemini:2"] .integrity-badge').textContent, "Conforme au site");

    // Approve repair
    repairBtn.click();
    await new Promise(resolve => setTimeout(resolve, 40));

    assert.equal(repairedCount, 1);
    assert.deepEqual(store.get(a1.key).messages.map(m => m.id), ["m1", "m2"]);
    assert.equal(dialog.querySelector('[data-key="chatgpt:1"] .integrity-badge').textContent, "Réparée");
    assert.equal(repairBtn.disabled, true);

    // Single-conversation mode uses singular labels and hides batch controls.
    await dialogMod.openIntegrityDialog(dialog, {
      summaries: [summaries[0]],
      readArchive: async key => store.get(key),
      saveArchive: async next => { store.set(next.key, next); return summaries[0]; },
      onRepaired: () => {}
    });
    assert.equal(dialog.querySelector("#integrity-title").textContent, "Intégrité de l’archive");
    assert.equal(dialog.querySelector(".integrity-check-site").textContent, "Vérifier sur ChatGPT");
    assert.equal(dialog.querySelector(".integrity-only-issues").hidden, true);
    assert.equal(dialog.querySelector(".integrity-repair").textContent, "Réparer l’archive");
  } finally {
    globalThis.document = prevDoc;
    dom.window.close();
  }
});
