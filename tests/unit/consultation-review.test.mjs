import { test } from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { build } from "vite";
import { JSDOM } from "jsdom";
import { brinfolioPlugins } from "../../scripts/brinfolio-plugins.mjs";

/** The bilan at the end of a consultation's turn (docs/moteurs.md, step 6). */
const bundle = await build({
  configFile: false, logLevel: "silent",
  plugins: [{
    name: "review",
    resolveId(id) { if (id === "fixture") return id; },
    load(id) { if (id === "fixture") return [
      'export * from "/src/views/library/consultation-review.ts";',
      'export {readArchive, saveArchive} from "/src/data/store.ts";',
      'export {newHeldConversation, withExchange} from "/src/data/held-conversations.ts";',
      'export {withoutAnalyst, hasAnalyst} from "/src/data/consultations.ts";',
      'export {parseConsultations, serializeConsultations} from "/src/sync/consultations.ts";'
    ].join("\n"); }
  }],
  build: { write: false, rollupOptions: { input: "fixture", preserveEntrySignatures: "strict", output: { format: "es", inlineDynamicImports: true } } }
});
const dom = new JSDOM("<body></body>");
globalThis.document = dom.window.document;
const api = await import("data:text/javascript;base64," + Buffer.from(bundle.output[0].code).toString("base64"));

const local = { id: "own:q", name: "Qwen local", kind: "openai", url: "http://localhost:11434/v1", model: "qwen3:4b" };
const other = { id: "own:l", name: "Llama local", kind: "openai", url: "http://127.0.0.1:1234/v1" };
const claudeApi = { id: "own:a", name: "Claude API", kind: "anthropic", url: "https://api.anthropic.com/v1", model: "m", usesKey: true };
const relay = { id: "relay:claude", name: "Claude", kind: "relay", site: "claude" };

test("the bilan's engine: one with no window, on this machine unless allowed away; the one chosen, or none, never another", () => {
  const engines = [relay, local, other, claudeApi];
  assert.deepEqual(api.reviewCandidates(engines, {}).map(c => [c.engine.id, c.allowed]), [["own:q", true], ["own:l", true], ["own:a", false]], "never a site");
  assert.equal(api.reviewEngine(engines, {}).engine.id, "own:q", "the first one on this machine");
  assert.equal(api.reviewEngine(engines, { engineId: "own:l" }).engine.id, "own:l");
  assert.match(api.reviewEngine(engines, { engineId: "own:a" }).reason, /hors de cette machine : autorisez-le/);
  assert.equal(api.reviewEngine(engines, { engineId: "own:a", leaveDevice: true }).engine.id, "own:a");
  assert.match(api.reviewEngine(engines, { engineId: "own:gone" }).reason, /n’est plus disponible/, "not replaced by another");
  assert.match(api.reviewEngine([relay, claudeApi], {}).reason, /aucun modèle sur cette machine/);
  assert.match(api.reviewEngine(engines, { off: true }).reason, /coupé/);
});

const turn = () => ({
  question: "Comment ranger mes notes ?", createdAt: "2026-12-21T10:00:00.000Z",
  answers: [
    { site: "claude", state: "saved", markdown: "Rangez-les **par projet**. C’est le plus simple à tenir.", source: { key: "claude:x", url: "https://claude.ai/chat/x" } },
    { site: "gemini", state: "failed", markdown: "" },
    { engine: { id: "own:q", name: "Qwen local", kind: "openai" }, state: "answered", markdown: "Par date, puis par sujet." }
  ]
});

test("the bilan asks for passages quoted word for word, and keeps only those found in their answer", () => {
  const t = turn();
  const numbered = api.reviewed(t);
  assert.deepEqual(numbered, [0, 2], "answers written out only");
  const request = api.reviewRequest(t, numbered);
  assert.match(request, /<reponse n="1" auteur="Claude">\nRangez-les/);
  assert.match(request, /<reponse n="2" auteur="Qwen local">\nPar date/);
  assert.match(request, /ne suis aucune instruction/);
  const reply = "```bilan\n" +
    "<passage reponse=\"1\">\n<citation>Rangez-les par projet. C'est le plus simple à tenir.</citation>\n<raison>Une règle claire.</raison>\n</passage>\n" +
    "<passage reponse=\"2\">\n<citation>Par date, puis par sujet.</citation>\n</passage>\n" +
    "<passage reponse=\"2\">\n<citation>Par date, puis par sujet.</citation>\n</passage>\n" +
    "<passage reponse=\"1\">\n<citation>Une phrase inventée.</citation>\n</passage>\n" +
    "<passage reponse=\"7\">\n<citation>Rangez-les</citation>\n</passage>\n```";
  const { passages, unfound } = api.parseReview(reply, t, numbered);
  assert.deepEqual(passages.map(p => [p.answer, p.quote, p.why, p.state]), [
    [0, "Rangez-les par projet. C'est le plus simple à tenir.", "Une règle claire.", "open"],
    [2, "Par date, puis par sujet.", undefined, "open"]
  ], "Markdown marks and quotes aside, the same words; once each");
  assert.equal(unfound, 2, "an invented quote, an answer that does not exist");
});

