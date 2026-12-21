import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { build } from "vite";
import { chatModels, chatRead, chatStart, chatStop, engineUrl, handle } from "../../host/archivist-host.mjs";

/** A model served on this computer, as Ollama serves it: OpenAI-compatible, the reply streamed. */
async function fakeOllama(t, { refuseOrigin = false } = {}) {
  const seen = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", chunk => { body += chunk; });
    request.on("end", () => {
      seen.push({ url: request.url, origin: request.headers.origin, body: body && JSON.parse(body) });
      if (refuseOrigin && request.headers.origin) { response.writeHead(403); return response.end(); }
      if (request.url === "/v1/models") {
        response.writeHead(200, { "content-type": "application/json" });
        return response.end(JSON.stringify({ data: [{ id: "qwen3:4b" }, { id: "qwen3:8b" }] }));
      }
      response.writeHead(200, { "content-type": "text/event-stream" });
      const words = ["Bon", "jour", " !"];
      let i = 0;
      const next = () => {
        if (i < words.length) {
          const event = "data: " + JSON.stringify({ model: "qwen3:4b", choices: [{ delta: { content: words[i++] } }] }) + "\n\n";
          // An event cut in two, as the network may give it.
          response.write(event.slice(0, 10));
          response.write(event.slice(10));
          setTimeout(next, 5);
        } else response.end("data: [DONE]\n\n");
      };
      next();
    });
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return { url: "http://127.0.0.1:" + server.address().port + "/v1", seen };
}

const until = async (check, label) => {
  const deadline = Date.now() + 5000;
  while (!(await check())) {
    assert.ok(Date.now() < deadline, label);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
};

test("the local program: models listed, a reply started then read as written, without an Origin", async t => {
  const ollama = await fakeOllama(t, { refuseOrigin: true });
  assert.throws(() => engineUrl("file:///etc/passwd"), /refusée/);
  assert.deepEqual(await chatModels({ url: ollama.url + "/" }), { models: ["qwen3:4b", "qwen3:8b"] });
  const { chat } = await handle("unused", { op: "chatStart", url: ollama.url, model: "qwen3:4b", messages: [{ role: "user", content: "Salut" }] });
  let read;
  await until(() => (read = chatRead({ chat })).done, "reply done");
  assert.deepEqual(read, { text: "Bonjour !", done: true, model: "qwen3:4b" });
  assert.throws(() => chatRead({ chat }), /oubliée/, "forgotten once read to the end");
  const sent = ollama.seen.find(each => each.url === "/v1/chat/completions");
  assert.equal(sent.origin, undefined, "no Origin: Ollama takes it");
  assert.deepEqual(sent.body, { model: "qwen3:4b", messages: [{ role: "user", content: "Salut" }], stream: true });
  assert.throws(() => chatStart({ url: ollama.url, messages: [] }), /Aucun message/);
  const stopped = chatStart({ url: ollama.url, messages: [{ role: "user", content: "Long" }] }).chat;
  assert.deepEqual(chatStop({ chat: stopped }), {});
});

test("the local program says why a model failed", async t => {
  const { chat } = chatStart({ url: "http://127.0.0.1:9/v1", messages: [{ role: "user", content: "?" }] });
  let read;
  await until(() => (read = chatRead({ chat })).done, "failed");
  assert.ok(read.failed);
});

const session = await (async () => {
  const bundle = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, rollupOptions: { input: "src/views/library/openai-session.ts", preserveEntrySignatures: "strict",
      output: { format: "es", inlineDynamicImports: true } } }
  });
  return import("data:text/javascript;base64," + Buffer.from(bundle.output[0].code).toString("base64"));
})();

test("a local engine from the page: history sent before the question, the reply followed as written", async t => {
  const ollama = await fakeOllama(t);
  const engine = { id: "own:q", name: "Qwen local", kind: "openai", url: ollama.url, model: "qwen3:4b" };
  const local = new session.OpenAiSession(engine, async () => undefined);
  const menu = await local.models();
  assert.deepEqual(menu.models.map(m => [m.label, m.selected]), [["qwen3:4b", true], ["qwen3:8b", false]]);
  const steps = [];
  const outcome = await local.reply("Et ensuite ?", step => steps.push(step.phase === "writing" ? step.markdown : step.phase),
    [{ role: "user", content: "Salut" }, { role: "assistant", content: "Bonjour" }]);
  assert.deepEqual(outcome, { status: "done", markdown: "Bonjour !", model: "qwen3:4b" });
  assert.deepEqual(steps, ["sending", "waiting", "Bon", "Bonjour", "Bonjour !"]);
  assert.deepEqual(ollama.seen.at(-1).body.messages.map(m => m.content), ["Salut", "Bonjour", "Et ensuite ?"]);
});

test("a local engine says what to do when Ollama refuses the extension, or is not running", async t => {
  const engine = { id: "own:q", name: "Qwen local", kind: "openai", url: "http://localhost:11434/v1" };
  const refused = new session.OpenAiSession(engine, async () => undefined, async () => new Response("", { status: 403 }));
  assert.match((await refused.reply("?", () => {})).reason, /OLLAMA_ORIGINS=chrome-extension:\/\/\*/);
  const away = new session.OpenAiSession(engine, async () => undefined, async () => { throw new TypeError("Failed to fetch"); });
  assert.match((await away.reply("?", () => {})).reason, /ne répond pas à http:\/\/localhost:11434\/v1 : est-il lancé/);
});

test("a local engine through the local program when it is there", async () => {
  const asked = [];
  let reads = 0;
  const host = { version: 4, request: async (op, fields) => {
    asked.push(op);
    if (op === "chatStart") { assert.deepEqual(fields.messages, [{ role: "user", content: "Q" }]); return { chat: "1" }; }
    if (op === "chatRead") return ++reads < 2 ? { text: "Ré", done: false } : { text: "Réponse", done: true, model: "m" };
    if (op === "chatModels") return { models: ["m"] };
  } };
  const local = new session.OpenAiSession({ id: "own:q", name: "Q", kind: "openai", url: "http://localhost:1/v1" }, async () => host,
    async () => { throw new Error("not from the page"); });
  assert.deepEqual(await local.reply("Q", () => {}), { status: "done", markdown: "Réponse", model: "m" });
  assert.deepEqual((await local.models()).models.map(m => m.label), ["m"]);
  assert.deepEqual(asked, ["chatStart", "chatRead", "chatRead", "chatModels"]);
  const old = new session.OpenAiSession({ id: "own:q", name: "Q", kind: "openai", url: "http://localhost:1/v1" }, async () => ({ version: 3, request: () => { throw new Error("too old"); } }),
    async () => new Response(JSON.stringify({ data: [{ id: "direct" }] })));
  assert.deepEqual((await old.models()).models.map(m => m.label), ["direct"], "an older program: from the page");
});
