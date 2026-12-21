import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "vite";

/** Moteurs with an API key (docs/moteurs.md, step 5): Anthropic's Messages API, OpenAI-compatible ones. */
const load = async input => {
  const bundle = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, rollupOptions: { input, preserveEntrySignatures: "strict", output: { format: "es", inlineDynamicImports: true } } }
  });
  return import("data:text/javascript;base64," + Buffer.from(bundle.output[0].code).toString("base64"));
};
const anthropic = await load("src/views/library/anthropic-session.ts");
const openai = await load("src/views/library/openai-session.ts");

/** Server-sent events, as the APIs stream them: « event: … » lines, then « data: {…} ». */
const sse = events => new Response(events.map(([name, data]) => "event: " + name + "\ndata: " + JSON.stringify(data) + "\n\n").join(""));

const claude = { id: "own:a", name: "Claude API", kind: "anthropic", url: "https://api.anthropic.com/v1", model: "claude-opus-5-5", usesKey: true };

test("Anthropic's API: the key in its header, the dialogue before the question, the reply followed as written", async () => {
  const asked = [];
  const fetch = async (url, init = {}) => {
    asked.push({ url, headers: init.headers, body: init.body && JSON.parse(init.body) });
    if (url.endsWith("/models?limit=100")) return Response.json({ data: [{ id: "claude-opus-5-5", display_name: "Claude Opus 5.5" }, { id: "claude-haiku-5-5", display_name: "Claude Haiku 5.5" }] });
    return sse([
      ["message_start", { type: "message_start", message: { model: "claude-opus-5-5", usage: { input_tokens: 12, output_tokens: 1 } } }],
      ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
      ["ping", { type: "ping" }],
      ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Bon" } }],
      ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "jour." } }],
      ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 3 } }],
      ["message_stop", { type: "message_stop" }]
    ]);
  };
  const session = new anthropic.AnthropicSession(claude, fetch, async id => id === "own:a" ? "sk-ant-test" : undefined);
  const menu = await session.models();
  assert.deepEqual(menu.models.map(m => [m.label, m.detail, m.selected]), [["claude-opus-5-5", "Claude Opus 5.5", true], ["claude-haiku-5-5", "Claude Haiku 5.5", false]]);
  const steps = [];
  const outcome = await session.reply("Et ensuite ?", step => steps.push(step.phase === "writing" ? step.markdown : step.phase),
    [{ role: "user", content: "Salut" }, { role: "assistant", content: "Bonjour" }]);
  assert.deepEqual(outcome, { status: "done", markdown: "Bonjour.", model: "claude-opus-5-5", usage: { input: 12, output: 3 } });
  assert.deepEqual(steps, ["sending", "waiting", "Bon", "Bonjour."]);
  const sent = asked.at(-1);
  assert.equal(sent.url, "https://api.anthropic.com/v1/messages");
  assert.equal(sent.headers["x-api-key"], "sk-ant-test");
  assert.equal(sent.headers["anthropic-version"], "2023-06-01");
  assert.equal(sent.headers["anthropic-dangerous-direct-browser-access"], "true");
  assert.equal(sent.body.model, "claude-opus-5-5");
  assert.equal(sent.body.stream, true);
  assert.ok(sent.body.max_tokens > 0);
  assert.deepEqual(sent.body.messages, [{ role: "user", content: "Salut" }, { role: "assistant", content: "Bonjour" }, { role: "user", content: "Et ensuite ?" }]);
});

test("Anthropic's API says what is wrong: no key here, a key refused, an error mid-stream, no model", async () => {
  const none = new anthropic.AnthropicSession(claude, async () => { throw new Error("never sent"); }, async () => undefined);
  assert.match((await none.reply("?", () => {})).reason, /La clé d’API de « Claude API » est à saisir sur cet appareil/);
  await assert.rejects(none.models(), /à saisir sur cet appareil/);
  const refused = new anthropic.AnthropicSession(claude, async () => Response.json({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }, { status: 401 }), async () => "sk");
  assert.equal((await refused.reply("?", () => {})).reason, "« Claude API » refuse la clé d’API (401) : invalid x-api-key");
  const cut = new anthropic.AnthropicSession(claude, async () => sse([
    ["content_block_delta", { type: "content_block_delta", delta: { type: "text_delta", text: "Dé" } }],
    ["error", { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }]
  ]), async () => "sk");
  assert.deepEqual(await cut.reply("?", () => {}), { status: "failed", reason: "« Claude API » s’est interrompu : Overloaded", markdown: "Dé" });
  const unset = new anthropic.AnthropicSession({ ...claude, model: undefined }, async () => { throw new Error("never sent"); }, async () => "sk");
  assert.match((await unset.reply("?", () => {})).reason, /Aucun modèle choisi/);
});

