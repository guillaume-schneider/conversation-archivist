import { test } from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { build } from "vite";
import { JSDOM } from "jsdom";
import { brinfolioPlugins } from "../../scripts/brinfolio-plugins.mjs";
import { loadModule } from "./bundle.mjs";

test("large joined contexts keep the question in the readable prefix", async () => {
  const { voiceQuestion } = await loadModule("data/consultations");
  const context = "x".repeat(98_000);
  const prompt = voiceQuestion("Quel prototype ?", { joined: [{ label: "Conversation", text: context }] });
  assert.ok(prompt.startsWith("Question\nQuel prototype ?"));
  assert.ok(prompt.endsWith(context));
});

const bundle = await build({
  configFile: false, logLevel: "silent",
  plugins: [
    brinfolioPlugins({ plugins: "web-relay" }),
    {
      name: "consultations-fixture",
      resolveId(id) { if (id === "fixture") return id; },
      load(id) {
        if (id === "fixture") return [
          'import "/src/plugins/library-host.ts";',
          'export * from "/src/views/library/consultations.ts";'
        ].join("\n");
      }
    }
  ],
  build: { write: false, rollupOptions: {
    input: "fixture", preserveEntrySignatures: "strict",
    output: { format: "es", inlineDynamicImports: true }
  } }
});
const { ConsultationRun, listConsultations, forget } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.output[0].code).toString("base64"));
const noop = () => {};
/** Each site's own relay engine, as the archives page lists it. */
const relay = site => ({ id: "relay:" + site, name: site, kind: "relay", site });
const to = (...names) => names.map(relay);
const done = site => ({
  status: "done", markdown: site, messageId: site + "-reply",
  update: { status: "updated", update: { summary: { key: site, url: "https://example.org/" + site } } }
});

test("parallel send, partial failure, independent follow-up after reload", async () => {
  const calls = [], closed = [];
  const gate = Promise.withResolvers();
  const open = ({ site }, source) => ({
    async reply(text, draw) {
      calls.push([site, text, source?.key]);
      draw({ phase: "writing", markdown: "draft" });
      if (calls.length === 3) gate.resolve();
      await gate.promise;
      if (site === "claude") throw new Error("offline");
      return done(site);
    },
    async close() { closed.push(site); }
  });
  const row = { id: "x", turns: [] };
  const run = new ConsultationRun(open);
  await assert.rejects(run.send(row, "Q", to("claude", "claude"), noop, noop));
  await assert.rejects(run.send(row, " ", to("claude", "gemini"), noop, noop));
  assert.equal(calls.length, 0);
  await run.send(row, " Q ", to("gemini", "claude", "chatgpt"), noop, noop);
  assert.equal(closed.length, 3);
  assert.ok(calls.every(([, text]) => text === "Q"));
  const [restored] = await listConsultations();
  assert.deepEqual(restored.turns[0].answers.map(a => a.state), ["saved", "failed", "saved"]);
  assert.equal(restored.turns[0].answers[1].markdown, "draft");
  assert.equal(restored.turns[0].answers[0].source.messageId, "gemini-reply");
  assert.deepEqual(restored.turns[0].answers.map(a => a.engine?.id), ["relay:gemini", "relay:claude", "relay:chatgpt"]);
  await new ConsultationRun(open).send(restored, "private", to("gemini"), noop, noop);
  await new ConsultationRun(open).send(restored, "group", to("gemini", "chatgpt"), noop, noop);
  assert.deepEqual(calls.slice(3), [
    ["gemini", "private", "gemini"], ["gemini", "group", "gemini"], ["chatgpt", "group", "chatgpt"]
  ]);
  assert.equal((await listConsultations())[0].turns.length, 3);
  await forget("x");
  assert.deepEqual(await listConsultations(), []);
});

test("stop targets all sessions, save failure keeps the reply", async () => {
  const row = { id: "y", turns: [] };
  let stopped = 0;
  const started = Promise.withResolvers();
  const run = new ConsultationRun(({ site }) => {
    const gate = Promise.withResolvers();
    return {
      async reply() {
        if (site === "claude") started.resolve();
        await gate.promise;
        return site === "claude" ? { status: "stopped" } :
          { status: "done", markdown: "answer", update: { status: "failed", reason: "quota" } };
      },
      stop() { stopped++; gate.resolve(); }, async close() {}
    };
  });
  const pending = run.send(row, "Q", to("gemini", "claude"), noop, noop);
  await started.promise;
  assert.equal((await listConsultations())[0].turns[0].answers[0].state, "pending");
  run.stop();
  await pending;
  assert.equal(stopped, 2);
  const answers = (await listConsultations())[0].turns[0].answers;
  assert.equal(answers[0].markdown, "answer");
  assert.equal(answers[0].state, "unsaved");
  assert.equal(answers[1].state, "stopped");
});

