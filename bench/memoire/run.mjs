#!/usr/bin/env node
/**
 * Banc d'essai de la mémoire (docs/memoire.md, « Mesurer avant d'optimiser »).
 *
 * Pour chaque conversation du corpus, construit sa mémoire avec chaque moteur de la mémoire, par le
 * vrai code de Brinfolio (src/data/memory.ts), puis pose les questions au moteur de réponse, avec la
 * conversation entière, sans mémoire, et avec chaque mémoire, dans la taille d'un petit moteur. Un
 * juge compare chaque réponse à la réponse attendue. Voir bench/memoire/README.md.
 *
 *   node bench/memoire/run.mjs [--config chemin] [--essai] [--refaire]
 *     [--synthese] [--construire] [--seulement mot] [--moteurs mot,mot]
 *
 * --synthese : l'essai de la synthèse (bench/memoire/synthese.mjs) ; chaque moteur de la mémoire
 * construit aussi une synthèse par deltas et une compaction à la façon des fournisseurs.
 * --construire : les mémoires seulement, sans poser les questions.
 * --seulement : les conversations dont le fichier contient ce mot. --moteurs : les moteurs de la
 * mémoire dont le nom contient l'un de ces mots.
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import * as s from "./synthese.mjs";
import { answerPrompt, isFatal, isLocal, judgeRequest, parseArchive, parseConversation, parseQuestions, parseVerdict, slug, summarize } from "./lib.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const args = process.argv.slice(2);
const flag = name => args.includes(name);
const option = name => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : undefined; };

/** Le code de la mémoire, tel que l'extension le fait tourner. */
async function memoryModule() {
  const result = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: false, rollupOptions: { input: join(root, "src/data/memory.ts"), preserveEntrySignatures: "strict", output: { format: "es", inlineDynamicImports: true } } }
  });
  const code = result.output.find(entry => entry.type === "chunk").code;
  return import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
}

// ——— Moteurs ———

function keyOf(engine) {
  if (!engine.keyEnv) return undefined;
  const key = process.env[engine.keyEnv];
  if (!key) throw new Error("« " + engine.name + " » : la variable " + engine.keyEnv + " n'est pas définie.");
  return key;
}

/**
 * Une demande à un moteur : `history` comme planSend le donne (system, user, assistant), puis la
 * question. Rend le texte et les tokens comptés par le service quand il les donne.
 */