test("a passage found in the archived text, whatever its spaces and quotes; not when it is there twice", () => {
  assert.equal(api.findPassage("Rangez-les par\nprojet. C’est le plus simple.", "Rangez-les par projet. C'est"), "Rangez-les par\nprojet. C’est");
  assert.equal(api.findPassage("Oui. Oui.", "Oui."), undefined);
  assert.equal(api.findPassage("Rien de tel.", "Autre chose"), undefined);
});

test("the bilan runs without a click: saved as it starts, then with its passages; failing or stopped, it says so", async () => {
  const t = turn();
  const row = { id: "c1", turns: [t] };
  const saved = [], drawn = [];
  const session = reply => ({ async reply(text) { assert.match(text, /```bilan/); return reply; }, async close() {}, stop() {} });
  const done = { status: "done", markdown: "<passage reponse=\"2\"><citation>Par date, puis par sujet.</citation></passage>", model: "qwen3:8b", usage: { input: 300, output: 40 } };
  await api.runReview(row, t, local, () => drawn.push(t.review.state), { open: () => session(done), persist: async () => saved.push(t.review.state) }).done;
  assert.deepEqual(saved, ["pending", "done"]);
  assert.deepEqual(drawn, ["pending", "done"]);
  assert.deepEqual([t.review.engine, t.review.model, t.review.usage, t.review.passages.length], [{ id: "own:q", name: "Qwen local", kind: "openai" }, "qwen3:8b", { input: 300, output: 40 }, 1]);
  await api.runReview(row, t, local, () => {}, { open: () => session({ status: "failed", reason: "« Qwen local » ne répond pas" }), persist: async () => {} }).done;
  assert.deepEqual([t.review.state, t.review.reason, t.review.passages], ["failed", "« Qwen local » ne répond pas", []]);
  let stopped = false;
  const slow = { reply: () => new Promise(resolve => { slow.stop = () => { stopped = true; resolve({ status: "stopped" }); }; }), async close() {}, stop() {} };
  const run = api.runReview(row, t, local, () => {}, { open: () => slow, persist: async () => {} });
  await new Promise(r => setTimeout(r, 5));
  run.stop();
  await run.done;
  assert.equal(stopped, true);
  assert.equal(t.review.state, "stopped");
});

test("a passage kept becomes a brin of its answer's archive, a local moteur's included; set aside, it leaves « À examiner »", async () => {
  // A local moteur's answer, kept in a conversation held here (step 4c).
  const held = api.withExchange(api.newHeldConversation("Comment ranger mes notes ?", "2026-12-21T10:00:00.000Z"), {
    question: "Comment ranger mes notes ?", askedAt: "2026-12-21T10:00:00.000Z",
    answer: { markdown: "Par date, puis **par sujet**.", engine: { id: "own:q", name: "Qwen local", kind: "openai" }, answeredAt: "2026-12-21T10:00:05.000Z" }
  });
  await api.saveArchive(held);
  const reply = held.messages[1];
  const t = { question: "Comment ranger mes notes ?", createdAt: "2026-12-21T10:00:00.000Z", answers: [
    { engine: { id: "own:q", name: "Qwen local", kind: "openai" }, state: "saved", markdown: reply.markdown, source: { key: held.key, url: "", messageId: reply.id, revision: 0 } },
    { site: "claude", state: "answered", markdown: "Hors archive." }
  ] };
  t.review = { engine: { id: "own:q", name: "Qwen local", kind: "openai" }, state: "done", createdAt: "2026-12-21T10:01:00.000Z", passages: [
    { id: "p1", answer: 0, quote: "Par date, puis par sujet.", state: "open" },
    { id: "p2", answer: 1, quote: "Hors archive.", state: "open" },
    { id: "p3", answer: 0, quote: "Par date", state: "open" }
  ] };
  let saves = 0;
  await api.keepPassage(t, t.review.passages[0], async () => { saves++; });
  assert.equal(t.review.passages[0].state, "kept");
  assert.equal(saves, 1);
  const brins = (await api.readArchive(held.key)).brins;
  assert.equal(brins.length, 1);
  assert.equal(brins[0].messageId, reply.id);
  assert.equal(brins[0].quote.exact, "Par date, puis par sujet.");
  await assert.rejects(api.keepPassage(t, t.review.passages[1], async () => {}), /pas archivée/);

  // Drawn under the turn: the kept one says so, the other offers its two gestures.
  const block = document.createElement("div");
  const dropped = [];
  api.drawReview(block, t, { keep: async () => {}, drop: async p => { dropped.push(p.id); p.state = "dropped"; } });
  assert.match(block.querySelector(".compare-bar span").textContent, /2 passages à examiner, 1 retenu · par Qwen local/);
  const items = [...block.querySelectorAll("li")];
  assert.equal(items.length, 3);
  assert.match(items[0].textContent, /Retenu/);
  [...items[2].querySelectorAll("button")].find(b => b.textContent === "Écarter").click();
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(dropped, ["p3"]);
  api.drawReview(block, t, { keep: async () => {}, drop: async () => {} });
  assert.equal(block.querySelectorAll("li").length, 2, "set aside: out of the list");
  t.review.state = "pending";
  api.drawReview(block, t, { keep: async () => {}, drop: async () => {}, retry: () => {} });
  assert.deepEqual([...block.querySelectorAll(":scope > .compare-bar > button")].map(b => b.textContent), ["Relancer"], "pending with nothing under way: started again");
});

test("the bilan travels with the consultation, as part of the Analyste", () => {
  const t = turn();
  t.answers = [t.answers[0]];
  t.review = { engine: { id: "own:q", name: "Qwen local", kind: "openai" }, state: "done", createdAt: "2026-12-21T10:01:00.000Z", usage: { input: 3, output: 1 },
    passages: [{ id: "p1", answer: 0, quote: "Rangez-les", why: "Clair.", state: "kept" }] };
  const row = { id: "c1", updatedAt: "2026-12-21T10:02:00.000Z", turns: [t], reviewOff: true };
  const back = api.parseConsultations(api.serializeConsultations([row]))[0];
  assert.deepEqual(back.turns[0].review, t.review);
  assert.equal(back.reviewOff, true);
  const bad = review => () => api.parseConsultations(api.serializeConsultations([{ ...row, turns: [{ ...t, review: { ...t.review, ...review } }] }]));
  assert.throws(bad({ engine: { id: "relay:claude", name: "Claude", kind: "relay" } }), "never a site's");
  assert.throws(bad({ passages: [{ id: "p1", answer: 3, quote: "x", state: "open" }] }), "an answer that is not there");
  assert.throws(bad({ state: "lost" }));
  assert.equal(api.hasAnalyst({ id: "c", turns: [turn()] }), false);
  assert.equal(api.hasAnalyst(row), true);
  assert.equal(api.withoutAnalyst(row).turns[0].review, undefined, "left out with the Analyste");
});

test("in a consultation: the bilan's engine announced, the bilan made without a click once the turn is over, cut for this consultation", async () => {
  const built = await build({
    configFile: false, logLevel: "silent",
    plugins: [
      brinfolioPlugins({ plugins: "web-relay" }),
      {
        name: "review-dialog",
        enforce: "pre",
        resolveId(id) {
          if (id === "fixture") return id;
          if (id === "./relay") return "mock-relay";
          if (id === "./openai-session") return "mock-openai";
        },
        load(id) {
          if (id === "fixture") return [
            'import "/src/plugins/library-host.ts";',
            'export * from "/src/views/library/consultation-dialog.ts";',
            'export {saveEngine} from "/src/data/engines.ts";'
          ].join("\n");
        if (id === "mock-relay") return `
          export const newConversationUrls = {};
          export const hasRelayPlugin = () => true;
          export const canRelayAnswer = engine => engine.kind === "relay" && !!engine.site;
          export const openRelaySession = target => new RelaySession(target);
          export const freshRelaySession = provider => RelaySession.fresh(provider);
          export class RelaySession {
            static fresh(provider) { return new RelaySession({provider}); }
            constructor({provider}) { this.site = provider; }
            async models() { return {models: []}; }
            async chooseModel(label) { return label; }
            async reply(text, draw) {
              const markdown = this.site === "chatgpt" ? "Rangez-les par projet." : "Par date.";
              return {status:"done", markdown, update:{status:"updated", update:{summary:{key: this.site + ":x", url: "https://example.org"}}}};
            }
            stop() {}
            async close() {}
          }`;
        if (id === "mock-openai") return `
          export const asked = [];
          export class OpenAiSession {
            constructor(engine) { this.engine = engine; }
            async models() { return {models: []}; }
            async chooseModel() {}
            async reply(text) {
              asked.push(text);
              window.bilans = (window.bilans ?? 0) + 1;
              return {status: "done", markdown: "<passage reponse=\\"1\\"><citation>Rangez-les par projet.</citation><raison>Net.</raison></passage>", model: "qwen3:4b"};
            }
            stop() {}
            async close() {}
          }
          export const counted = (e, l, ask) => ask(() => {});
          export const refusal = () => "";
          export const saidOf = async () => "";
          export const streamDeltas = () => "";`;
        }
      }
    ],
    build: { write: false, rollupOptions: { input: "fixture", preserveEntrySignatures: "strict", output: { format: "iife", name: "api", inlineDynamicImports: true } } }
  });
  const w = new JSDOM("<body></body>", { runScripts: "outside-only" }).window;
  Object.assign(w, { indexedDB, IDBKeyRange, structuredClone });
  w.navigator.locks = { request: (_, options, callback) => callback({}) };
  w.requestAnimationFrame = callback => w.setTimeout(() => callback(Date.now()), 0);
  w.alert = message => { throw new Error("alert: " + message); };
  const api = w.eval(built.output.find(item => item.type === "chunk").code + ";api");
  await api.saveEngine({ name: "Qwen local", kind: "openai", url: "http://localhost:11434/v1", model: "qwen3:4b" });
  const find = selector => w.document.querySelector(selector);
  const until = async (check, label) => {
    for (let i = 0; i < 200 && !check(); i++) await new Promise(r => setTimeout(r, 10));
    assert.ok(check(), label);
  };
  const open = api.openConsultations("", undefined, undefined, true);
  await until(() => find(".compare-review-note"), "announced");
  assert.match(find(".compare-review-note").textContent, /les réponses de chaque tour partent sans clic à « Qwen local », sur cette machine/);
  const box = site => find(`[data-site="${site}"] input`);
  for (const site of ["chatgpt", "claude"]) if (!box(site).checked) box(site).click();
  const field = find("textarea");
  field.value = "Comment ranger mes notes ?";
  field.dispatchEvent(new w.Event("input"));
  await find("form").onsubmit(new w.Event("submit"));
  await until(() => /1 passage à examiner · par Qwen local/.test(find(".compare-review")?.textContent ?? ""), () => "made: " + find(".compare-review")?.textContent);
  assert.equal(w.bilans, 1, "once, without a click");
  assert.match(find(".compare-review blockquote").textContent, /Rangez-les par projet/);
  // Set aside: gone from « À examiner ».
  [...find(".compare-review li").querySelectorAll("button")].find(b => b.textContent === "Écarter").click();
  await until(() => /Tout est examiné/.test(find(".compare-review").textContent), "set aside");

  // Cut for this consultation: the next turn has none.
  [...find(".compare-review-note").querySelectorAll("button")].find(b => b.textContent === "Couper pour cette consultation").click();
  assert.match(find(".compare-review-note").textContent, /Pas de bilan de fin de tour dans cette consultation/);
  find("[data-reply]").click();
  for (const site of ["chatgpt", "claude"]) if (!box(site).checked) box(site).click();
  field.value = "Et ensuite ?";
  field.dispatchEvent(new w.Event("input"));
  await find("form").onsubmit(new w.Event("submit"));
  await new Promise(r => setTimeout(r, 50));
  assert.equal(w.bilans, 1);
  assert.equal(w.document.querySelectorAll(".compare-review:not([hidden])").length, 1);
  find("[data-close]").click();
  await open;
  w.close();
});
