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
  assert.match(api.exportHtml(two), /<strong>Qwen local · qwen3:4b<\/strong>[\s\S]*<strong>Sonnet API<\/strong>/, "signed with its model too");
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

test("a site answering in a conversation held here is given back only what it has not seen", () => {
  const claude = { id: "relay:claude", name: "Claude", kind: "relay" };
  const at = (n) => `2026-12-21T10:0${n}:00.000Z`;
  // A suite of a Claude conversation: Claude has read its own conversation up to where it parts.
  const origin = { key: "claude:abc", provider: "claude", conversation: { url: "https://claude.ai/chat/abc" }, messages: [
    { id: "o1", role: "user", text: "Un plan ?", markdown: "Un plan ?" },
    { id: "o2", role: "assistant", text: "Voici un plan.", markdown: "Voici un plan." },
    { id: "o3", role: "user", text: "Après la suite", markdown: "Après la suite" }
  ] };
  let held = api.newHeldConversation("Suite : Un plan", at(0), { key: "claude:abc", messageId: "o2" });
  held = api.withExchange(held, { question: "Plus court ?", askedAt: at(1), answer: { markdown: "Oui.", engine: qwen, answeredAt: at(2) } });
  const line = api.conversationLine(held, origin);
  assert.deepEqual(line.map(each => each.author + ":" + each.content), ["Vous:Un plan ?", "Claude:Voici un plan.", "Vous:Plus court ?", "Qwen local:Oui."], "up to where the suite parts, then its own");
  const thread = api.siteThread(held, claude.id, "claude", origin);
  assert.deepEqual(thread, { key: "claude:abc", url: "https://claude.ai/chat/abc", seen: "o2" }, "the conversation it goes on from");
  assert.equal(api.siteThread(held, "relay:chatgpt", "chatgpt", origin), undefined, "another site has none yet");
  const missing = api.unseen(line, thread);
  assert.deepEqual(missing.map(each => each.content), ["Plus court ?", "Oui."]);
  const sent = api.catchUpMessage(missing, "Et toi, Claude ?", false);
  assert.match(sent, /^\[Brinfolio · contexte\]\nDepuis votre dernière réponse/);
  assert.match(sent, /<message auteur="Vous">\nPlus court \?\n<\/message>\n<message auteur="Qwen local">\nOui\.\n<\/message>\n\[Brinfolio · fin du contexte\]\n\nEt toi, Claude \?$/);
  assert.match(api.catchUpMessage(line, "?", true), /tenue dans Brinfolio avec d’autres modèles/, "a site new to it is given all of it");
  assert.equal(api.catchUpMessage([], "Seule", false), "Seule", "nothing missed: the question alone");
  const read = api.readCatchUp(sent);
  assert.deepEqual([read.count, read.question], [2, "Et toi, Claude ?"]);
  assert.equal(api.readCatchUp("Une question qui cite [Brinfolio · contexte] plus loin"), undefined);

  // Claude answers: its conversation and how far it has read are kept with the conversation.
  held = api.withExchange(held, { question: "Et toi, Claude ?", askedAt: at(3), answer: { markdown: "D'accord.", engine: claude, answeredAt: at(4) } },
    document, { engineId: claude.id, key: "claude:abc", url: "https://claude.ai/chat/abc" });
  const kept = held.conversation.threads[claude.id];
  assert.equal(kept.seen, held.messages[3].id);
  assert.deepEqual(api.unseen(api.conversationLine(held, origin), api.siteThread(held, claude.id, "claude", origin)), [], "nothing new for it");
  held = api.withExchange(held, { question: "Et Qwen ?", askedAt: at(5), answer: { markdown: "Pareil.", engine: qwen, answeredAt: at(6) } });
  assert.deepEqual(api.unseen(api.conversationLine(held, origin), api.siteThread(held, claude.id, "claude", origin)).map(each => each.content), ["Et Qwen ?", "Pareil."]);

  // Read back from a copy: a thread only ever points to its own site.
  const copy = structuredClone(held);
  copy.conversation.threads.evil = { url: "https://evil.example/", seen: "x" };
  copy.conversation.threads.bad = { url: "https://claude.ai/chat/x", seen: "x", key: "file:../x" };
  api.checkArchive(copy);
  assert.deepEqual(Object.keys(copy.conversation.threads), [claude.id]);
});

test("in a site's archive, what Brinfolio gave back before a question is folded away", () => {
  let site = api.newHeldConversation("Plan", "2026-12-21T10:00:00.000Z");
  site = api.withExchange(site, { question: "q", askedAt: "2026-12-21T10:00:00.000Z", answer: { markdown: "Bien.", engine: qwen, answeredAt: "2026-12-21T10:00:05.000Z" } });
  site = { ...site, provider: "claude", key: "claude:x" };
  const missing = [{ id: "a", role: "user", author: "Vous", content: "Plus <court> ?" }, { id: "b", role: "assistant", author: "Qwen local", content: "Oui." }];
  site.messages[0].text = api.catchUpMessage(missing, "Ton avis ?\nEn bref.", false);
  site.messages[0].markdown = site.messages[0].text;
  delete site.messages[1].engine;
  const doc = new JSDOM(api.exportHtml(site)).window.document;
  const question = doc.querySelector("article.message.user section");
  assert.equal(question.querySelector("details.bf-catch-up summary").textContent, "Contexte redonné par Brinfolio · 2 messages");
  assert.match(question.querySelector("details.bf-catch-up > div").textContent, /<message auteur="Vous">\nPlus <court> \?/, "shown as text, never as markup");
  assert.equal(question.querySelector(":scope > p").innerHTML, "Ton avis ?<br>En bref.");
});