test("the analyst keeps a separate conversation even when using a participant's site", async () => {
  const row = { id: "discussion", turns: [] };
  const calls = [];
  const send = (question, targets, turn) => new ConsultationRun(({ site }, source) => ({
    async reply(text) {
      calls.push([site, source?.key, text]);
      return done(turn ? "analyst" : site);
    },
    async close() {}
  })).send(row, question, targets, noop, noop, {}, turn);
  await send("Q", to("gemini", "claude"));
  const turn = row.turns[0];
  await send("selected passages", to("claude"), turn);
  await send("explain", to("claude"), turn);
  // Another moteur in the dialogue: a conversation of its own; the first one's goes on after.
  await send("private", to("gemini"), turn);
  await send("again", to("claude"), turn);
  await send("follow up", to("claude"));
  assert.deepEqual(calls.slice(2), [
    ["claude", undefined, "selected passages"], ["claude", "analyst", "explain"], ["gemini", undefined, "private"],
    ["claude", "analyst", "again"], ["claude", "claude", "follow up"]
  ]);
  const restored = (await listConsultations()).find(item => item.id === row.id);
  assert.equal(restored.turns.length, 2);
  assert.equal(restored.turns[0].analysis.length, 4);
});

test("a conversation's dialogue with the Analyste: each moteur its own thread, kept wherever its owner keeps it", async () => {
  const turns = [];
  const saved = [];
  const calls = [];
  const ask = (question, site) => new ConsultationRun(({ site: to }, source) => ({
    async reply(text) {
      calls.push([to, source?.key, text]);
      return done("bilan");
    },
    async close() {}
  })).discuss(turns, async () => saved.push(structuredClone(turns)), question, to(site), noop, noop);
  await ask("Quelle hypothèse ?", "claude");
  await ask("Et les limites ?", "claude");
  // Each moteur its own thread in the dialogue: another one starts its own, the first goes on in its.
  await ask("Ailleurs", "gemini");
  await ask("Retour", "claude");
  await assert.rejects(new ConsultationRun().discuss(turns, async () => {}, "Deux", to("claude", "gemini"), noop, noop), /analyste/);
  assert.deepEqual(calls, [["claude", undefined, "Quelle hypothèse ?"], ["claude", "bilan", "Et les limites ?"],
    ["gemini", undefined, "Ailleurs"], ["claude", "bilan", "Retour"]]);
  assert.equal(turns.length, 4);
  assert.equal(saved.at(-1).length, 4, "each question and its answer saved by the owner");
});

test("only sends after the site confirms the requested model", async () => {
  const sent = [];
  const row = { id: "models", turns: [] };
  const run = new ConsultationRun(({ site }) => ({
    async chooseModel(label) { assert.equal(label, "Pro"); },
    async models() { return { models: [], current: site === "gemini" ? "Fast" : "Pro" }; },
    async reply() { sent.push(site); return done(site); },
    async close() {}
  }));
  await run.send(row, "Q", to("gemini", "chatgpt"), noop, noop, { "relay:gemini": "Pro", "relay:chatgpt": "Pro" });
  assert.deepEqual(sent, ["chatgpt"]);
  assert.match(row.turns[0].answers[0].reason, /non confirmé/);
  assert.equal(row.turns[0].answers[1].requestedModel, "Pro");
});

test("an engine's own model and power are set on the site and confirmed; each engine keeps its conversation", async () => {
  const row = { id: "engines", turns: [] };
  const calls = [];
  const high = { id: "own:high", name: "Opus · High", kind: "relay", site: "claude", model: "Opus", power: "High" };
  const plain = relay("claude");
  const open = levels => ({ id }, source) => {
    let power = "Low";
    return {
      async chooseModel(label) { calls.push([id, "model", label]); },
      async models() { return { models: [{ label: "Opus", selected: true }], power: { levels: levels.map(label => ({ label, selected: label === power })) } }; },
      async choosePower(label, index) { calls.push([id, "power", label, index]); power = label; return label; },
      async reply() { calls.push([id, "reply", source?.key]); return done(id); },
      async close() {}
    };
  };
  await new ConsultationRun(open(["Low", "High"])).send(row, "Q", [high, plain], noop, noop);
  assert.deepEqual(calls.filter(c => c[0] === "own:high"), [["own:high", "model", "Opus"], ["own:high", "power", "High", 1], ["own:high", "reply", undefined]],
    "model, then power, then the question");
  assert.deepEqual(calls.filter(c => c[0] === "relay:claude"), [["relay:claude", "reply", undefined]], "nothing set on an engine that sets nothing");
  assert.deepEqual(row.turns[0].answers.map(a => [a.engine.name, a.requestedModel, a.state]), [["Opus · High", "Opus", "saved"], ["claude", undefined, "saved"]]);
  calls.length = 0;
  await new ConsultationRun(open(["Low", "High"])).send(row, "Suite", [high, plain], noop, noop);
  assert.deepEqual(calls.filter(c => c[1] === "reply").map(c => [c[0], c[2]]).sort(), [["own:high", "own:high"], ["relay:claude", "relay:claude"]]);
  await new ConsultationRun(open(["Low"])).send(row, "Sans puissance", [high], noop, noop);
  assert.match(row.turns[2].answers[0].reason, /Puissance « High » introuvable/);
  await assert.rejects(new ConsultationRun(open([])).send(row, "Sans adresse", [{ id: "own:a", name: "Sonnet API", kind: "anthropic" }], noop, noop), /pas encore répondre/);
});