test("an OpenAI-compatible API with a key: in its header, from the page only, never through the local program", async () => {
  const mistral = { id: "own:m", name: "Mistral", kind: "openai", url: "https://api.mistral.ai/v1", model: "mistral-large-latest", usesKey: true };
  const asked = [];
  const host = async () => ({ version: 4, request: () => { throw new Error("the key went to the local program"); } });
  const session = new openai.OpenAiSession(mistral, host, async (url, init) => {
    asked.push([url, init.headers.authorization]);
    if (url.endsWith("/models")) return Response.json({ data: [{ id: "mistral-large-latest" }] });
    return new Response("data: " + JSON.stringify({ model: "mistral-large-2511", choices: [{ delta: { content: "Oui." } }] }) + "\n\ndata: [DONE]\n\n");
  }, async () => "sk-mistral");
  assert.deepEqual((await session.models()).models.map(m => m.label), ["mistral-large-latest"]);
  assert.deepEqual(await session.reply("?", () => {}), { status: "done", markdown: "Oui.", model: "mistral-large-2511" });
  assert.deepEqual(asked, [["https://api.mistral.ai/v1/models", "Bearer sk-mistral"], ["https://api.mistral.ai/v1/chat/completions", "Bearer sk-mistral"]]);
  const limited = new openai.OpenAiSession(mistral, host, async () => Response.json({ error: { message: "Rate limit exceeded" } }, { status: 429 }), async () => "sk");
  assert.equal((await limited.reply("?", () => {})).reason, "« Mistral » limite les demandes pour le moment (429) : Rate limit exceeded");
  const keyless = new openai.OpenAiSession(mistral, host, async () => { throw new Error("never sent"); }, async () => undefined);
  assert.match((await keyless.reply("?", () => {})).reason, /La clé d’API de « Mistral » est à saisir sur cet appareil/);
});

test("an API the page may not call is reached through the local program (version 5), given the key; Anthropic's only at its own address", async () => {
  const together = { id: "own:t", name: "Together", kind: "openai", url: "https://api.together.xyz/v1", model: "m", usesKey: true };
  const never = async () => { throw new Error("not from the page"); };
  const asked = [];
  let reads = 0;
  const host = version => async () => ({ version, request: async (op, fields) => {
    asked.push([op, fields.key]);
    if (op === "chatStart") return { chat: "1" };
    if (op === "chatRead") return ++reads < 2 ? { text: "O", done: false } : { text: "Oui", done: true };
    if (op === "chatModels") return { models: ["m"] };
  } });
  const through = new openai.OpenAiSession(together, host(5), never, async () => "sk-together");
  assert.deepEqual(await through.reply("?", () => {}), { status: "done", markdown: "Oui" });
  assert.deepEqual((await through.models()).models.map(m => m.label), ["m"]);
  assert.deepEqual(asked, [["chatStart", "sk-together"], ["chatRead", undefined], ["chatRead", undefined], ["chatModels", "sk-together"]]);
  const old = new openai.OpenAiSession(together, host(4), never, async () => "sk");
  assert.match((await old.reply("?", () => {})).reason, /ne peut être joint que par la base centrale, version 5/);
  const none = new openai.OpenAiSession(together, async () => undefined, never, async () => "sk");
  await assert.rejects(none.models(), /version 5/);
  const proxy = new anthropic.AnthropicSession({ ...claude, url: "https://proxy.example/v1" }, never, async () => "sk");
  assert.match((await proxy.reply("?", () => {})).reason, /seule l’adresse https:\/\/api\.anthropic\.com\/v1/);
});

