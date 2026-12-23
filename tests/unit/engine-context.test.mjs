import { test } from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { build } from "vite";

/** One module of the page, bundled alone. */
async function load(input) {
  const bundle = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, rollupOptions: { input, preserveEntrySignatures: "strict", output: { format: "es", inlineDynamicImports: true } } }
  });
  return import("data:text/javascript;base64," + Buffer.from(bundle.output[0].code).toString("base64"));
}

const { voiceReceived, voiceContext } = await load("src/views/library/consultation-context.ts");
const { voiceQuestion } = await load("src/data/consultations.ts");
const { talkContext, siteOwnContext } = await load("src/views/library/talk-context.ts");

const claude = { id: "relay:claude", name: "Claude", kind: "relay", site: "claude" };
const qwen = { id: "own:q", name: "Qwen", kind: "openai", url: "http://localhost:11434/v1", model: "qwen3:8b", contextTokens: 8192 };

test("a voice's question carries its memory and blocks first, each under its name", () => {
  assert.equal(voiceQuestion("Budget ?", {}), "Budget ?");
  assert.equal(voiceQuestion("Budget ?", { initialMemory: "Mémoire de Claude\n- 500 €", joined: [{ label: "Décisions", text: "Décisions\n- Lyon" }] }),
    "Mémoire de Claude\n- 500 €\n\nDécisions\n- Lyon\n\nQuestion\nBudget ?");
});

test("what a voice has received: its exchanges since its conversation began, and what was joined to them", () => {
  const answer = (voice, markdown, extra = {}) => ({ voice, engine: { id: voice, name: voice, kind: "openai" }, state: "answered", markdown, ...extra });
  const row = { id: "c", turns: [
    { question: "Un", createdAt: "", answers: [answer("own:q", "R1"), answer("relay:claude", "C1")] },
    { question: "Deux", createdAt: "", answers: [answer("own:q", "R2", { joined: [{ label: "Décisions confirmées", text: "Décisions confirmées\n- Lyon" }] })] },
    { question: "Trois", createdAt: "", answers: [answer("own:q", "", { state: "failed" })] }
  ] };
  const parts = voiceReceived(row, "own:q");
  assert.equal(parts[0].label, "3 questions et leurs réponses");
  assert.match(parts[0].text, /Question 2\nDeux\n\nRéponse\nR2/);
  assert.deepEqual(parts.slice(1).map(part => [part.label, part.note]), [["Décisions confirmées", "Avec la question 2"]]);
  // After a failure the voice starts again: only what came since.
  row.turns.push({ question: "Quatre", createdAt: "", answers: [answer("own:q", "R4")] });
  assert.deepEqual(voiceReceived(row, "own:q").map(part => part.label), ["La question 4 et sa réponse"]);
  assert.deepEqual(voiceReceived(row, "relay:claude").map(part => part.label), ["La question 1 et sa réponse"]);
});

test("a voice may be joined the other answers of the last question and the decisions", async () => {
  const row = { id: "c", decisions: ["Lyon"], turns: [{ question: "Où ?", createdAt: "", answers: [
    { voice: "own:q", engine: { id: "own:q", name: "Qwen", kind: "openai" }, state: "answered", markdown: "Paris" },
    { site: "claude", engine: { id: "relay:claude", name: "Claude", kind: "relay" }, state: "unsaved", markdown: "Lyon" }
  ] }] };
  const view = await voiceContext(row, "own:q", qwen);
  assert.deepEqual(view.offers.map(offer => offer.id), ["answer:0:relay:claude", "decisions"]);
  assert.match(view.offers[0].text, /^Réponse de Claude à la question 1\nLyon$/);
  assert.match(view.receivedNote, /redonnés à chaque question/);
});

function archive(extra = {}) {
  const message = (id, role, markdown, more = {}) => ({ id, index: 0, role, markdown, text: markdown, sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [], ...more });
  return {
    key: "brinfolio:t", provider: "brinfolio", conversation: { title: "T", url: "" },
    messages: [
      message("u1", "user", "Où ?"),
      message("a1", "assistant", "Lyon", { engine: claude, context: [{ label: "Mémoire de la conversation", chars: 40 }] }),
      message("u2", "user", "Pourquoi ?"),
      message("a2", "assistant", "Le budget", { engine: qwen })
    ],
    memory: { items: [{ id: "m", kind: "constraint", text: "500 € au plus", state: "active", sources: [], by: "person" }] },
    brins: [{ id: "b", messageId: "a1", markdown: "Lyon", quote: { exact: "Lyon", prefix: "", suffix: "" } }],
    ...extra
  };
}

test("a site: what it read on its own, what it missed goes anyway, the memory may be joined", async () => {
  const known = archive({ conversation: { title: "T", url: "", threads: { "relay:claude": { key: "claude:x", url: "https://claude.ai/chat/x", seen: "a1" } } } });
  const view = await talkContext(claude, known, undefined);
  assert.deepEqual(view.received.map(part => part.label), ["Messages 1 à 2", "Mémoire de la conversation"]);
  assert.equal(view.received[1].note, "Avec le message 1");
  assert.equal(view.automatic[0].label, "Les 2 messages qu’il n’a pas vus");
  assert.match(view.automatic[0].text, /Pourquoi \?/);
  assert.deepEqual(view.offers.map(offer => offer.id), ["brins", "memory"]);
  assert.match(view.offers[1].text, /500 € au plus/);
});

test("a moteur without a dialogue: given the conversation each time, its memory anyway; only the brins to join", async () => {
  const view = await talkContext(qwen, archive(), undefined);
  assert.deepEqual(view.received, []);
  assert.match(view.receivedNote, /Ne garde rien/);
  assert.ok(view.automatic.some(part => /Toute la conversation \(4 messages\)/.test(part.label)));
  assert.deepEqual(view.offers.map(offer => offer.id), ["brins"]);
});

test("a site in its own conversation has all of it; its memory and brins may be joined", async () => {
  const view = await siteOwnContext(archive({ provider: "claude", key: "claude:x" }));
  assert.equal(view.received[0].label, "Toute la conversation");
  assert.match(view.received[0].note, /^4 messages/);
  assert.deepEqual(view.automatic, []);
  assert.deepEqual(view.offers.map(offer => offer.id), ["brins", "memory"]);
  const empty = await siteOwnContext(undefined);
  assert.deepEqual([empty.received, empty.offers], [[], []]);
  assert.match(empty.noOffer, /nouvelle conversation/);
});