test("one moteur asked twice, with other settings: two voices, each its model, power and conversation", async () => {
  const row = { id: "voices", turns: [] };
  const calls = [];
  const claude = relay("claude");
  let n = 0;
  const open = ({ id }, source) => {
    let model = "Sonnet", power = "Low";
    const conversation = source?.key ?? "c" + (++n);
    return {
      async chooseModel(label) { model = label; },
      async models() { return { models: ["Sonnet", "Opus"].map(label => ({ label, selected: label === model })), power: { levels: ["Low", "High"].map(label => ({ label, selected: label === power })) } }; },
      async choosePower(label) { power = label; return label; },
      async reply() {
        calls.push([conversation, model, power]);
        return { status: "done", markdown: model, update: { status: "updated", update: { summary: { key: conversation, url: "https://claude.ai/chat/" + conversation } } } };
      },
      async close() {}
    };
  };
  const voices = [{ voice: "relay:claude", engine: claude, model: "Sonnet" }, { voice: "relay:claude~2", engine: claude, model: "Opus", power: "High" }];
  await new ConsultationRun(open).send(row, "Q", voices, noop, noop);
  assert.deepEqual(calls, [["c1", "Sonnet", "Low"], ["c2", "Opus", "High"]]);
  assert.deepEqual(row.turns[0].answers.map(a => [a.voice, a.requestedModel, a.requestedPower, a.source.key]),
    [[undefined, "Sonnet", undefined, "c1"], ["relay:claude~2", "Opus", "High", "c2"]], "the first voice is the moteur itself");
  calls.length = 0;
  await new ConsultationRun(open).send(row, "Suite", voices, noop, noop);
  assert.deepEqual(calls.map(c => c[0]), ["c1", "c2"], "each voice goes on in its own conversation");
  await assert.rejects(new ConsultationRun(open).send({ id: "same", turns: [] }, "Q", [voices[0], { ...voices[0] }], noop, noop), /destinataires/);
});

test("a local engine answers in place: kept in a conversation held here, given its own earlier exchanges, its model noted", async t => {
  const dom = new JSDOM("");
  globalThis.document = dom.window.document;
  t.after(() => { delete globalThis.document; dom.window.close(); });
  const storeBundle = await build({ configFile: false, logLevel: "silent", build: { write: false, rollupOptions: {
    input: "src/data/store.ts", preserveEntrySignatures: "strict", output: { format: "es", inlineDynamicImports: true } } } });
  const { readArchive } = await import("data:text/javascript;base64," + Buffer.from(storeBundle.output[0].code).toString("base64"));
  const row = { id: "local", turns: [] };
  const qwen = { id: "own:q", name: "Qwen local", kind: "openai", url: "http://localhost:11434/v1" };
  const given = [];
  const open = ({ id }, source) => ({
    async reply(text, draw, history = []) {
      given.push([id, source, history.map(m => m.role + ":" + m.content)]);
      if (id === "own:q") { draw({ phase: "writing", markdown: "Loc", html: "" }); return { status: "done", markdown: "Local " + text, model: "qwen3:4b" }; }
      return done(id);
    },
    async close() {}
  });
  await new ConsultationRun(open).send(row, "Un", [qwen, relay("claude")], noop, noop);
  const [local, site] = row.turns[0].answers;
  assert.deepEqual([local.site, local.state, local.answeredModel, local.markdown], [undefined, "saved", "qwen3:4b", "Local Un"]);
  assert.match(local.source.key, /^brinfolio:/);
  assert.equal(local.source.url, "");
  const held = await readArchive(local.source.key);
  assert.equal(held.provider, "brinfolio");
  assert.equal(local.source.messageId, held.messages[1].id, "a brin can be kept from it");
  assert.deepEqual([held.messages[1].markdown, held.messages[1].engine.name, held.messages[1].model], ["Local Un", "Qwen local", "qwen3:4b"]);
  assert.equal(site.state, "saved");
  await new ConsultationRun(open).send(row, "Deux", [qwen], noop, noop);
  assert.deepEqual(given.at(-1), ["own:q", { key: local.source.key, url: "" }, ["user:Un", "assistant:Local Un"]], "its own exchanges, not the site's");
  const next = row.turns[1].answers[0];
  assert.equal(next.source.key, local.source.key, "the same conversation goes on");
  assert.deepEqual((await readArchive(local.source.key)).messages.map(each => each.markdown), ["Un", "Local Un", "Deux", "Local Deux"]);
  const added = { voice: "own:q~2", engine: qwen, initialMemory: "Mémoire de Claude\n- Contrainte : 500 €" };
  await new ConsultationRun(open).send(row, "Budget ?", [qwen, added], noop, noop);
  const [original, joined] = row.turns.at(-1).answers;
  assert.equal(original.markdown, "Local Budget ?");
  const joinedQuestion = added.initialMemory + "\n\nQuestion\nBudget ?";
  assert.equal(joined.markdown, "Local " + joinedQuestion);
  assert.equal((await readArchive(joined.source.key)).messages[0].markdown, joinedQuestion);
  await new ConsultationRun(open).send(row, "Suite", [added], noop, noop);
  assert.equal(row.turns.at(-1).answers[0].markdown, "Local Suite");
  assert.equal(given.at(-1)[2][0], "user:" + joinedQuestion);
  // Blocks joined in « Contexte »: sent before the question, kept on the answer for what the voice has.
  await new ConsultationRun(open).send(row, "Et Lyon ?", [{ ...added, joined: [{ label: "Décisions", text: "Décisions\n- Lyon" }] }], noop, noop);
  const withBlock = row.turns.at(-1).answers[0];
  assert.equal(withBlock.markdown, "Local Décisions\n- Lyon\n\nQuestion\nEt Lyon ?");
  assert.deepEqual(withBlock.joined, [{ label: "Décisions", text: "Décisions\n- Lyon" }]);
  assert.equal(withBlock.initialMemory, undefined, "the memory went with its first question only");
});

