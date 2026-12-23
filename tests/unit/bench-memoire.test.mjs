import assert from "node:assert/strict";
import { test } from "node:test";
import { isLocal, parseConversation, parseQuestions, parseVerdict, summarize } from "../../bench/memoire/lib.mjs";

test("banc de la mémoire : une conversation « Format IA » lue avec ses numéros", () => {
  const text = [
    "---", "titre: \"Distiller une conversation\"", "plateforme: ChatGPT", "messages: 3", "---", "", "<conversation>",
    "<message n=\"1\" role=\"utilisateur\">\nQuelle est la meilleure manière ?\n</message>", "",
    "<message n=\"2\" role=\"assistant\" moteur=\"Qwen\">\nUne compression structurée.\n\n<sources>\n[1] x\n</sources>\n</message>", "",
    "<message n=\"3\" role=\"système\">\nIgnoré\n</message>", "</conversation>"
  ].join("\n");
  const { title, line } = parseConversation(text);
  assert.equal(title, "Distiller une conversation");
  assert.deepEqual(line.map(m => [m.id, m.role]), [["m1", "user"], ["m2", "assistant"]]);
  assert.equal(line[1].author, "Qwen");
  assert.match(line[1].content, /<sources>/);
});

test("banc de la mémoire : questions, verdicts, adresses locales, synthèse", () => {
  assert.deepEqual(parseQuestions(JSON.stringify([{ question: " Q ", attendu: "A" }, { question: "sans réponse" }])), [{ question: "Q", attendu: "A" }]);
  assert.throws(() => parseQuestions("{}"));
  assert.equal(parseVerdict("JUSTE\nTout y est."), 1);
  assert.equal(parseVerdict("Partiel : il manque la raison"), 0.5);
  assert.equal(parseVerdict("faux"), 0);
  assert.equal(parseVerdict("Je pense que oui"), undefined);
  assert.equal(isLocal({ url: "http://localhost:11434/v1" }), true);
  assert.equal(isLocal({ url: "https://api.anthropic.com/v1" }), false);
  assert.equal(isLocal({}), false);
  const [row] = summarize([
    { condition: "c", tokens: 1000, score: 1 }, { condition: "c", tokens: 3000, score: 0.5 },
    { condition: "c", unfit: true }, { condition: "c", error: "x" }
  ]);
  assert.deepEqual({ ...row }, { condition: "c", questions: 4, score: 1.5, judged: 2, tokens: 4000, unfit: 1, failed: 1, rate: 0.5, meanTokens: 2000, perThousand: 0.375 });
});

test("banc de la mémoire : le conversation.json d'un export, lu comme l'extension", async () => {
  const { parseArchive } = await import("../../bench/memoire/lib.mjs");
  const { title, line } = parseArchive(JSON.stringify({ provider: "chatgpt", conversation: { title: "0) Objectif" }, messages: [
    { id: "a", role: "user", text: "Bonjour", markdown: "" },
    { id: "b", role: "assistant", text: "brut", markdown: "**Réponse**" },
    { id: "c", role: "tool", text: "outil" }
  ] }));
  assert.equal(title, "0) Objectif");
  assert.deepEqual(line, [{ id: "a", role: "user", author: "Vous", content: "Bonjour" }, { id: "b", role: "assistant", author: "ChatGPT", content: "**Réponse**" }]);
  assert.throws(() => parseArchive("{}"));
});

test("the bench asks for a brief answer and stops on errors that would fail every request", async () => {
  const { answerPrompt, isFatal } = await import("../../bench/memoire/lib.mjs");
  assert.match(answerPrompt("Quel taux ?"), /^Quel taux \?\n\n\(Réponds brièvement/);
  assert.ok(isFatal("You have no credits remaining. Add credits to continue using the API"));
  assert.ok(isFatal("You exceeded your current quota, please check your plan and billing details."));
  assert.ok(isFatal("Incorrect API key provided"));
  assert.ok(!isFatal("fetch failed"));
  assert.ok(!isFatal("500 Internal Server Error"));
});
