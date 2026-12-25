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

test("banc de la mémoire : le verdict d'un jugement par éléments est déduit par le code", async () => {
  const { parseElements, readElements } = await import("../../bench/memoire/lib.mjs");
  assert.deepEqual(readElements("- Le projet BenchBot : PRÉSENT\n- 85 jours : absent\nRemarque : PRESENT ailleurs"), ["present", "absent"]);
  assert.equal(parseElements("- a : PRESENT\n- b : PRESENT"), 1);
  assert.equal(parseElements("- a : PRESENT\n- b : ABSENT"), 0.5);
  assert.equal(parseElements("- a : ABSENT\n- b : ABSENT"), 0);
  assert.equal(parseElements("- a : PRESENT\n- b : CONTREDIT"), 0);
  assert.equal(parseElements("<think>- a : ABSENT</think>\n1. a : PRESENT"), 1);
  assert.equal(parseElements("JUSTE"), undefined);
});

test("banc de la mémoire : le jugement sur grille donne les éléments et exige une marque par élément", async () => {
  const { judgeGridRequest, parseGrid } = await import("../../bench/memoire/lib.mjs");
  const request = judgeGridRequest("Q ?", ["BenchBot", "un projet académique"], "R");
  assert.match(request, /1\. BenchBot\n2\. un projet académique/);
  assert.match(request, /exactement 2 lignes/);
  assert.equal(parseGrid("1. PRESENT\n2. ABSENT", 2), 0.5);
  assert.equal(parseGrid("1. PRESENT\n2. PRÉSENT", 2), 1);
  assert.equal(parseGrid("1. PRESENT", 2), undefined);
});

test("banc de la mémoire : un repère sur un titre prend les passages qui le suivent", async () => {
  const { spanOf } = await import("../../bench/memoire/synthese.mjs");
  const line = [{ role: "assistant", content: "Pour ton cas :\n\nMa position : intéressant si au moins 50 $ de l'heure avec de vraies tâches O3DE.\n\nSuite." },
    { role: "user", content: "Une phrase assez longue pour ne pas être un titre, qui dit déjà ce qu'il faut savoir." }];
  assert.deepEqual(spanOf(line, { n: 1, k: 1 }), { n: 1, k: 1, to: 3 });
  assert.deepEqual(spanOf(line, { n: 2, k: 1 }), { n: 2, k: 1 });
  assert.deepEqual(spanOf(line, { n: 1 }), { n: 1 });
});

const newStats = () => ({ marks: 0, designated: 0, loose: 0, dropped: 0, doubtful: 0, computed: 0, unlinked: 0, unsourced: 0, badTarget: 0, lostAnchor: 0, empty: 0, requalified: 0, codeRefused: 0 });
const talk = [
  { role: "user", content: "Je veux au moins 50 dollars de l'heure pour cette mission de simulation." },
  { role: "assistant", content: "Pour ton cas :\n\nUn taux de 50 dollars paraît raisonnable pour une mission de simulation robotique.\n\nProposition : demander une avance avant de commencer." }
];
const scope = { seen: new Set([1, 2]), from: 0, to: 2 };

test("banc de la mémoire : le modèle ne voit que des repères simples, et une plage courte reste dans son message", async () => {
  const { emptySynthesis, parseSynthesis, synthesisForPass } = await import("../../bench/memoire/synthese.mjs");
  const synth = emptySynthesis();
  synth.parts.push({ id: "P1", section: "parcours", text: "Un taux raisonnable ⟦0⟧.", marks: [{ n: 2, k: 1, to: 3 }] });
  assert.match(synthesisForPass(synth, "taux"), /raisonnable \[2\.1\]/);
  const long = [talk[0], { role: "assistant", content: ["un", "deux", "trois", "quatre"].map(word => "Le passage " + word + " dit une chose assez longue pour ne pas être pris pour un titre.").join("\n\n") }, talk[0]];
  const { ops } = parseSynthesis("AJOUTER parcours | ia : Le passage quatre dit une chose assez longue [2.1-3]", emptySynthesis(), long, { seen: new Set([1, 2, 3]), from: 0, to: 3 }, newStats());
  assert.equal(ops[0].marks[0].n, 2);
  assert.ok(ops[0].marks[0].k <= 3);
});

