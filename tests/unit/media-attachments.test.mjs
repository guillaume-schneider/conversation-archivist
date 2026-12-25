import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { loadModule } from "./bundle.mjs";

const media = await loadModule("src/shared/media-attachments.ts");
const openai = await loadModule("src/views/library/openai-session.ts");
const anthropic = await loadModule("src/views/library/anthropic-session.ts");
const held = await loadModule("src/data/held-conversations.ts");
const htmlExporter = await loadModule("src/views/export/html-exporter.ts");
const relayContent = await loadModule("plugins/web-relay/content/relay.ts");
const picker = await loadModule("src/views/library/media-picker.ts");
const engineContext = await loadModule("src/views/library/engine-context.ts");
const consultations = await loadModule("src/views/library/consultations.ts");

const PNG_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
const PDF_BYTES = new Uint8Array(Buffer.from("%PDF-1.4\n%test\n"));
const TXT_BYTES = new Uint8Array(Buffer.from("console.log('hello');\n"));

function sampleImage() {
  return {
    id: "att-img-1",
    name: "capture.png",
    mimeType: "image/png",
    sizeBytes: PNG_BYTES.byteLength,
    kind: "image",
    base64: media.bytesToBase64(PNG_BYTES)
  };
}

function samplePdf() {
  return {
    id: "att-pdf-1",
    name: "rapport.pdf",
    mimeType: "application/pdf",
    sizeBytes: PDF_BYTES.byteLength,
    kind: "pdf",
    base64: media.bytesToBase64(PDF_BYTES)
  };
}

function sampleText() {
  return {
    id: "att-txt-1",
    name: "index.ts",
    mimeType: "text/typescript",
    sizeBytes: TXT_BYTES.byteLength,
    kind: "text",
    base64: media.bytesToBase64(TXT_BYTES),
    textContent: "console.log('hello');\n"
  };
}

test("classifyMedia & readMediaFile validate images, PDFs, text/code, and reject unsupported or oversized files", async () => {
  assert.deepEqual(media.classifyMedia("photo.png", "image/png"), { kind: "image", mimeType: "image/png" });
  assert.deepEqual(media.classifyMedia("doc.pdf", ""), { kind: "pdf", mimeType: "application/pdf" });
  assert.deepEqual(media.classifyMedia("script.py", ""), { kind: "text", mimeType: "text/plain" });
  assert.equal(media.classifyMedia("archive.exe", "application/x-msdownload"), undefined);

  const imgFile = new File([PNG_BYTES], "capture.png", { type: "image/png" });
  const imgResult = await media.readMediaFile(imgFile);
  assert.equal(imgResult.error, undefined);
  assert.equal(imgResult.attachment.kind, "image");
  assert.deepEqual(media.base64ToBytes(imgResult.attachment.base64), PNG_BYTES);

  const txtFile = new File([TXT_BYTES], "index.ts", { type: "" });
  const txtResult = await media.readMediaFile(txtFile);
  assert.equal(txtResult.error, undefined);
  assert.equal(txtResult.attachment.kind, "text");
  assert.equal(txtResult.attachment.textContent, "console.log('hello');\n");

  const badFile = new File([new Uint8Array([1, 2, 3])], "movie.mkv", { type: "video/x-matroska" });
  const badResult = await media.readMediaFile(badFile);
  assert.match(badResult.error, /Type de fichier non pris en charge/);

  const tooMany = Array.from({ length: media.MAX_ATTACHMENTS_PER_MESSAGE }, () => sampleImage());
  const limitResult = await media.readMediaFile(imgFile, tooMany);
  assert.match(limitResult.error, /Limite de/);
});