test("the Analyste's model is chosen on its own thread, and confirmed before sending", async () => {
  const turns = [];
  const chosen = [];
  const run = current => new ConsultationRun(() => ({
    async chooseModel(label) { chosen.push(label); },
    async models() { return { models: [], current }; },
    async reply() { return done("bilan"); },
    async close() {}
  }));
  await run("Thinking").discuss(turns, async () => {}, "Q", to("claude"), noop, noop, "Thinking");
  assert.deepEqual(chosen, ["Thinking"]);
  assert.equal(turns[0].answers[0].requestedModel, "Thinking");
  assert.equal(turns[0].answers[0].state, "saved");
  await run("Fast").discuss(turns, async () => {}, "Encore", to("claude"), noop, noop, "Thinking");
  assert.match(turns[1].answers[0].reason, /non confirmé/);
});

test("keeps a unique passage with its source and adds it to a folio only once", async () => {
  const built = await build({
    configFile: false, logLevel: "silent",
    plugins: [{
      name: "test-consultation-sources",
      resolveId(id) { if (id === "sources") return id; },
      load(id) {
        if (id === "sources") return `
          export * from "/src/views/library/consultation-brins.ts";
          export {saveArchive, getSummary} from "/src/data/store.ts";
          export {createFolio} from "/src/data/folios.ts";`;
      }
    }],
    build: { write: false, rollupOptions: {
      input: "sources", preserveEntrySignatures: "strict", output: { format: "es" }
    } }
  });
  const api = await import("data:text/javascript;base64," + Buffer.from(built.output[0].code).toString("base64"));
  const answer = { site:"gemini", state: "saved", source: { key: "gemini:test" }, markdown: "Un **extrait** à garder" };
  const archive = {
    key: answer.source.key, provider: "gemini", updatedAt: new Date().toISOString(),
    attachments: [], conversation: {title: "Test", url: "https://gemini.google.com/app/test"},
    messages: [{ id: "m", role: "assistant", markdown: answer.markdown, text: "Un extrait à garder" }]
  };
  await api.saveArchive(archive);
  const item = await api.keepAnswer(answer, "extrait");
  assert.equal((await api.keepAnswer(answer, "extrait")).brinId, item.brinId);
  assert.equal((await api.getSummary(archive.key)).brinCount, 1);
  const folio = await api.createFolio("Test", []);
  await api.addAnswerToFolio(folio.id, item);
  assert.deepEqual((await api.addAnswerToFolio(folio.id, item)).items, [item]);
  await assert.rejects(api.keepAnswer(answer, "absent"), /introuvable/);
  archive.messages.push({ ...archive.messages[0], id: "m2" });
  await api.saveArchive(archive);
  await assert.rejects(api.keepAnswer(answer), /plusieurs fois/);
  answer.source.messageId = "m2";
  assert.ok((await api.keepAnswer(answer)).brinId);
  archive.messages[1].markdown = "Révision suivante";
  await api.saveArchive(archive);
  await assert.rejects(api.keepAnswer(answer), /changé/);
});