async function ask(engine, history, maxTokens = 2048) {
  const key = keyOf(engine);
  if (engine.kind === "anthropic") {
    const system = history.filter(each => each.role === "system").map(each => each.content).join("\n\n");
    const messages = [];
    for (const each of history.filter(each => each.role !== "system")) {
      const last = messages.at(-1);
      if (last?.role === each.role) last.content += "\n\n" + each.content;
      else messages.push({ role: each.role, content: each.content });
    }
    if (messages[0]?.role !== "user") messages.unshift({ role: "user", content: "(début de la conversation)" });
    const response = await fetch((engine.url ?? "https://api.anthropic.com/v1") + "/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: engine.model, max_tokens: maxTokens, ...(system ? { system } : {}), messages })
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error?.message ?? response.status + " " + response.statusText);
    return { text: (body.content ?? []).filter(part => part.type === "text").map(part => part.text).join(""), input: body.usage?.input_tokens };
  }
  if (engine.kind === "ollama") {
    // L'interface native d'Ollama, pour lui donner sa taille : par l'interface OpenAI, il garde
    // celle du serveur (souvent 4 096) et coupe sans le dire ce qui la dépasse.
    const response = await fetch((engine.url ?? "http://localhost:11434") + "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: engine.model, messages: history, stream: false,
        options: { temperature: 0, num_ctx: engine.contextTokens ?? 8192, num_predict: maxTokens + (engine.think === false ? 0 : 4_000) },
        ...(engine.think !== undefined ? { think: engine.think } : {})
      })
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error ?? response.status + " " + response.statusText);
    const text = (body.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
    return { text, input: body.prompt_eval_count };
  }
  // OpenAI et compatibles : LM Studio, Mistral…
  // Les modèles qui réfléchissent (« reasoning ») refusent max_tokens et la température, et leur
  // réflexion se paie sur les tokens de sortie : la place est agrandie d'autant.
  const reasoning = engine.reasoning ?? /api\.openai\.com/.test(engine.url ?? "");
  const response = await fetch((engine.url ?? "https://api.openai.com/v1") + "/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", ...(key ? { authorization: "Bearer " + key } : {}) },
    body: JSON.stringify({
      model: engine.model, messages: history, stream: false,
      ...(reasoning ? { max_completion_tokens: maxTokens + 8_000 } : { temperature: 0, max_tokens: maxTokens }),
      ...(engine.effort ? { reasoning_effort: engine.effort } : {})
    })
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error?.message ?? response.status + " " + response.statusText);
  // Une réflexion écrite dans la réponse (Qwen3 par certains serveurs) n'en fait pas partie.
  const text = (body.choices?.[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  return { text, input: body.usage?.prompt_tokens };
}

// ——— Mémoire par passes ———

/**
 * La mémoire construite comme dans l'extension : des passes par tranches qui tiennent dans le moteur
 * de la mémoire, chacune rendant des opérations, vérifiées par une seconde demande contre leurs
 * passages ; ce qui tient est appliqué, les doublons sont écartés.
 */
async function buildMemory(m, engine, line, crowded, log) {
  let memory = m.emptyMemory();
  const order = line.map(message => message.id);
  const budget = m.sendBudget(engine.contextTokens ?? 8192);
  const bare = m.tokensOf(m.memoryRequest({ line: [], from: 0, to: 0, crowded }));
  const { itemRoom, room } = m.passRooms(budget, bare);
  const cut = m.tranches(line, room);
  const stats = { engine: engine.name, tranches: cut.length, operations: 0, applied: 0, unfound: 0, refused: 0, duplicates: 0, consolidations: 0, overBudget: 0, sentTokens: 0, failed: 0 };
  const send = async content => {
    const tokens = m.tokensOf(content);
    stats.sentTokens += tokens;
    if (tokens > budget) stats.overBudget++;
    return (await ask(engine, [{ role: "user", content }], 4096)).text;
  };
  for (const [index, tranche] of cut.entries()) {
    const scope = { line, from: tranche.from, to: tranche.to, crowded, memory, itemRoom };
    const request = m.memoryRequest(scope);
    log("    tranche " + (index + 1) + " sur " + cut.length + " (messages " + (tranche.from + 1) + " à " + tranche.to + ", ~" + m.tokensOf(request) + " tokens)");
    let parsed, verdicts = [];
    try {
      parsed = m.parsePass(await send(request), scope, engine.name);
      if (parsed.ops.length) verdicts = m.parseVerdicts(await send(m.verifyRequest(parsed.ops, scope)), parsed.ops.length);
    } catch (error) {
      if (isFatal(error.message)) throw error;
      stats.failed++;
      log("      échec : " + error.message);
      continue;
    }
    const kept = parsed.ops.filter((_, at) => verdicts[at]);
    stats.operations += parsed.ops.length + parsed.unfound;
    memory = m.changedMemory(memory, next => {
      const pass = m.applyPass(next, kept, {
        engine: engine.name, span: [tranche.from + 1, tranche.to], upTo: line[tranche.to - 1].id, order,
        unfound: parsed.unfound, refused: parsed.ops.length - kept.length, ...(parsed.now ? { now: parsed.now } : {})
      });
      stats.applied += pass.changes.length;
      stats.unfound += pass.unfound;
      stats.refused += pass.refused;
      stats.duplicates += pass.duplicates;
    });
  }
  // Too many items: read again alone, as the extension does.
  if (m.needsConsolidation(memory)) {
    const items = m.consolidationItems(memory, Math.min(itemRoom * 2, Math.floor(budget / 2)));
    try {
      const ops = m.parseConsolidation(await send(m.consolidationRequest(items)), items);
      const verdicts = ops.length ? m.parseVerdicts(await send(m.verifyConsolidation(ops, items)), ops.length) : [];
      const kept = ops.filter((_, at) => verdicts[at]);
      memory = m.changedMemory(memory, next => { if (m.applyConsolidation(next, kept, { engine: engine.name, order, refused: ops.length - kept.length })) stats.consolidations++; });
    } catch (error) {
      if (isFatal(error.message)) throw error;
      log("      consolidation échouée : " + error.message);
    }
  }
  return { memory, stats };
}

// ——— Essai de la synthèse ———

/** La place d'une tranche pour une passe de synthèse : ce qui reste après la consigne et la synthèse à sa taille visée. */
function synthesisRooms(m, engine, line) {
  const budget = m.sendBudget(engine.contextTokens ?? 8192);
  const bare = m.tokensOf(s.synthesisRequest(s.emptySynthesis(), line, 0, 0));
  const synthRoom = Math.min(2_200, Math.round(s.targetWords(s.wordsUpTo(line, line.length)) * 2));
  return { budget, room: budget - bare - synthRoom - 300 };
}

/** La synthèse par deltas : par tranche, une passe, sa vérification, puis un resserrage si elle dépasse sa cible. */
async function buildSynthesis(m, engine, line, log) {
  const synth = s.emptySynthesis();
  const { budget, room } = synthesisRooms(m, engine, line);
  const cut = m.tranches(line, room);
  const stats = { engine: engine.name, method: "synthèse", tranches: cut.length, operations: 0, applied: 0, deforme: 0, nonSoutenu: 0, perte: 0, unjudged: 0,
    unsourced: 0, badTarget: 0, lostAnchor: 0, empty: 0, duplicates: 0, requalified: 0, codeRefused: 0,
    marks: 0, designated: 0, loose: 0, dropped: 0, doubtful: 0, computed: 0, unlinked: 0, condensed: 0, overBudget: 0, sentTokens: 0, failed: 0, sizes: [] };
  const send = async content => {
    const tokens = m.tokensOf(content);
    stats.sentTokens += tokens;
    if (tokens > budget) stats.overBudget++;
    return (await ask(engine, [{ role: "user", content }], 4096)).text;
  };
  const judged = (ops, verdicts) => ops.filter((op, at) => {
    const verdict = verdicts[at];
    if (verdict === "DEFORME") stats.deforme++;
    else if (verdict === "NON SOUTENU") stats.nonSoutenu++;
    else if (verdict === "PERTE") stats.perte++;
    else if (!verdict) stats.unjudged++;
    return verdict === "FIDELE";
  });
  for (const [index, tranche] of cut.entries()) {
    const request = s.synthesisRequest(synth, line, tranche.from, tranche.to);
    log("    synthèse, tranche " + (index + 1) + " sur " + cut.length + " (messages " + (tranche.from + 1) + " à " + tranche.to + ", ~" + m.tokensOf(request) + " tokens)");
    const seen = new Set();
    for (let n = Math.max(0, tranche.from - 2) + 1; n <= tranche.to; n++) seen.add(n);
    const scope = { seen, from: tranche.from, to: tranche.to };
    try {
      const parsed = s.parseSynthesis(await send(request), synth, line, scope, stats);
      const verdicts = parsed.ops.length ? s.parseSynthesisVerdicts(await send(s.verifySynthesis(parsed.ops, synth, line)), parsed.ops.length) : [];
      const kept = judged(parsed.ops, verdicts);
      stats.operations += parsed.ops.length;
      const changes = s.applySynthesis(synth, kept, parsed.now, { pass: index + 1, upTo: tranche.to }, stats);
      stats.applied += Object.values(changes).reduce((sum, n) => sum + n, 0);
      const target = s.targetWords(s.wordsUpTo(line, tranche.to));
      const condensing = s.synthesisWords(synth) > target * 1.25 ? s.condenseRequest(synth, target) : "";
      if (condensing) {
        const condense = s.parseSynthesis(await send(condensing), synth, line, { seen: new Set(), from: 0, to: 0 }, stats, true);
        const verdicts = condense.ops.length ? s.parseSynthesisVerdicts(await send(s.verifySynthesis(condense.ops, synth, line)), condense.ops.length) : [];
        const kept = judged(condense.ops, verdicts);
        if (kept.length) { s.applySynthesis(synth, kept, undefined, { pass: index + 1, condense: true }, stats); stats.condensed++; }
      }
      stats.sizes.push(s.synthesisWords(synth) + "/" + target);
    } catch (error) {
      if (isFatal(error.message)) throw error;
      stats.failed++;
      log("      échec : " + error.message);
    }
  }
  return { synth, stats };
}

/** La compaction : à chaque tranche, le résumé réécrit en entier, sans source ni vérification. */
async function buildCompaction(m, engine, line, log) {
  let summary = "", coveredTo = 0;
  const { budget, room } = synthesisRooms(m, engine, line);
  const cut = m.tranches(line, room);
  const stats = { engine: engine.name, method: "compaction", tranches: cut.length, overBudget: 0, sentTokens: 0, failed: 0, sizes: [] };
  for (const [index, tranche] of cut.entries()) {
    const request = s.compactionRequest(summary, line, tranche.from, tranche.to);
    log("    compaction, tranche " + (index + 1) + " sur " + cut.length + " (~" + m.tokensOf(request) + " tokens)");
    stats.sentTokens += m.tokensOf(request);
    if (m.tokensOf(request) > budget) stats.overBudget++;
    try {
      const text = (await ask(engine, [{ role: "user", content: request }], 4096)).text.trim();
      if (text) { summary = text; coveredTo = tranche.to; }
      stats.sizes.push(s.wordCount(summary) + "/" + s.targetWords(s.wordsUpTo(line, tranche.to)));
    } catch (error) {
      if (isFatal(error.message)) throw error;
      stats.failed++;
      log("      échec : " + error.message);
    }
  }
  return { summary, coveredTo, stats };
}

/** Les éléments d'une mémoire, lisibles, pour relever à la main ceux qui sont faux. */
function memoryReport(m, title, engine, memory, line) {
  const number = new Map(line.map((message, index) => [message.id, index + 1]));
  const items = m.liveItems(memory);
  return [
    "# Mémoire de « " + title + " » par « " + engine + " »", "",
    "Cocher les éléments faux : ils comptent dans « éléments faux » du rapport, à reporter à la main.", "",
    "## Où on en est", "",
    ...(memory.now?.lines ?? []).map(line => "- [ ] " + line.text + " — messages " + line.sources.map(id => number.get(id) ?? "?").join(", ")),
    memory.now?.lines.length ? "" : "(rien)", "",
    "## Éléments", "",
    ...items.map(item => "- [ ] **" + m.kindLabel(item.kind) + "**" + (item.holder ? " _" + m.holderLabel(item.holder) + "_" : "") + " (" + item.state + ") : " + item.text.replace(/\n/g, " ") +
      (item.sources.length ? " — messages " + item.sources.map(id => number.get(id) ?? "?").join(", ") : "")),
    items.length ? "" : "(vide)",
    "Couvre jusqu'au message " + (memory.distilledUpTo ? number.get(memory.distilledUpTo) : "— (aucun)") + " sur " + line.length + ".", ""
  ].join("\n");
}

// ——— Le banc ———

async function main() {
  const configPath = resolve(option("--config") ?? join(here, "config.json"));
  if (!existsSync(configPath)) throw new Error("Pas de configuration : copiez bench/memoire/config.example.json en config.json (voir README).");
  const config = JSON.parse(await readFile(configPath, "utf8"));
  const corpus = resolve(dirname(configPath), config.corpus ?? "corpus");
  const dry = flag("--essai");
  const m = await memoryModule();
  const answerEngine = config.answer;
  const judge = config.judge ?? config.answer;
  const only = option("--moteurs")?.toLowerCase().split(",").filter(Boolean);
  const memoryEngines = (config.memory ?? []).filter(engine => !only || only.some(word => engine.name.toLowerCase().includes(word)));
  const trial = flag("--synthese");
  const budget = m.sendBudget(config.smallContext ?? 8192);
  const log = text => console.log(text);

  const away = [answerEngine, judge, ...memoryEngines].filter(engine => engine && !isLocal(engine));
  if (away.length && !dry) log("Hors de cette machine : " + [...new Set(away.map(engine => engine.name))].join(", ") + ". Les conversations du corpus leur seront envoyées.\n");

  const files = (await readdir(corpus)).filter(name => name.endsWith(".md") || (name.endsWith(".json") && !name.endsWith(".questions.json")))
    .filter(name => !option("--seulement") || name.includes(option("--seulement"))).sort();
  if (!files.length) throw new Error("Aucune conversation dans " + corpus + " : un .md « Format IA » ou le conversation.json d'un export.");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const out = join(here, "resultats", stamp);
  const cache = join(here, "resultats", "memoires");
  if (!dry) await mkdir(join(out, "memoires"), { recursive: true });
  await mkdir(cache, { recursive: true });

  const answers = [];
  const memoryStats = [];
  const trialStats = [];
  let stopped;
  try {
  for (const file of files) {
    const text = await readFile(join(corpus, file), "utf8");
    const { title, line } = file.endsWith(".json") ? parseArchive(text) : parseConversation(text);
    const questionsFile = join(corpus, file.replace(/\.(md|json)$/, ".questions.json"));
    const questions = existsSync(questionsFile) ? parseQuestions(await readFile(questionsFile, "utf8")) : [];
    const whole = line.reduce((sum, message) => sum + m.tokensOf(message.content) + 4, 0);
    const crowded = whole > budget;
    log("« " + (title || file) + " » : " + line.length + " messages, ~" + whole + " tokens, " + questions.length + " questions" +
      (crowded ? "" : " — tient entière dans " + budget + " tokens : la mémoire n'y sert pas"));
    if (!questions.length) log("  Pas de questions : " + questionsFile + " manque ou est vide.");

    const memories = [];
    for (const engine of memoryEngines) {
      const cached = join(cache, slug(file) + "." + slug(engine.name) + ".passes.json");
      if (dry) {
        const bare = m.tokensOf(m.memoryRequest({ line: [], from: 0, to: 0, crowded }));
        const cut = m.tranches(line, m.passRooms(m.sendBudget(engine.contextTokens ?? 8192), bare).room);
        log("  Mémoire par « " + engine.name + " » : " + cut.length + " tranches, ~" + cut.reduce((sum, t) => sum + t.tokens + bare + Math.round(t.tokens / 5) + 200, 0) + " tokens à envoyer, vérification comprise.");
        continue;
      }
      let built;
      const reusable = existsSync(cached) && !flag("--refaire") ? JSON.parse(await readFile(cached, "utf8")) : undefined;
      if (reusable && !reusable.stats.failed) {
        built = reusable;
        log("  Mémoire par « " + engine.name + " » : reprise de " + cached);
      } else {
        log("  Mémoire par « " + engine.name + " »…" + (reusable ? " (celle enregistrée a des tranches échouées : refaite)" : ""));
        built = await buildMemory(m, engine, line, crowded, log);
        // Une mémoire incomplète n'est pas reprise au relevé suivant.
        if (!built.stats.failed) await writeFile(cached, JSON.stringify(built, null, 2));
      }
      memoryStats.push({ conversation: title || file, ...built.stats, items: m.liveItems(built.memory).filter(item => item.state === "active").length });
      await writeFile(join(out, "memoires", slug(file) + "." + slug(engine.name) + ".md"), memoryReport(m, title || file, engine.name, built.memory, line));
      memories.push({ engine, memory: built.memory });
    }
    const syntheses = [];
    if (trial) for (const engine of memoryEngines) {
      if (dry) {
        const { room } = synthesisRooms(m, engine, line);
        const cut = m.tranches(line, room);
        log("  Synthèse et compaction par « " + engine.name + " » : " + cut.length + " tranches chacune, place d'une tranche ~" + room + " tokens.");
        continue;
      }
      for (const method of ["synthese", "compaction"]) {
        const cached = join(cache, slug(file) + "." + slug(engine.name) + "." + method + ".json");
        const reusable = existsSync(cached) && !flag("--refaire") ? JSON.parse(await readFile(cached, "utf8")) : undefined;
        const name = method === "synthese" ? "Synthèse" : "Compaction";
        let built;
        if (reusable && !reusable.stats.failed) { built = reusable; log("  " + name + " par « " + engine.name + " » : reprise de " + cached); }
        else {
          log("  " + name + " par « " + engine.name + " »…");
          built = method === "synthese" ? await buildSynthesis(m, engine, line, log) : await buildCompaction(m, engine, line, log);
          if (!built.stats.failed) await writeFile(cached, JSON.stringify(built, null, 2));
        }
        const measures = method === "synthese" ? s.synthesisMeasures(built.synth, line) : { words: s.wordCount(built.summary), target: s.targetWords(s.wordsUpTo(line, line.length)) };
        trialStats.push({ conversation: title || file, ...built.stats, ...measures });
        if (method === "synthese") await writeFile(join(out, "memoires", slug(file) + "." + slug(engine.name) + ".synthese.md"), s.synthesisReport(title || file, engine.name, built.synth, line));
        else await writeFile(join(out, "memoires", slug(file) + "." + slug(engine.name) + ".compaction.md"), "# Compaction de « " + (title || file) + " » par « " + engine.name + " »\n\n" + built.summary + "\n");
        syntheses.push({ engine, method, text: method === "synthese" ? s.synthesisText(built.synth, line) : s.compactionText(built.summary, built.coveredTo, line) });
      }
    }
    // Build only: the memories, without asking anything of the moteur that answers.
    if (dry || flag("--construire")) continue;

    for (const [index, { question, attendu }] of questions.entries()) {
      const conditions = [
        { condition: "entière", history: line.map(({ role, content }) => ({ role, content })), tokens: whole + m.tokensOf(question) + 4 },
        { condition: "sans mémoire", plan: m.planSend({ line, question, budget }) },
        ...memories.map(({ engine, memory }) => ({ condition: "mémoire · " + engine.name, plan: m.planSend({ line, question, memory, budget }) })),
        ...syntheses.map(({ engine, method, text }) => ({ condition: (method === "synthese" ? "synthèse · " : "compaction · ") + engine.name, plan: s.planWith(m, { line, question, budget, memoryText: text }) }))
      ];
      for (const each of conditions) {
        const record = { conversation: title || file, question: index + 1, condition: each.condition };
        if (each.plan && !each.plan.fits) {
          answers.push({ ...record, unfit: true });
          continue;
        }
        const history = each.history ?? each.plan.history;
        record.tokens = each.tokens ?? each.plan.tokens;
        try {
          const given = await ask(answerEngine, [...history, { role: "user", content: answerPrompt(question) }]);
          record.answer = given.text;
          if (given.input) record.counted = given.input;
          const verdict = await ask(judge, [{ role: "user", content: judgeRequest(question, attendu, given.text) }], 300);
          record.verdict = verdict.text.trim();
          record.score = parseVerdict(verdict.text);
        } catch (error) {
          if (isFatal(error.message)) throw error;
          record.error = error.message;
        }
        log("  Q" + (index + 1) + " · " + each.condition + " : " + (record.error ? "échec (" + record.error + ")" : record.score === undefined ? "verdict illisible" : record.score));
        answers.push(record);
      }
    }
  }
  } catch (error) {
    if (!isFatal(error.message)) throw error;
    stopped = error.message;
    log("\nArrêt : " + stopped);
  }
  if (dry) return log("\nEssai : rien n'a été envoyé.");

  const rows = summarize(answers);
  const report = [
    "# Banc d'essai de la mémoire — " + stamp, "",
    ...(stopped ? ["**Relevé incomplet** : arrêté sur « " + stopped + " ». Seules les questions posées avant l'arrêt comptent.", ""] : []),
    "Moteur de réponse : " + answerEngine.name + " · juge : " + judge.name + " · petit moteur simulé : " + (config.smallContext ?? 8192) + " tokens (" + budget + " pour l'envoi).", "",
    "| Condition | Questions | Score | Taux | Tokens moyens | Score par millier de tokens | Ne tient pas | Échecs |",
    "|---|---|---|---|---|---|---|---|",
    ...rows.map(row => `| ${row.condition} | ${row.questions} | ${row.score} | ${Math.round(row.rate * 100)} % | ${row.meanTokens} | ${row.perThousand.toFixed(3)} | ${row.unfit} | ${row.failed} |`), "",
    "Taux : le score sur les questions jugées et celles qui ne tiennent pas (comptées fausses) ; les échecs de demande n'y entrent pas.", "",
    "« Sans mémoire » : les derniers échanges qui tiennent, et les passages rappelés pour la question (`planSend` sans mémoire).", "",
    "## Construction des mémoires", "",
    "| Conversation | Moteur | Tranches | Opérations | Changements appliqués | Citation introuvable | Jugées infidèles | Doublons | Demandes trop longues | Échecs | Tokens envoyés | Éléments actifs |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...memoryStats.map(s => `| ${s.conversation} | ${s.engine} | ${s.tranches} | ${s.operations} | ${s.applied} | ${s.unfound} | ${s.refused} | ${s.duplicates} | ${s.overBudget} | ${s.failed} | ${s.sentTokens} | ${s.items} |`), "",
    "Éléments faux : à relever à la main dans `memoires/`.", "",
    ...(trialStats.length ? [
      "## Essai de la synthèse", "",
      "| Conversation | Moteur | Méthode | Tranches | Opérations | Appliquées | Déformées / non soutenues / pertes / non jugées | Refusées par le code (sans source, partie absente, perte au resserrage, doublon) | Requalifiées en révision | Repères désignés / message seul / écartés / douteux | Liens calculés / phrases sans lien | Phrases sourcées | Mots / cible | Parties + détails | Sources par quart | Resserrages | Tailles par passe | Trop longues | Échecs | Tokens envoyés |",
      "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
      ...trialStats.map(t => t.method === "synthèse"
        ? `| ${t.conversation} | ${t.engine} | synthèse | ${t.tranches} | ${t.operations} | ${t.applied} | ${t.deforme} / ${t.nonSoutenu} / ${t.perte} / ${t.unjudged} | ${t.unsourced} / ${t.badTarget} / ${t.codeRefused} / ${t.duplicates} | ${t.requalified} | ${t.designated} / ${t.loose} / ${t.dropped} / ${t.doubtful} | ${t.computed} / ${t.unlinked} | ${t.sourced} sur ${t.sentences} | ${t.words} / ${t.target} | ${t.parts} + ${t.details} | ${t.quarters.join(" · ")} % | ${t.condensed} | ${t.sizes.join(", ")} | ${t.overBudget} | ${t.failed} | ${t.sentTokens} |`
        : `| ${t.conversation} | ${t.engine} | compaction | ${t.tranches} | | | | | | | | | ${t.words} / ${t.target} | | | | ${t.sizes.join(", ")} | ${t.overBudget} | ${t.failed} | ${t.sentTokens} |`), ""] : [])
  ].join("\n");
  await writeFile(join(out, "rapport.md"), report);
  await writeFile(join(out, "details.json"), JSON.stringify({ config: { ...config, answer: answerEngine.name, judge: judge.name, memory: memoryEngines.map(e => e.name) }, answers, memoryStats, trialStats }, null, 2));
  log("\n" + report + "\nRésultats : " + out);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
