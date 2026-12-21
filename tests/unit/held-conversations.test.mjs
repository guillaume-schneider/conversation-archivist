import { test } from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { build } from "vite";
import { JSDOM } from "jsdom";

// The renderer builds elements: a document for it, as the archives page gives one.
const page = new JSDOM("<body></body>").window;
Object.assign(globalThis, { document: page.document, DOMParser: page.DOMParser, Node: page.Node, Element: page.Element, HTMLElement: page.HTMLElement });

const bundle = await build({
  configFile: false, logLevel: "silent",
  plugins: [{
    name: "held",
    resolveId(id) { if (id === "fixture") return id; },
    load(id) { if (id === "fixture") return [
      'export * from "/src/data/held-conversations.ts";',
      'export {saveArchive,readArchive,getSummary} from "/src/data/store.ts";',
      'export {checkArchive} from "/src/sync/folder.ts";',
      'export {exportHtml} from "/src/views/export/html-exporter.ts";',
      'export {exportMarkdown} from "/src/views/export/markdown-exporter.ts";',
      'export {exportForAi} from "/src/views/export/ai-exporter.ts";',
      'export {RefreshSession} from "/src/views/library/refresh.ts";'
    ].join("\n"); }
  }],
  build: { write: false, rollupOptions: { input: "fixture", preserveEntrySignatures: "strict",
    output: { format: "es", inlineDynamicImports: true } } }
});
const api = await import("data:text/javascript;base64," + Buffer.from(bundle.output[0].code).toString("base64"));

const qwen = { id: "own:q", name: "Qwen local", kind: "openai" };
const sonnet = { id: "own:s", name: "Sonnet API", kind: "anthropic" };

test("a conversation held here: its exchanges, each reply signed by its moteur, the whole as history", async () => {
  const empty = api.newHeldConversation("Comment ranger mes notes ?\nAvec du contexte.", "2026-12-21T10:00:00.000Z");
  assert.match(empty.key, /^brinfolio:[\w-]+$/);
  assert.deepEqual([empty.provider, empty.conversation.title, empty.conversation.url, empty.messages.length], ["brinfolio", "Comment ranger mes notes ?", "", 0]);
  const one = api.withExchange(empty, { question: "Comment ranger mes notes ?", askedAt: "2026-12-21T10:00:00.000Z",
    answer: { markdown: "Par **projet**.\n\n<script>alert(1)</script>", engine: qwen, model: "qwen3:4b", answeredAt: "2026-12-21T10:00:05.000Z" } });
  assert.equal(empty.messages.length, 0, "a copy: the conversation given is left as it was");
  const [question, reply] = one.messages;
  assert.deepEqual([question.role, question.index, question.engine], ["user", 0, undefined]);
  assert.deepEqual([reply.role, reply.index, reply.engine, reply.authorName, reply.model], ["assistant", 1, qwen, "Qwen local", "qwen3:4b"]);
  assert.match(reply.html, /<strong>projet<\/strong>/);
  assert.doesNotMatch(reply.html, /<script/, "the moteur's text never becomes markup");
  assert.equal(reply.markdown, "Par **projet**.\n\n<script>alert(1)</script>", "kept as it came");
  assert.equal(one.updatedAt, "2026-12-21T10:00:05.000Z");
  const two = api.withExchange(one, { question: "Et par date ?", askedAt: "2026-12-21T10:01:00.000Z",
    answer: { markdown: "Aussi.", engine: sonnet, usage: { input: 120, output: 4 }, answeredAt: "2026-12-21T10:01:02.000Z" } });
  assert.deepEqual(two.messages.map(m => m.usage), [undefined, undefined, undefined, { input: 120, output: 4 }], "the tokens the API counted, on its reply");
  assert.deepEqual(two.messages.map(m => m.engine?.name ?? "Vous"), ["Vous", "Qwen local", "Vous", "Sonnet API"], "the moteur chosen for each message");
  assert.deepEqual(api.heldHistory(two).map(m => m.role + ":" + m.content.slice(0, 12)),
    ["user:Comment rang", "assistant:Par **projet", "user:Et par date ", "assistant:Aussi."]);
  assert.throws(() => api.withExchange({ ...two, provider: "claude" }, { question: "?", askedAt: "", answer: { markdown: "", engine: qwen, answeredAt: "" } }), /pas tenue/);

  // An archive like the others: kept, listed, checked when read back from a copy.
  const summary = await api.saveArchive(two);
  assert.deepEqual([summary.provider, summary.messageCount], ["brinfolio", 4]);
  assert.equal((await api.readArchive(two.key)).messages[3].engine.name, "Sonnet API");
  const copy = structuredClone(two);
  copy.messages[1].engine = { id: "x", name: "", kind: "ftp" };
  api.checkArchive(copy);
  assert.equal(copy.messages[1].engine, undefined, "a moteur that does not read as one is dropped");
  assert.equal(copy.messages[3].engine.name, "Sonnet API");

  // Exported, each reply carries its moteur's name.
  assert.match(api.exportHtml(two), /<strong>Qwen local<\/strong>[\s\S]*<strong>Sonnet API<\/strong>/);
  assert.match(api.exportMarkdown(two), /### 2\. assistant \(Qwen local\)/);
  assert.match(api.exportForAi(two), /moteur="Qwen local" modèle="qwen3:4b"/);
  assert.match(api.exportForAi(two), /plateforme: Brinfolio/);
});

test("a reply held here is drawn from its Markdown, headings at the level the moteur gave them", () => {
  const empty = api.newHeldConversation("Un plan ?", "2026-12-21T10:00:00.000Z");
  const held = api.withExchange(empty, { question: "Un plan ?", askedAt: "2026-12-21T10:00:00.000Z",
    answer: { markdown: "### 1. Vision\n\n---\n\n- **But**\n  - précis\n\n<b>non</b>", engine: qwen, answeredAt: "2026-12-21T10:00:05.000Z" } });
  assert.match(held.messages[1].html, /<h3>1\. Vision<\/h3><hr><ul><li><strong>But<\/strong><ul><li>précis<\/li><\/ul><\/li><\/ul>/);
  // Kept before this rendering (a smaller heading, the rule as text): drawn again when read.
  const older = structuredClone(held);
  older.messages[1].html = "<h5>1. Vision</h5><p>---</p>";
  const page = api.exportHtml(older);
  assert.match(page, /<h3>1\. Vision<\/h3><hr>/);
  assert.doesNotMatch(page, /<h5>|<b>non/);
});

test("a conversation held here is never brought up to date from a site", async () => {
  const session = new api.RefreshSession();
  const summary = { key: "brinfolio:x", provider: "brinfolio", url: "", title: "x" };
  assert.match((await session.check(summary, () => {})).reason, /tenue dans Brinfolio/);
  assert.match((await session.refresh(summary, () => {})).reason, /tenue dans Brinfolio/);
});