test("the local program adds the key to what it relays, and keeps nothing of it", async () => {
  const { chatModels, chatStart, chatRead } = await import("../../host/archivist-host.mjs");
  const seen = [];
  const fetch = async (url, init) => {
    seen.push([url, init.headers.authorization]);
    if (url.endsWith("/models")) return Response.json({ data: [{ id: "m" }] });
    return new Response("data: " + JSON.stringify({ choices: [{ delta: { content: "Oui" } }] }) + "\n\ndata: [DONE]\n\n");
  };
  assert.deepEqual(await chatModels({ url: "https://api.together.xyz/v1", key: "sk-1" }, fetch), { models: ["m"] });
  const { chat } = chatStart({ url: "https://api.together.xyz/v1", key: "sk-1", messages: [{ role: "user", content: "?" }] }, fetch);
  let read;
  for (let i = 0; i < 100 && !(read = chatRead({ chat })).done; i++) await new Promise(r => setTimeout(r, 5));
  assert.equal(read.text, "Oui");
  assert.deepEqual(seen, [["https://api.together.xyz/v1/models", "Bearer sk-1"], ["https://api.together.xyz/v1/chat/completions", "Bearer sk-1"]]);
  assert.throws(() => chatStart({ url: "https://x.example/v1", key: "two words", messages: [{ role: "user", content: "?" }] }, fetch), /Clé d’API illisible/);
  await chatModels({ url: "http://localhost:1/v1" }, async (url, init) => { assert.equal(init.headers.authorization, undefined); return Response.json({ data: [] }); });
});

/** A ledger as engine-usage.ts keeps it, in memory: what was counted, and a cap. */
const ledger = (used = 0) => {
  const added = [];
  return { added, async check(engine) { if (engine.monthlyTokens && used >= engine.monthlyTokens) throw new Error("plafond atteint"); }, async add(engine, usage) { added.push([engine.id, usage]); } };
};

test("the tokens each API counted: given with the answer and noted; none sent once the month's cap is reached", async () => {
  // Anthropic's count: the question's with its cache, then the reply's as it adds up.
  const book = ledger();
  const session = new anthropic.AnthropicSession(claude, async () => sse([
    ["message_start", { type: "message_start", message: { model: "m", usage: { input_tokens: 10, cache_read_input_tokens: 90, cache_creation_input_tokens: 5, output_tokens: 1 } } }],
    ["content_block_delta", { type: "content_block_delta", delta: { type: "text_delta", text: "Oui" } }],
    ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 7 } }]
  ]), async () => "sk", book);
  assert.deepEqual((await session.reply("?", () => {})).usage, { input: 105, output: 7 });
  assert.deepEqual(book.added, [["own:a", { input: 105, output: 7 }]]);

  // An OpenAI-compatible API is asked for its count; Mistral's is not asked, and counts anyway.
  const bodies = [];
  const stream = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response("data: " + JSON.stringify({ choices: [{ delta: { content: "Oui" } }] }) + "\n\n" +
      "data: " + JSON.stringify({ choices: [], usage: { prompt_tokens: 20, completion_tokens: 4, total_tokens: 24 } }) + "\n\ndata: [DONE]\n\n");
  };
  const openaiBook = ledger();
  const gpt = new openai.OpenAiSession({ id: "own:g", name: "GPT", kind: "openai", url: "https://api.openai.com/v1", model: "g", usesKey: true }, undefined, stream, async () => "sk", openaiBook);
  assert.deepEqual((await gpt.reply("?", () => {})).usage, { input: 20, output: 4 });
  assert.deepEqual(bodies[0].stream_options, { include_usage: true });
  const mistral = new openai.OpenAiSession({ id: "own:m", name: "Mistral", kind: "openai", url: "https://api.mistral.ai/v1", model: "m", usesKey: true }, undefined, stream, async () => "sk", openaiBook);
  assert.deepEqual((await mistral.reply("?", () => {})).usage, { input: 20, output: 4 });
  assert.equal(bodies[1].stream_options, undefined);
  assert.deepEqual(openaiBook.added.map(([id]) => id), ["own:g", "own:m"]);
  const local = new openai.OpenAiSession({ id: "own:q", name: "Q", kind: "openai", url: "http://localhost:1/v1" }, async () => undefined, stream, undefined, ledger());
  await local.reply("?", () => {});
  assert.equal(bodies[2].stream_options, undefined, "a local model is not asked");

  // The cap: nothing leaves.
  const capped = new anthropic.AnthropicSession({ ...claude, monthlyTokens: 1000 }, async () => { throw new Error("sent over the cap"); }, async () => "sk", ledger(1000));
  assert.deepEqual(await capped.reply("?", () => {}), { status: "failed", reason: "plafond atteint" });
});