test("API payload builders format OpenAI, Ollama, and Anthropic multimodal messages", () => {
  const img = sampleImage();
  const pdf = samplePdf();
  const txt = sampleText();

  // Plain text without attachments stays a string for backwards compatibility
  assert.equal(media.toOpenAiContent("Bonjour"), "Bonjour");
  assert.equal(media.toAnthropicContent("Bonjour"), "Bonjour");

  // Text-only attachment for OpenAI stays a plain string with fenced code
  const openAiTextOnly = media.toOpenAiContent("Explique ce fichier", [txt]);
  assert.equal(typeof openAiTextOnly, "string");
  assert.match(openAiTextOnly, /Fichier joint : index\.ts/);
  assert.match(openAiTextOnly, /```ts/);
  assert.match(openAiTextOnly, /Explique ce fichier/);

  // OpenAI multimodal (text + image + PDF)
  const openAiMulti = media.toOpenAiContent("Analyse", [txt, img, pdf]);
  assert.ok(Array.isArray(openAiMulti));
  assert.equal(openAiMulti[0].type, "text");
  assert.match(openAiMulti[0].text, /index\.ts/);
  assert.equal(openAiMulti[1].type, "image_url");
  assert.equal(openAiMulti[1].image_url.url, "data:image/png;base64," + img.base64);
  assert.equal(openAiMulti[2].type, "file");
  assert.equal(openAiMulti[2].file.filename, "rapport.pdf");
  assert.equal(openAiMulti[2].file.file_data, "data:application/pdf;base64," + pdf.base64);

  // Ollama native format: raw base64 in images[]
  const ollamaMsg = media.toOllamaMessage("user", "Décris", [img, txt, pdf]);
  assert.equal(ollamaMsg.role, "user");
  assert.deepEqual(ollamaMsg.images, [img.base64]);
  assert.match(ollamaMsg.content, /index\.ts/);
  assert.match(ollamaMsg.content, /rapport\.pdf/);
  assert.match(ollamaMsg.content, /Décris/);

  // Anthropic native blocks (image + pdf document + plain-text document + text)
  const anthropicBlocks = media.toAnthropicContent("", [img, pdf, txt]);
  assert.ok(Array.isArray(anthropicBlocks));
  assert.equal(anthropicBlocks[0].type, "image");
  assert.equal(anthropicBlocks[0].source.media_type, "image/png");
  assert.equal(anthropicBlocks[0].source.data, img.base64);
  assert.equal(anthropicBlocks[1].type, "document");
  assert.equal(anthropicBlocks[1].source.media_type, "application/pdf");
  assert.equal(anthropicBlocks[1].title, "rapport.pdf");
  assert.equal(anthropicBlocks[2].type, "document");
  assert.equal(anthropicBlocks[2].source.type, "text");
  assert.equal(anthropicBlocks[2].source.data, "console.log('hello');\n");
  assert.equal(anthropicBlocks[3].type, "text");
  assert.equal(anthropicBlocks[3].text, media.DEFAULT_MEDIA_PROMPT);
});

test("OpenAiSession and AnthropicSession send attachments in their requests", async () => {
  const img = sampleImage();
  const pdf = samplePdf();
  const ledger = { check: async () => {}, add: async () => {} };

  // OpenAI-compatible API
  const openAiRequests = [];
  const openAiFetch = async (url, init = {}) => {
    openAiRequests.push({ url, body: JSON.parse(init.body) });
    return new Response("data: " + JSON.stringify({ choices: [{ delta: { content: "Vu !" } }] }) + "\n\ndata: [DONE]\n\n");
  };
  const gpt = { id: "own:gpt", name: "GPT", kind: "openai", url: "https://api.openai.com/v1", model: "gpt-4o", usesKey: true };
  const gptSession = new openai.OpenAiSession(gpt, async () => undefined, openAiFetch, async () => "sk-test", ledger);
  const gptRes = await gptSession.reply("Que vois-tu ?", () => {}, [], [img, pdf]);
  assert.equal(gptRes.status, "done");
  assert.equal(openAiRequests.length, 1);
  assert.ok(Array.isArray(openAiRequests[0].body.messages[0].content));
  assert.equal(openAiRequests[0].body.messages[0].content[1].type, "image_url");
  assert.equal(openAiRequests[0].body.messages[0].content[2].type, "file");

  // Ollama native API
  const ollamaRequests = [];
  const ollamaFetch = async (url, init = {}) => {
    ollamaRequests.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ model: "llava", message: { content: "Une image." } }) + "\n");
  };
  const ollama = { id: "own:ollama", name: "Ollama", kind: "openai", url: "http://localhost:11434/v1", model: "llava" };
  const ollamaSession = new openai.OpenAiSession(ollama, async () => undefined, ollamaFetch, async () => undefined, ledger);
  const ollamaRes = await ollamaSession.reply("Décris", () => {}, [], [img]);
  assert.equal(ollamaRes.status, "done");
  assert.equal(ollamaRequests[0].url, "http://localhost:11434/api/chat");
  assert.deepEqual(ollamaRequests[0].body.messages[0].images, [img.base64]);

  // Anthropic Messages API
  const anthropicRequests = [];
  const anthropicFetch = async (url, init = {}) => {
    anthropicRequests.push({ url, body: JSON.parse(init.body) });
    return new Response(
      'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"OK"}}\n\n'
    );
  };
  const claude = { id: "own:claude", name: "Claude", kind: "anthropic", url: "https://api.anthropic.com/v1", model: "claude-sonnet-4-5", usesKey: true };
  const claudeSession = new anthropic.AnthropicSession(claude, anthropicFetch, async () => "sk-ant-test", ledger);
  const claudeRes = await claudeSession.reply("Lis le PDF", () => {}, [], [pdf]);
  assert.equal(claudeRes.status, "done");
  assert.equal(anthropicRequests[0].body.messages[0].content[0].type, "document");
  assert.equal(anthropicRequests[0].body.messages[0].content[0].source.media_type, "application/pdf");
});

test("held conversations persist attachments and exportHtml renders images and documents", () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>");
  const prevDoc = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    const img = sampleImage();
    const pdf = samplePdf();
    const base = held.newHeldConversation("Test médias", "2026-12-25T10:00:00.000Z");
    const updated = held.withExchange(base, {
      question: "Voici les pièces",
      attachments: [img, pdf],
      askedAt: "2026-12-25T10:00:00.000Z",
      answer: {
        markdown: "Bien reçu.",
        engine: { id: "own:gpt", name: "GPT", kind: "openai" },
        answeredAt: "2026-12-25T10:00:05.000Z"
      }
    }, dom.window.document);

    assert.equal(updated.attachments.length, 2);
    assert.deepEqual(updated.messages[0].attachmentRefs, [img.id, pdf.id]);
    assert.equal(updated.diagnostics.attachmentCount, 2);

    const stored = held.storedFilesForMedia(updated.key, [img, pdf]);
    assert.equal(stored.length, 2);
    assert.equal(stored[0].mime, "image/png");
    assert.equal(stored[0].bytes.byteLength, PNG_BYTES.byteLength);

    const html = htmlExporter.exportHtml(updated);
    assert.match(html, /class="bf-attachments"/);
    assert.match(html, /class="bf-attachment-image"/);
    assert.match(html, /capture\.png/);
    assert.match(html, /class="bf-attachment-doc"/);
    assert.match(html, /rapport\.pdf/);
  } finally {
    globalThis.document = prevDoc;
  }
});

test("relayAttachFiles attaches reconstructed files to a site's file input", async () => {
  const dom = new JSDOM(
    '<!doctype html><html><body><form><input type="file" multiple><div contenteditable="true" role="textbox"></div></form></body></html>'
  );
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevEvent = globalThis.Event;
  const prevDT = globalThis.DataTransfer;
  const prevFile = globalThis.File;

  // Minimal DataTransfer polyfill for jsdom
  class FakeDataTransfer {
    constructor() {
      const list = [];
      this.items = { add: file => list.push(file) };
      this.files = list;
    }
  }

  globalThis.document = dom.window.document;
  globalThis.window = dom.window;
  globalThis.Event = dom.window.Event;
  globalThis.DataTransfer = FakeDataTransfer;
  globalThis.File = dom.window.File;

  try {
    const composer = dom.window.document.querySelector("[contenteditable]");
    const fileInput = dom.window.document.querySelector("input[type='file']");
    const events = [];
    fileInput.addEventListener("input", () => events.push("input"));
    fileInput.addEventListener("change", () => events.push("change"));

    const attached = await relayContent.relayAttachFiles(composer, [sampleImage(), samplePdf()]);
    assert.equal(attached, true);
    assert.equal(fileInput.files.length, 2);
    assert.equal(fileInput.files[0].name, "capture.png");
    assert.equal(fileInput.files[1].name, "rapport.pdf");
    assert.deepEqual(events, ["input", "change"]);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.Event = prevEvent;
    globalThis.DataTransfer = prevDT;
    globalThis.File = prevFile;
  }
});

test("createMediaPicker renders preview tray, counts attachments, removes items, and clears", () => {
  const dom = new JSDOM(
    '<!doctype html><html><body><div class="relay-box"><textarea></textarea><div class="relay-tools"><button type="submit">Envoyer</button></div></div></body></html>'
  );
  const prevDoc = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    const box = dom.window.document.querySelector(".relay-box");
    const textarea = box.querySelector("textarea");
    const tools = box.querySelector(".relay-tools");
    const submit = tools.querySelector("button");
    let changes = 0;

    const control = picker.createMediaPicker({
      box,
      textarea,
      tools,
      insertBefore: submit,
      onChange: () => { changes++; }
    });

    assert.equal(control.hasAttachments(), false);
    assert.equal(control.tray.hidden, true);

    control.setAttachments([sampleImage(), samplePdf()]);
    assert.equal(control.hasAttachments(), true);
    assert.equal(control.tray.hidden, false);
    assert.equal(control.tray.querySelectorAll(".media-item").length, 2);
    assert.equal(control.button.querySelector(".media-attach-count").textContent, "2");

    // Remove first item
    control.tray.querySelector(".media-item-remove").click();
    assert.equal(control.getAttachments().length, 1);
    assert.equal(control.getAttachments()[0].name, "rapport.pdf");
    assert.equal(control.button.querySelector(".media-attach-count").textContent, "1");

    // Disable & clear
    control.setDisabled(true);
    assert.equal(control.button.disabled, true);
    control.setDisabled(false);
    control.clear();
    assert.equal(control.hasAttachments(), false);
    assert.equal(control.tray.hidden, true);
    assert.ok(changes >= 3);

    control.destroy();
  } finally {
    globalThis.document = prevDoc;
  }
});

test("drawContextTab lets the user toggle attached media per engine", () => {
  const dom = new JSDOM("<!doctype html><html><body><div id='pane'></div></body></html>");
  const prevDoc = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    const pane = dom.window.document.getElementById("pane");
    const engine = { id: "own:ollama", name: "Ollama", kind: "openai", url: "http://localhost:11434/v1", model: "qwen3:8b" };
    const img = media.mediaMeta(sampleImage());
    const txt = media.mediaMeta(sampleText());
    const chosen = new Set();
    const excluded = new Set();
    let toggles = 0;

    engineContext.drawContextTab(
      pane,
      engine,
      { received: [], offers: [], media: [img, txt] },
      chosen,
      () => { toggles++; },
      excluded
    );

    const boxes = [...pane.querySelectorAll('input[data-kind="media"]')];
    assert.equal(boxes.length, 2);
    assert.equal(boxes[0].checked, true);
    assert.equal(boxes[1].checked, true);
    assert.match(pane.textContent, /2 médias seront envoyés à ce moteur/);

    // Exclude the image for this text-only model
    boxes[0].checked = false;
    boxes[0].dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    assert.deepEqual([...excluded], [img.id]);
    assert.equal(toggles, 1);
    assert.match(pane.textContent, /1 sur 2 média sera envoyé à ce moteur/);

    // Exclude the remaining file too
    boxes[1].checked = false;
    boxes[1].dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    assert.deepEqual([...excluded], [img.id, txt.id]);
    assert.match(pane.textContent, /Aucun média ne sera envoyé à ce moteur/);
  } finally {
    globalThis.document = prevDoc;
  }
});

test("ConsultationRun filters attachments per voice according to excludedMedia", async () => {
  const img = sampleImage();
  const txt = sampleText();
  const receivedByEngine = new Map();

  const run = new consultations.ConsultationRun(engine => ({
    async reply(_text, _progress, _history, attachments) {
      receivedByEngine.set(engine.id, (attachments ?? []).map(att => att.id));
      return { status: "done", markdown: "Réponse de " + engine.name };
    },
    async models() { return { current: engine.model, models: [{ label: engine.model, selected: true }] }; },
    async chooseModel() { return undefined; },
    async choosePower() { return undefined; },
    stop() {},
    async close() {}
  }));

  const visionEngine = { id: "own:claude", name: "Claude", kind: "anthropic", url: "https://api.anthropic.com/v1", model: "claude-sonnet-4-5", usesKey: true };
  const textEngine = { id: "own:ollama", name: "Ollama", kind: "openai", url: "http://localhost:11434/v1", model: "qwen3:8b" };
  const row = { id: "consult-media-filter", turns: [] };

  // Use fake-indexeddb so ConsultationRun.send can persist the turn cleanly
  const { indexedDB, IDBKeyRange } = await import("fake-indexeddb");
  const prevIDB = globalThis.indexedDB;
  const prevRange = globalThis.IDBKeyRange;
  globalThis.indexedDB = indexedDB;
  globalThis.IDBKeyRange = IDBKeyRange;
  try {
    await run.send(
      row,
      "Comparez le code et la capture",
      [
        { voice: visionEngine.id, engine: visionEngine },
        { voice: textEngine.id, engine: textEngine, excludedMedia: [img.id] }
      ],
      () => {},
      () => {},
      {},
      undefined,
      [img, txt]
    );

    assert.deepEqual(receivedByEngine.get(visionEngine.id), [img.id, txt.id]);
    assert.deepEqual(receivedByEngine.get(textEngine.id), [txt.id]);
  } finally {
    globalThis.indexedDB = prevIDB;
    globalThis.IDBKeyRange = prevRange;
  }
});