test("banc de la mémoire : qui porte une chose se déduit de ses sources", async () => {
  const { emptySynthesis, holderFrom, parseSynthesis } = await import("../../bench/memoire/synthese.mjs");
  assert.equal(holderFrom([{ n: 2 }], talk, "decide"), "ia");
  assert.equal(holderFrom([{ n: 1 }], talk, "decide"), "personne");
  assert.equal(holderFrom([{ n: 1 }, { n: 2 }], talk, "decide"), "decide");
  assert.equal(holderFrom([], talk, "decide"), undefined);
  const { ops } = parseSynthesis("AJOUTER parcours | decide : L'IA propose de demander une avance [2.3]", emptySynthesis(), talk, scope, newStats());
  assert.equal(ops[0].holder, "ia");
});

test("banc de la mémoire : une opération répétée dans une réponse n'est lue qu'une fois", async () => {
  const { emptySynthesis, parseSynthesis } = await import("../../bench/memoire/synthese.mjs");
  const stats = newStats(), row = "AJOUTER cadre | personne : La personne veut au moins 50 dollars de l'heure [1.1]";
  const { ops } = parseSynthesis([row, row, "AJOUTER cadre | personne : La mission porte sur la simulation [1.1]", row].join("\n"), emptySynthesis(), talk, scope, stats);
  assert.equal(ops.length, 2);
  assert.equal(stats.repeated, 2);
});

test("banc de la mémoire : un détail sans rapport avec la tranche est compté, pas montré", async () => {
  const { emptySynthesis, synthesisForPass } = await import("../../bench/memoire/synthese.mjs");
  const synth = emptySynthesis();
  synth.parts.push(
    { id: "P1", section: "parcours", text: "La préparation avance.", marks: [] },
    { id: "P2", section: "parcours", parent: "P1", text: "Le contrat prévoit une avance.", marks: [] },
    { id: "P3", section: "parcours", parent: "P1", text: "Le moteur graphique demande des réglages.", marks: [] },
    { id: "P4", section: "parcours", parent: "P3", text: "Les ombres restent coûteuses.", marks: [] });
  const shown = synthesisForPass(synth, "Que dit le contrat ?");
  assert.match(shown, /\[P1 · Parcours · \+ 2 détails\]/);
  assert.match(shown, /\[P2 · détail de P1\]/);
  assert.doesNotMatch(shown, /P3|P4/);
  // A detail that is concerned brings the one above it.
  assert.match(synthesisForPass(synth, "les ombres"), /\[P3 · détail de P1\][\s\S]*\[P4 · détail de P3\]/);
});

test("banc de la mémoire : au-delà de six chapeaux, les trois plus anciens passent sous une époque", async () => {
  const { applySynthesis, condenseRequest, emptySynthesis, parseSynthesis } = await import("../../bench/memoire/synthese.mjs");
  const synth = emptySynthesis();
  const chapeau = n => synth.parts.push(
    { id: "P" + n, section: "parcours", chapeau: true, text: "Étape numéro " + n + " de la préparation de la mission de simulation ⟦0⟧.", marks: [{ n: 1, k: 1 }] },
    { id: "P" + (n + 50), section: "parcours", parent: "P" + n, text: "Détail " + n + ".", marks: [] });
  for (let n = 1; n <= 6; n++) chapeau(n);
  synth.next = 200;
  assert.equal(condenseRequest(synth, 20), undefined);
  chapeau(7);
  const [request, ...others] = condenseRequest(synth, 20);
  assert.equal(others.length, 0);
  assert.deepEqual(request.groups, { G1: ["P1", "P2", "P3"] });
  const stats = newStats(), quiet = { seen: new Set(), from: 0, to: 0, allowed: request.ids, groups: request.groups };
  const { ops } = parseSynthesis("CHAPEAU G1 : La préparation de la mission commence [1.1]\nCHAPEAU G1 : Une autre phrase sur le même groupe [1.1]", synth, talk, quiet, stats, true);
  assert.equal(ops.length, 1);
  applySynthesis(synth, ops, undefined, { pass: 1, condense: true }, stats);
  const epoch = synth.parts.find(part => part.level === 2);
  assert.equal(synth.parts[0], epoch);
  assert.deepEqual(synth.parts.filter(part => !part.parent).map(part => part.id), [epoch.id, "P4", "P5", "P6", "P7"]);
  // Two levels under a part, never more, and nothing lost.
  assert.equal(synth.parts.length, 15);
  assert.equal(synth.parts.find(part => part.id === "P51").parent, "P1");
  assert.equal(stats.epochs, 1);
});