test("the local program asks for the count when told to, and gives it", async () => {
  const { chatStart, chatRead } = await import("../../host/archivist-host.mjs");
  let body;
  const { chat } = chatStart({ url: "https://api.together.xyz/v1", key: "sk", includeUsage: true, messages: [{ role: "user", content: "?" }] }, async (url, init) => {
    body = JSON.parse(init.body);
    return new Response("data: " + JSON.stringify({ choices: [{ delta: { content: "Oui" } }] }) + "\n\ndata: " + JSON.stringify({ choices: [], usage: { prompt_tokens: 3, completion_tokens: 1 } }) + "\n\n");
  });
  let read;
  for (let i = 0; i < 100 && !(read = chatRead({ chat })).done; i++) await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(body.stream_options, { include_usage: true });
  assert.deepEqual(read.usage, { input: 3, output: 1 });
});

test("the power chosen for an API goes with the question: Anthropic's effort, an OpenAI-compatible reasoning_effort, through the local program from version 6", async () => {
  const bodies = [];
  const fetch = async (url, init = {}) => {
    bodies.push(JSON.parse(init.body));
    return url.endsWith("/messages")
      ? sse([["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Oui" } }], ["message_stop", { type: "message_stop" }]])
      : new Response("data: " + JSON.stringify({ choices: [{ delta: { content: "Oui" } }] }) + "\n\n");
  };
  const session = new anthropic.AnthropicSession(claude, fetch, async () => "sk", ledger(0));
  assert.equal((await session.reply("?", () => {})).status, "done");
  assert.equal(bodies.at(-1).output_config, undefined, "no power chosen: the model's own");
  assert.equal(await session.choosePower("Très haute", 0), "Très haute");
  await session.reply("?", () => {});
  assert.deepEqual(bodies.at(-1).output_config, { effort: "xhigh" });
  await assert.rejects(session.choosePower("Turbo", 0), /inconnue/);

  const api = { id: "own:o", name: "OpenAI", kind: "openai", url: "https://api.openai.com/v1", model: "gpt", usesKey: true };
  const direct = new openai.OpenAiSession(api, async () => undefined, fetch, async () => "sk", ledger(0));
  await direct.choosePower("Haute", 0);
  await direct.reply("?", () => {});
  assert.equal(bodies.at(-1).reasoning_effort, "high");

  const local = { id: "own:q", name: "Qwen", kind: "openai", url: "http://localhost:11434/v1", model: "qwen3:4b" };
  const started = [];
  const host = version => ({ version, request: async (op, fields) => {
    if (op === "chatStart") { started.push(fields.reasoningEffort); return { chat: "1" }; }
    return { text: "Oui", done: true };
  } });
  const through = new openai.OpenAiSession(local, async () => host(6), fetch, async () => undefined, ledger(0));
  await through.choosePower("Basse", 0);
  assert.equal((await through.reply("?", () => {})).status, "done");
  assert.deepEqual(started, ["low"]);
  const old = new openai.OpenAiSession(local, async () => host(5), fetch, async () => undefined, ledger(0));
  await old.choosePower("Basse", 0);
  assert.match((await old.reply("?", () => {})).reason, /version 6 au moins/);

  const { chatStart } = await import("../../host/archivist-host.mjs");
  const relayed = [];
  for (const reasoningEffort of ["medium", "extreme"]) {
    chatStart({ url: "http://localhost:11434/v1", reasoningEffort, messages: [{ role: "user", content: "?" }] }, async (url, init) => {
      relayed.push(JSON.parse(init.body).reasoning_effort);
      return new Response("");
    });
  }
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(relayed, ["medium", undefined], "only a known level is passed on");
});