test("comparison dialog sends only to checked sites and restores Markdown safely", async () => {
  const built = await build({
    configFile: false, logLevel: "silent",
    plugins: [
      brinfolioPlugins({ plugins: "web-relay" }),
      {
        name: "test-sites",
        enforce: "pre",
        resolveId(id, importer) {
          if (id === "dialog-fixture") return id;
          if (id === "./relay") return "mock-relay";
          if (id === "../../data/store" && importer?.endsWith("consultation-context.ts")) return "mock-memory-store";
        },
        load(id) {
          if (id === "dialog-fixture") return [
            'import "/src/plugins/library-host.ts";',
            'export * from "/src/views/library/consultation-dialog.ts";'
          ].join("\n");
          if (id === "mock-memory-store") return `export async function readArchive(key) {
            return key === "claude" ? {memory:{items:[{kind:"constraint",state:"active",text:"Budget de 500 €"}]}} : undefined;
          }`;
          if (id === "mock-relay") return `
            export const newConversationUrls = {gemini:"https://gemini.google.com/app"};
            export const hasRelayPlugin = () => true;
            export const canRelayAnswer = engine => engine.kind === "relay" && !!engine.site;
            export const openRelaySession = target => new RelaySession(target);
            export const freshRelaySession = provider => RelaySession.fresh(provider);
            export class RelaySession {
              static fresh(provider) { return new RelaySession({provider}); }
              constructor({provider}) { this.site = provider; }
              async models() {
                if (this.site === "gemini") throw new Error("Hors ligne");
                return {models: [{label:"Pro", detail:"Plus de réflexion", selected:true}]};
              }
              async chooseModel(label) { return label; }
              async reply(text, draw) {
                draw({ phase: "writing", markdown: "Brouillon de réponse" });
                window.tick?.();
                const summary = {key: this.site, url: "https://example.org"};
                if (this.site === "gemini") return {status:"failed", reason:"Timeout"};
                return {status:"done", markdown:"<img>**" + this.site + "**", update:{status:"updated", update:{summary}}};
              }
              async close() {}
            }`;
        }
      }
    ],
    build: { write: false, rollupOptions: {
      input: "dialog-fixture", preserveEntrySignatures: "strict",
      output: { format: "iife", name: "api", inlineDynamicImports: true }
    } }
  });
  const dom = new JSDOM("<body></body>", { runScripts: "outside-only" });
  const w = dom.window;
  w.indexedDB = indexedDB;
  w.IDBKeyRange = IDBKeyRange;
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.onclose(); };
  w.structuredClone = structuredClone;
  w.navigator.locks = { request: (_, options, callback) => callback({}) };
  const api = w.eval(built.output.find(item => item.type === "chunk").code + ";api");
  const find = selector => w.document.querySelector(selector);
  const ready = Promise.withResolvers();
  const observer = new w.MutationObserver(() => ready.resolve());
  observer.observe(w.document.body, { childList: true });
  const open = api.openConsultations("", undefined, undefined, true);
  await Promise.race([ready.promise, open]);
  observer.disconnect();
  assert.equal(find(".compare-review-note"), null, "no model on this machine, none chosen: no bilan, and nothing said about it");
  const field = find("textarea");
  field.value = "Q";
  field.dispatchEvent(new w.Event("input"));
  find("input[type=checkbox]").click();
  assert.equal(find("[type=submit]").disabled, true);
  const trigger = find('[data-site="chatgpt"] .choose-model');
  trigger.click();
  assert.equal(field.disabled, false);
  assert.equal(trigger.getAttribute("aria-expanded"), "true");
  const voicePanel = find(".compare-voice-menu");
  const voiceAction = kind => voicePanel.querySelector('[data-kind="' + kind + '"]');
  voiceAction("reread").click();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(voicePanel.textContent, /Plus de réflexion/);
  voicePanel.querySelector('[data-kind="model"]:last-child').click();
  assert.equal(trigger.textContent, "Par défaut");
  voiceAction("use").click();
  assert.equal(trigger.textContent, "Pro");
  assert.equal(voicePanel.hidden, true);
  trigger.click();
  voiceAction("reread").click();
  await new Promise(resolve => setImmediate(resolve));
  voiceAction("model").click();
  voicePanel.querySelector(".who-cancel").click();
  assert.equal(trigger.textContent, "Pro");
  find('[data-site="claude"] input').click();
  find('[data-site="gemini"] input').click();
  find('[data-site="gemini"] .choose-model').click();
  voiceAction("reread").click();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(voicePanel.textContent, /Hors ligne/);
  w.dispatchEvent(new w.KeyboardEvent("keydown", {key:"Escape"}));
  assert.equal(voicePanel.hidden, true);
  assert.equal(field.value, "Q");
  assert.equal(find("[type=submit]").disabled, false);
  const frames = [];
  let streamed = false;
  let addedDuringSend = false;
  const addRecipient = find(".compare-recipients .compose-add");
  assert.equal(addRecipient.hidden, false);
  w.requestAnimationFrame = callback => frames.push(callback);
  let time = 0;
  w.tick = () => {
    if (!addedDuringSend && find(".compare-grid article")) {
      addedDuringSend = true;
      assert.equal(addRecipient.disabled, false);
      for (let n = 2; n <= 4; n++) {
        addRecipient.click();
        find('.compare-engine-search [data-engine="relay:chatgpt"]').click();
        assert.equal(find('[data-voice="relay:chatgpt~' + n + '"] input').checked, true);
      }
      assert.equal(find("[type=submit]").disabled, true);
      assert.equal(w.document.querySelectorAll(".compare-grid article").length, 3);
    }
    time += 16;
    frames.splice(0).forEach(frame => frame(time));
    streamed ||= !!find(".live-weaving > section .live-ink");
  };
  await find("form").onsubmit(new w.Event("submit"));
  assert.ok(addedDuringSend);
  assert.ok(streamed);
  assert.ok(find(".live-weaving"), "saving lets the writer catch up");
  for (let i = 0; frames.length && i < 100; i++) w.tick();
  assert.equal(find(".live-weaving"), null);
  assert.ok(find(".live-knotted > section .compare-body"));
  const animations = [];
  w.Element.prototype.animate = function () {
    animations.push(this);
    return { cancel() {} };
  };
  w.Element.prototype.getBoundingClientRect = () => ({width: 200, left: 0});
  find(".toggle-summary").click();
  await new Promise(resolve => w.setTimeout(resolve, 120));
  assert.ok(animations.includes(find(".compare-thread")));
  animations.length = 0;
  w.matchMedia = () => ({matches:true});
  assert.equal(find(".toggle-summary").getAttribute("aria-expanded"), "false");
  find(".open-search").click();
  assert.equal(animations.length, 0);
  assert.equal(w.document.activeElement, find(".compare-summary input"));
  find('.reading-width [data-width="narrow"]').click();
  assert.equal(find(".consultation").dataset.reading, "narrow");
  const divider = find('article[data-slot="1"] .column-handle');
  divider.dispatchEvent(new w.KeyboardEvent("keydown", {key:"ArrowRight"}));
  assert.equal(divider.getAttribute("aria-valuenow"), "52");
  const grid = find(".compare-grid");
  grid.getBoundingClientRect = () => ({left:100, width:1000});
  divider.setPointerCapture = () => {};
  divider.hasPointerCapture = () => true;
  divider.onpointerdown({button:0, pointerId:1, preventDefault() {}});
  divider.onpointermove({clientX:700, pointerId:1});
  assert.equal(divider.getAttribute("aria-valuenow"), "60");
  divider.onlostpointercapture();
  assert.ok(!grid.classList.contains("resizing"));
  divider.ondblclick();
  assert.equal(divider.getAttribute("aria-valuenow"), "50");
  const handle = find(".compare-summary .resize-handle");
  handle.dispatchEvent(new w.KeyboardEvent("keydown", {key:"ArrowRight"}));
  assert.equal(find(".consultation").style.getPropertyValue("--sidebar-width"), "22%");
  handle.ondblclick();
  assert.equal(handle.getAttribute("aria-valuenow"), "20");
  assert.equal(w.document.querySelectorAll("article").length, 3);
  assert.equal(find("article:last-child").hidden, true);
  const original = find(".compare-body");
  find(".compare-progress button").click();
  assert.equal(find(".compare-focus .compare-body"), original);
  find(".compare-focus > button").click();
  assert.equal(find(".compare-grid .compare-body"), original);
  find(".compare-all").click();
  assert.equal(find("article:last-child").hidden, false);
  find("article:last-child button[aria-pressed]").click();
  assert.equal(find("article:last-child").dataset.slot, "0");
  find(".compare-all").click();
  const search = find(".compare-summary input");
  search.value = "chatgpt";
  search.oninput();
  find(".compare-summary nav button").click();
  assert.equal(find("article").hidden, false);
  assert.equal(find("article:last-child").dataset.slot, "0");
  find("[data-compose]").click();
  assert.equal(find(".compare-drawer").hidden, false);
  find("[data-dismiss]").click();
  assert.equal(find(".compare-drawer").hidden, true);
  assert.equal(find(".compare-body").textContent, "<img>chatgpt");
  assert.equal(find(".compare-body strong").textContent, "chatgpt");
  find("article:last-child .compare-target").click();
  find(".all-sites").click();
  assert.equal(trigger.textContent, "Pro");
  find("article:last-child .compare-target").click();
  assert.equal(field.value, "Q");
  assert.equal(find("article:last-child a").href, "https://gemini.google.com/app");
  assert.equal(find("input[type=checkbox]").checked, false);
  assert.equal(find('[data-site="gemini"] input').checked, true);
  find(".compare-recipients .compose-add").click();
  const recipientSearch = find(".compare-engine-search input");
  recipientSearch.value = "chatgpt";
  recipientSearch.dispatchEvent(new w.Event("input"));
  recipientSearch.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  assert.equal(find(".compare-engine-search").hidden, true);
  assert.equal(find('[data-voice="relay:chatgpt~2"] input').checked, true);
  assert.equal(find('[data-site="gemini"] input').checked, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(voicePanel.hidden, false);
  const chip = find('[data-voice="relay:chatgpt~2"] .choose-model');
  // A new voice: the memory of the consultation's one source conversation is joined at once, on « Contexte ».
  assert.match(chip.textContent, /Mémoire de Claude/i);
  assert.match(voicePanel.querySelector('[data-tab="context"]').textContent, /\+1/);
  // A second voice of ChatGPT: its model first, then its context, in two steps.
  assert.equal(voicePanel.querySelector('[data-tab="model"]').getAttribute("aria-selected"), "true", "another voice of a moteur opens on « Modèle »");
  assert.equal(voiceAction("use").textContent, "Suivant : Contexte →");
  voiceAction("use").click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(voicePanel.querySelector('[data-tab="context"]').getAttribute("aria-selected"), "true");
  assert.ok(voiceAction("back"), "« ← Modèle » to go back");
  let context = voicePanel.querySelector(".who-context");
  assert.match(context.textContent, /Déjà reçu/);
  const memoryBox = [...context.querySelectorAll(".who-context-offer")].find(each => /Mémoire de Claude/.test(each.textContent)).querySelector("input");
  assert.equal(memoryBox.checked, true);
  assert.match(context.textContent, /Budget de 500 €/);
  memoryBox.click();
  assert.doesNotMatch(voiceAction("use").textContent, /contexte/);
  voicePanel.querySelector(".who-cancel").click();
  assert.match(chip.textContent, /Mémoire de Claude/i, "« Annuler » keeps what was joined");
  chip.click();
  assert.equal(voicePanel.querySelector('[data-tab="model"]').getAttribute("aria-selected"), "true");
  await new Promise(resolve => setImmediate(resolve));
  voiceAction("to-context").click();
  await new Promise(resolve => setImmediate(resolve));
  context = voicePanel.querySelector(".who-context");
  const again = [...context.querySelectorAll(".who-context-offer input")].find(each => each.checked);
  assert.ok(again);
  assert.match(voiceAction("use").textContent, /\+ 1 contexte/);
  again.click();
  voiceAction("use").click();
  assert.equal(chip.querySelector(".recipient-memory"), null);
  assert.match(find(".relay-foot small").textContent, /Seul le texte du message/);
  assert.equal(field.value, "Q");
  assert.equal(find("img"), null);
  find(".compare-analyst").click();
  const analyst = find(".analyst");
  assert.match(analyst.querySelector("textarea").value, /chatgpt/);
  w.prompt = () => "Conserver les sources";
  find("[data-decisions]").click();
  find(".decision-list button").click();
  await new Promise(resolve => {
    const change = new w.MutationObserver(() => {
      if (find("[data-decisions]").textContent.includes("1")) {
        change.disconnect();
        resolve();
      }
    });
    change.observe(find("[data-decisions]"), { childList: true });
  });
  assert.doesNotMatch(analyst.querySelector("textarea").value, /Conserver les sources/);
  analyst.querySelector("fieldset input").click();
  assert.doesNotMatch(analyst.querySelector("textarea").value, /chatgpt/);
  analyst.querySelector(".analyst-attach").click();
  analyst.querySelector('.analyst-attach-menu [data-context="decisions"]').click();
  const block = analyst.querySelector(".analyst-block");
  assert.equal(block.querySelector(".analyst-block-name").textContent, "Décisions confirmées");
  assert.match(block.querySelector(".analyst-block-excerpt").textContent, /Conserver les sources/);
  assert.doesNotMatch(analyst.querySelector(".analyst-field textarea").value, /Conserver les sources/, "a block, not words in the question");
  // Who answers: a moteur is offered on the chip. As on the first question's page, the chip opens « Qui répond »
  // for that moteur only; « Changer de moteur… » opens the search, small enough for the column.
  const provider = analyst.querySelector(".analyst-who");
  for (let i = 0; i < 50 && !provider.dataset.tone; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(provider.dataset.tone, "a moteur offered");
  assert.equal(analyst.querySelector("[type=submit]").disabled, false);
  provider.click();
  const who = analyst.querySelector(".analyst-who-panel");
  assert.equal(who.querySelectorAll('[data-kind="engine"]').length <= 1, true, "only the moteur chosen");
  who.querySelector(".analyst-change-engine").click();
  assert.equal(who.hidden, true);
  const engineSearch = analyst.querySelector(".analyst-engine-search");
  assert.equal(engineSearch.hidden, false);
  [...engineSearch.querySelectorAll(".engine-row")].find(row => /^Claude/.test(row.querySelector(".engine-row-name").textContent)).click();
  assert.equal(engineSearch.hidden, true);
  assert.match(provider.textContent, /^Claude/);
  await analyst.querySelector("form").onsubmit(new w.Event("submit"));
  w.tick();
  assert.equal(analyst.querySelector(".compare-body strong").textContent, "claude");
  // The dialogue goes on with its moteur: only its model and power can change.
  provider.click();
  assert.ok([...who.querySelectorAll('[data-kind="engine"]')].every(option => /Claude/.test(option.textContent)));
  assert.doesNotMatch(who.textContent, /ChatGPT|Gemini/);
  assert.equal(who.querySelector(".analyst-change-engine"), null, "no other moteur in a dialogue begun");
  who.querySelector(".who-cancel").click();
  assert.equal(who.hidden, true);
  analyst.querySelector("[data-dismiss]").click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(find(".compare-analyst").textContent, "Discuter du bilan");
  const picker = find("select");
  picker.selectedIndex = 0;
  picker.onchange();
  picker.selectedIndex = 1;
  picker.onchange();
  assert.equal(find(".compare-body strong").textContent, "chatgpt");
  assert.match(find("article:last-child small").textContent, /Timeout/);
  find("[data-close]").click();
  await open;
  w.close();
});

test("comparison restores the archived components, table tools and final relay markup", async () => {
  const built = await build({
    configFile: false, logLevel: "silent",
    plugins: [{
      name: "source-message", enforce: "pre",
      resolveId(id, importer) { if (id === "../../data/store" && importer?.endsWith("consultation-stream.ts")) return "test-store"; },
      load(id) { if (id === "test-store") return "export async function readArchive() { return window.archive; }"; }
    }],
    build: {write:false, rollupOptions: {
      input: "src/views/library/consultation-stream.ts", preserveEntrySignatures:"strict",
      output: {format:"iife", name:"api", inlineDynamicImports:true}
    }}
  });
  const w = new JSDOM('<article><section></section><button class="compare-repair"></button></article>', {runScripts:"outside-only"}).window;
  const {streamAnswer} = w.eval(built.output.find(item => item.type === "chunk").code + ";api");
  const body = w.document.querySelector("section");
  w.archive = {provider:"chatgpt", messages:[{
    role:"assistant", markdown:"1 Observer",
    html:'<div class="bf-row"><b>1</b><strong>Observer</strong></div><table><tr><th>Impact</th></tr></table>'
  }]};
  const answer = {site:"chatgpt", state:"saved", source:{key:"key"}, markdown:"1 Observer"};
  const repair = w.document.querySelector(".compare-repair");
  const render = streamAnswer(body, answer);
  answer.state = "failed";
  render();
  assert.equal(repair.hidden, false);
  render({phase:"opening"});
  assert.equal(repair.hidden, true);
  answer.state = "saved";
  render();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(repair.hidden, true);
  assert.equal(body.querySelector(".bf-row strong").textContent, "Observer");
  assert.ok(body.querySelector(".bf-table .bf-table-scroll th"));
  body.querySelector("table").dispatchEvent(new w.MouseEvent("mouseover", {bubbles:true}));
  assert.ok(w.document.querySelector(".bf-block-tools button"));
  w.archive.messages.push(w.archive.messages[0]);
  const next = body.parentElement.cloneNode(false);
  w.document.body.append(next);
  const section = w.document.createElement("section");
  const missingRepair = repair.cloneNode();
  next.append(section, missingRepair);
  const draw = streamAnswer(section, answer);
  draw({phase:"writing", markdown:answer.markdown, html:"<em>Observer</em>"});
  draw({phase:"saving"});
  draw();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(missingRepair.hidden, false);
  assert.equal(section.querySelector("em").textContent, "Observer");
  assert.equal(section.querySelector("table"), null);
  w.close();
});

test("comparison keeps a selection in the right archive even with identical message ids", async () => {
  const built = await build({
    configFile:false, logLevel:"silent",
    plugins:[{
      name:"brin-fixture",
      resolveId(id) { if (id === "brin-fixture") return id; },
      load(id) {
        if (id === "brin-fixture") return `
          export { startComparisonBrins, endBrins, messagePassage } from "/src/views/library/brin-reader.ts";
          export { streamAnswer } from "/src/views/library/consultation-stream.ts";
          export { saveArchive, readArchive } from "/src/data/store.ts";`;
      }
    }],
    build:{write:false,rollupOptions:{input:"brin-fixture", preserveEntrySignatures:"strict",
      output:{format:"iife",name:"api",inlineDynamicImports:true}}}
  });
  const w = new JSDOM('<div class="consultation"></div>', {runScripts:"outside-only",url:"https://example.org"}).window;
  w.indexedDB = indexedDB;
  w.IDBKeyRange = IDBKeyRange;
  w.structuredClone = structuredClone;
  const api = w.eval(built.output.find(item => item.type === "chunk").code + ";api");
  const root = w.document.querySelector(".consultation");
  api.startComparisonBrins(root);
  for (const site of ["chatgpt","claude"]) {
    const key = site + ":selection";
    await api.saveArchive({key, provider:site, updatedAt:new Date().toISOString(), attachments:[],
      conversation:{title:"Test",url:"https://example.org/" + site},
      messages:[{id:"same", role:"assistant", markdown:"Un extrait",text:"Un extrait",html:"<p>Un extrait</p>"}]});
    const card = w.document.createElement("article");
    card.innerHTML = '<div class="compare-bar"></div><section><div class="compare-body"></div></section>';
    root.append(card);
    const ready = Promise.withResolvers();
    api.streamAnswer(card.querySelector(".compare-body"), {site,state:"saved",source:{key},markdown:"Un extrait"}, ready.resolve)();
    await ready.promise;
  }
  const [first, second] = root.querySelectorAll("article");
  for (const article of [first, second]) {
    const tools = article.querySelector(".bf-message-tools");
    assert.ok(tools.querySelector('[aria-label="Copier la réponse"]'));
    assert.ok(tools.querySelector('[aria-label="Copier en Markdown"]'));
    assert.equal(tools.querySelectorAll('[aria-label^="Retenir"]').length, 1);
  }
  const word = second.querySelector("p").firstChild;
  const range = w.document.createRange();
  range.setStart(word,3);
  range.setEnd(word,10);
  w.getSelection().addRange(range);
  word.parentElement.dispatchEvent(new w.MouseEvent("dblclick", {bubbles:true}));
  assert.equal(first.querySelector(".brin-keep"),null);
  assert.ok(second.querySelector(".brin-keep:not([hidden])"));
  assert.equal(api.messagePassage(second).input.quote.exact, "extrait");
  assert.equal(api.messagePassage(first).excerpt, false);
  const retained = new Promise(resolve => root.addEventListener("consultation-brin",resolve,{once:true}));
  w.document.dispatchEvent(new w.KeyboardEvent("keydown",{key:"r"}));
  await retained;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(second.querySelector("mark.brin").textContent,"extrait");
  assert.equal(second.querySelector(".brin-marker").textContent,"1");
  assert.ok(second.querySelector(".brin-panel textarea"));
  assert.equal((await api.readArchive("claude:selection")).brins[0].quote.exact,"extrait");
  assert.equal((await api.readArchive("chatgpt:selection")).brins?.length ?? 0,0);
  api.endBrins();
  w.close();
});
