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
 * mémoire dont le nom contient l'un de ces mots ; « =nom » : ce nom exactement.
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import * as s from "./synthese.mjs";
import { answerPrompt, isFatal, isLocal, judgeGridRequest, judgeRequest, parseArchive, parseGrid, parseConversation, parseQuestions, parseVerdict, slug, summarize } from "./lib.mjs";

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
async function ask(engine, history, maxTokens = 2048, think = engine.think) {
  // A request cut by the network (« fetch failed ») is tried once more; the other errors are not.
  try {
    return await askOnce(engine, history, maxTokens, think);
  } catch (error) {
    if (!/fetch failed|ECONNRESET|socket|terminated|other side closed/i.test(String(error.message))) throw error;
    return askOnce(engine, history, maxTokens, think);
  }
}

async function askOnce(engine, history, maxTokens, think) {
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
    // Streamed: the answer comes as it is written, so a long one is never cut by Node, which drops
    // a request that sends nothing for 5 minutes.
    const response = await fetch((engine.url ?? "http://localhost:11434") + "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: engine.model, messages: history, stream: true,
        options: { temperature: 0, num_ctx: engine.contextTokens ?? 8192, num_predict: maxTokens + (think === false ? 0 : 4_000) },
        ...(think !== undefined ? { think } : {})
      })
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body?.error ?? response.status + " " + response.statusText);
    }
    let content = "", input, rest = "";
    const decoder = new TextDecoder();
    const read = row => {
      if (!row.trim()) return;
      const chunk = JSON.parse(row);
      if (chunk.error) throw new Error(chunk.error);
      content += chunk.message?.content ?? "";
      if (chunk.done) input = chunk.prompt_eval_count;
    };
    for await (const bytes of response.body) {
      rest += decoder.decode(bytes, { stream: true });
      const rows = rest.split("\n");
      rest = rows.pop();
      rows.forEach(read);
    }
    read(rest);
    const text = content.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
    return { text, input };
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

/** Run `work` on each item, `limit` at a time; the first fatal error stops the rest. */
async function pool(items, limit, work) {
  let next = 0, failed;
  const lane = async () => {
    while (!failed && next < items.length) {
      const item = items[next++];
      try { await work(item); } catch (error) { failed ??= error; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  if (failed) throw failed;
}

const CONCURRENCY = 6;
/** The conditions whose answers are taken again from one trial to the next. */
const REUSED = new Set(["entière", "sans mémoire"]);
const engineKey = engine => [engine.kind, engine.url, engine.model, engine.effort ?? ""].join("|");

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
  // The reading room does not follow the size cap: a small model writes about as many operations per pass whatever it reads,
  // so a larger tranche is a poorer one (docs/memoire.md, « Diagnostic de la synthèse à 550 mots »). Kept at a 1 000-word synthesis's room.
  const synthRoom = 2_000;
  return { budget, room: budget - bare - synthRoom - 300 };
}

/**
 * Le resserrage : « chapeau » (une phrase neuve au-dessus des plus anciens paragraphes, rangés dessous)
 * ou « plan » (les réunir et les raccourcir). Par moteur (`resserrage` dans sa fiche) ou pour tous (--resserrage).
 */
const resserrageOf = engine => option("--resserrage") ?? engine.resserrage ?? "chapeau";

/** La synthèse par deltas : par tranche, une passe, sa vérification, puis un resserrage si elle dépasse sa cible. */
async function buildSynthesis(m, engine, line, log) {
  const synth = s.emptySynthesis();
  const { budget, room } = synthesisRooms(m, engine, line);
  const cut = s.synthesisTranches(m, line, room);
  const stats = { engine: engine.name + (resserrageOf(engine) !== "chapeau" ? " · resserrage " + resserrageOf(engine) : ""), method: "synthèse", tranches: cut.length, operations: 0, applied: 0, deforme: 0, nonSoutenu: 0, perte: 0, unjudged: 0,
    unsourced: 0, badTarget: 0, lostAnchor: 0, empty: 0, echo: 0, copied: 0, ranges: 0, fromRange: 0, sectionTarget: 0, duplicates: 0, requalified: 0, codeRefused: 0,
    marks: 0, designated: 0, loose: 0, dropped: 0, doubtful: 0, computed: 0, unlinked: 0, condensed: 0, overBudget: 0, sentTokens: 0, failed: 0, sizes: [],
    thinkVerify: !!engine.thinkVerify, judgeFallback: 0, judgeMs: 0 };
  const pairs = [];
  // --trace keeps every exchange with the model, to read what it was asked and what it gave back.
  const trace = flag("--trace") ? [] : undefined;
  let at = 0;
  const send = async (content, think, kind = "jugement") => {
    const tokens = m.tokensOf(content);
    stats.sentTokens += tokens;
    if (tokens > budget) stats.overBudget++;
    const text = (await ask(engine, [{ role: "user", content }], 4096, think)).text;
    trace?.push({ tranche: at + 1, kind, request: content, reply: text });
    return text;
  };
  /**
   * The judgment: with thinking when the engine says so (`thinkVerify`), bounded; a judgment that
   * gives no verdict is asked again without thinking, so the worst case is slower, never stuck.
   * With --double-jugement, both are asked and kept side by side; the engine's choice decides.
   */
  const verdictsOf = async (ops, request) => {
    const once = async (thinking, plainThink = engine.think) => {
      const started = Date.now();
      let verdicts = s.parseSynthesisVerdicts(thinking ? (await ask(engine, [{ role: "user", content: request }], 1024, true)).text : await send(request, plainThink), ops.length);
      if (thinking && verdicts.every(verdict => !verdict)) {
        stats.judgeFallback++;
        verdicts = s.parseSynthesisVerdicts(await send(request, false), ops.length);
      }
      return { verdicts, ms: Date.now() - started };
    };
    if (!flag("--double-jugement")) {
      const { verdicts, ms } = await once(!!engine.thinkVerify);
      stats.judgeMs += ms;
      return verdicts;
    }
    const plain = await once(false, false), thought = await once(true);
    pairs.push(...ops.map((op, at) => ({ verb: op.verb, text: s.shown(op).slice(0, 300), plain: plain.verdicts[at] ?? null, thinking: thought.verdicts[at] ?? null })));
    stats.plainMs = (stats.plainMs ?? 0) + plain.ms;
    stats.thinkingMs = (stats.thinkingMs ?? 0) + thought.ms;
    const chosen = engine.thinkVerify ? thought : plain;
    stats.judgeMs += chosen.ms;
    return chosen.verdicts;
  };
  const judged = (ops, verdicts) => ops.filter((op, at) => {
    const verdict = verdicts[at];
    if (verdict === "DEFORME") stats.deforme++;
    else if (verdict === "NON SOUTENU") stats.nonSoutenu++;
    else if (verdict === "PERTE") stats.perte++;
    else if (!verdict) stats.unjudged++;
    return verdict === "FIDELE";
  });
  const limit = Number(option("--tranches") ?? cut.length);
  for (const [index, tranche] of cut.slice(0, limit).entries()) {
    at = index;
    // Never more than the model reads: the synthesis shown shrinks until the request fits.
    let request, shownRoom = 700, glimpse = 10;
    for (;;) {
      request = s.synthesisRequest(synth, line, tranche.from, tranche.to, tranche.piece, shownRoom, glimpse);
      if (m.tokensOf(request) <= budget || (shownRoom <= 100 && glimpse <= 3)) break;
      if (shownRoom > 100) shownRoom -= 100; else glimpse = 3;
    }
    log("    synthèse, tranche " + (index + 1) + " sur " + cut.length + " (messages " + (tranche.from + 1) + " à " + tranche.to + (tranche.piece ? ", passages " + tranche.piece.join(" à ") : "") + ", ~" + m.tokensOf(request) + " tokens)");
    const seen = new Set();
    for (let n = Math.max(0, tranche.from - 2) + 1; n <= tranche.to; n++) seen.add(n);
    const scope = { seen, from: tranche.from, to: tranche.to };
    try {
      const parsed = s.parseSynthesis(await send(request, engine.think, "passe"), synth, line, scope, stats);
      const verdicts = parsed.ops.length ? await verdictsOf(parsed.ops, s.verifySynthesis(parsed.ops, synth, line)) : [];
      const kept = judged(parsed.ops, verdicts);
      stats.operations += parsed.ops.length;
      const changes = s.applySynthesis(synth, kept, parsed.now, { pass: index + 1, ...(tranche.piece && !tranche.last ? {} : { upTo: tranche.to }) }, stats);
      stats.applied += Object.values(changes).reduce((sum, n) => sum + n, 0);
      const target = s.targetWords(s.wordsUpTo(line, tranche.to));
      const condensingAll = s.needsCondensing(synth, target) ? s.condenseRequest(synth, target, resserrageOf(engine)) : undefined;
      // One request, or one per kind of group (the chapeaux): each read, judged and applied in turn.
      for (const condensing of [].concat(condensingAll ?? [])) {
        const droppedBefore = stats.dropped;
        const condense = s.parseSynthesis(await send(condensing.request, engine.think, "resserrage"), synth, line, { seen: new Set(), from: 0, to: 0, allowed: condensing.ids, groups: condensing.groups }, stats, true);
        stats.droppedCondense = (stats.droppedCondense ?? 0) + stats.dropped - droppedBefore;
        stats.condenseOps = (stats.condenseOps ?? 0) + condense.ops.length;
        const verdicts = condense.ops.length ? await verdictsOf(condense.ops, s.verifySynthesis(condense.ops, synth, line)) : [];
        const kept = judged(condense.ops, verdicts);
        stats.condenseKept = (stats.condenseKept ?? 0) + kept.length;
        const before = s.synthesisWords(synth);
        if (kept.length) { s.applySynthesis(synth, kept, undefined, { pass: index + 1, condense: true }, stats); stats.condensed++; }
        stats.condenseSaved = (stats.condenseSaved ?? 0) + before - s.synthesisWords(synth);
      }
      stats.sizes.push(s.synthesisWords(synth) + "/" + target + (s.detailWords(synth) ? "+" + s.detailWords(synth) : ""));
    } catch (error) {
      if (isFatal(error.message)) throw error;
      stats.failed++;
      log("      échec : " + error.message);
    }
  }
  return { synth, stats, ...(pairs.length ? { pairs } : {}), ...(trace ? { trace } : {}), ...(limit < cut.length ? { limited: limit } : {}) };
}

/** La compaction : à chaque tranche, le résumé réécrit en entier, sans source ni vérification. */
async function buildCompaction(m, engine, line, log) {
  let summary = "", coveredTo = 0;
  const { budget, room } = synthesisRooms(m, engine, line);
  const cut = s.synthesisTranches(m, line, room);
  const stats = { engine: engine.name, method: "compaction", tranches: cut.length, overBudget: 0, sentTokens: 0, failed: 0, sizes: [] };
  for (const [index, tranche] of cut.entries()) {
    const request = s.compactionRequest(summary, line, tranche.from, tranche.to, tranche.piece);
    log("    compaction, tranche " + (index + 1) + " sur " + cut.length + " (~" + m.tokensOf(request) + " tokens)");
    stats.sentTokens += m.tokensOf(request);
    if (m.tokensOf(request) > budget) stats.overBudget++;
    try {
      const text = (await ask(engine, [{ role: "user", content: request }], 4096)).text.trim();
      if (text) { summary = text; if (!tranche.piece || tranche.last) coveredTo = tranche.to; }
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
  const memoryEngines = (config.memory ?? []).filter(engine => !only || only.some(word => word.startsWith("=") ? engine.name.toLowerCase() === word.slice(1).trim() : engine.name.toLowerCase().includes(word)));
  const trial = flag("--synthese");
  const budget = m.sendBudget(config.smallContext ?? 8192);
  const log = text => console.log(text);

  const away = [answerEngine, judge, ...memoryEngines].filter(engine => engine && !isLocal(engine));
  if (away.length && !dry) log("Hors de cette machine : " + [...new Set(away.map(engine => engine.name))].join(", ") + ". Les conversations du corpus leur seront envoyées.\n");

  const files = (await readdir(corpus)).filter(name => name.endsWith(".md") || (name.endsWith(".json") && !name.endsWith(".questions.json") && !name.endsWith(".grille.json")))
    .filter(name => !option("--seulement") || name.includes(option("--seulement"))).sort();
  if (!files.length) throw new Error("Aucune conversation dans " + corpus + " : un .md « Format IA » ou le conversation.json d'un export.");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const out = join(here, "resultats", stamp);
  const cache = join(here, "resultats", "memoires");
  if (!dry) await mkdir(join(out, "memoires"), { recursive: true });
  await mkdir(cache, { recursive: true });

  const answers = [];
  const tasks = [];
  const reusedFile = join(here, "resultats", "reponses.json");
  const reused = existsSync(reusedFile) ? JSON.parse(await readFile(reusedFile, "utf8")) : {};
  const memoryStats = [];
  const trialStats = [];
  let stopped;
  try {
  for (const file of files) {
    const text = await readFile(join(corpus, file), "utf8");
    const { title, line } = file.endsWith(".json") ? parseArchive(text) : parseConversation(text);
    const questionsFile = join(corpus, file.replace(/\.(md|json)$/, ".questions.json"));
    const questions = existsSync(questionsFile) ? parseQuestions(await readFile(questionsFile, "utf8")) : [];
    // A judge set with "grille" looks for the expected elements written once in <conv>.grille.json, instead of reading the expected answer whole.
    const gridFile = join(corpus, file.replace(/\.(md|json)$/, ".grille.json"));
    const grid = judge.grille && existsSync(gridFile) ? JSON.parse(await readFile(gridFile, "utf8")) : undefined;
    if (judge.grille && !grid) log("  Pas de grille : " + gridFile + " manque, le juge lit l'attendu d'un bloc.");
    const whole = line.reduce((sum, message) => sum + m.tokensOf(message.content) + 4, 0);
    const crowded = whole > budget;
    log("« " + (title || file) + " » : " + line.length + " messages, ~" + whole + " tokens, " + questions.length + " questions" +
      (crowded ? "" : " — tient entière dans " + budget + " tokens : la mémoire n'y sert pas"));
    if (!questions.length) log("  Pas de questions : " + questionsFile + " manque ou est vide.");

    const memories = [];
    for (const engine of flag("--sans-elements") ? [] : memoryEngines) {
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
        const cut = s.synthesisTranches(m, line, room);
        log("  Synthèse et compaction par « " + engine.name + " » : " + cut.length + " tranches chacune, place d'une tranche ~" + room + " tokens.");
        continue;
      }
      for (const method of (option("--methodes") ?? "synthese,compaction").split(",")) {
        const cached = join(cache, slug(file) + "." + slug(engine.name) + "." + method + (method === "synthese" && flag("--double-jugement") ? "-double" : "") + (method === "synthese" && resserrageOf(engine) !== "chapeau" ? "-" + resserrageOf(engine) : "") + ".json");
        // A build with a failed tranche is kept aside, not reused unless asked (--reprendre-incomplet):
        // an hour of building is not lost, and a plain rerun still tries again.
        const incomplete = cached.replace(/\.json$/, ".incomplet.json");
        const source = flag("--refaire") || option("--tranches") ? undefined
          : existsSync(cached) ? cached : flag("--reprendre-incomplet") && existsSync(incomplete) ? incomplete : undefined;
        const reusable = source ? JSON.parse(await readFile(source, "utf8")) : undefined;
        const name = method === "synthese" ? "Synthèse" : "Compaction";
        let built;
        if (reusable && (!reusable.stats.failed || source === incomplete)) { built = reusable; log("  " + name + " par « " + engine.name + " » : reprise de " + source + (reusable.stats.failed ? " (incomplète : " + reusable.stats.failed + " tranche(s) en échec)" : "")); }
        else {
          log("  " + name + " par « " + engine.name + " »…");
          built = method === "synthese" ? await buildSynthesis(m, engine, line, log) : await buildCompaction(m, engine, line, log);
          const { trace, ...kept } = built;
          if (trace) await writeFile(join(out, "memoires", slug(file) + "." + slug(engine.name) + "." + method + ".trace.json"), JSON.stringify(trace, null, 1));
          if (!built.limited) await writeFile(built.stats.failed ? incomplete : cached, JSON.stringify(kept, null, 2));
        }
        const measures = method === "synthese" ? s.synthesisMeasures(built.synth, line) : { words: s.wordCount(built.summary), target: s.targetWords(s.wordsUpTo(line, line.length)) };
        trialStats.push({ conversation: title || file, ...built.stats, ...measures, ...(built.pairs ? { pairs: built.pairs } : {}) });
        if (method === "synthese") await writeFile(join(out, "memoires", slug(file) + "." + slug(engine.name) + ".synthese.md"), s.synthesisReport(title || file, engine.name, built.synth, line));
        else await writeFile(join(out, "memoires", slug(file) + "." + slug(engine.name) + ".compaction.md"), "# Compaction de « " + (title || file) + " » par « " + engine.name + " »\n\n" + built.summary + "\n");
        syntheses.push({ engine, method, synth: built.synth, text: method === "synthese" ? s.synthesisText(built.synth, line) : s.compactionText(built.summary, built.coveredTo, line) });
      }
      // --variantes a,b: syntheses kept aside (…synthese.a.json) asked too, as conditions of their own.
      for (const variant of (option("--variantes") ?? "").split(",").filter(Boolean)) {
        const kept = join(cache, slug(file) + "." + slug(engine.name) + ".synthese." + variant + ".json");
        if (!existsSync(kept)) { log("  Variante absente : " + kept); continue; }
        const { synth } = JSON.parse(await readFile(kept, "utf8"));
        syntheses.push({ engine: { ...engine, name: engine.name + " · " + variant }, method: "synthese", synth, text: s.synthesisText(synth, line) });
        log("  Variante « " + variant + " » : " + s.synthesisWords(synth) + " mots");
      }
    }
    // Build only: the memories, without asking anything of the moteur that answers.
    if (dry || flag("--construire")) continue;

    for (const [index, { question, attendu }] of questions.entries()) {
      const conditions = [
        // --sans-entiere: a small local engine reads the whole conversation in more than Node's 5 minutes.
        ...(flag("--sans-entiere") ? [] : [{ condition: "entière", history: line.map(({ role, content }) => ({ role, content })), tokens: whole + m.tokensOf(question) + 4 }]),
        { condition: "sans mémoire", plan: m.planSend({ line, question, budget }) },
        ...memories.map(({ engine, memory }) => ({ condition: "mémoire · " + engine.name, plan: m.planSend({ line, question, memory, budget }) })),
        // The synthesis leaves as the plan says: its first layer, then the details closest to the question, in the memory's share.
        ...syntheses.map(({ engine, method, text, synth }) => ({ condition: (method === "synthese" ? "synthèse · " : "compaction · ") + engine.name,
          plan: s.planWith(m, { line, question, budget, memoryText: method === "synthese" ? s.synthesisTextFor(m, synth, line, question, Math.floor(budget * 0.35)) : text }) }))
      ];
      for (const each of conditions) {
        const record = { conversation: title || file, question: index + 1, condition: each.condition };
        answers.push(record);
        if (each.plan && !each.plan.fits) { record.unfit = true; continue; }
        tasks.push({ record, each, question, attendu, index, elements: grid?.[index] });
      }
    }
    // Asked several at a time: the same requests, in parallel.
    // A local server answers one request at a time: queued requests would wait past Node's 5 minutes.
    await pool(tasks, isLocal(answerEngine) && isLocal(judge) ? 1 : CONCURRENCY, async ({ record, each, question, attendu, index, elements }) => {
      const history = [...(each.history ?? each.plan.history), { role: "user", content: answerPrompt(question) }];
      record.tokens = each.tokens ?? each.plan.tokens;
      // The conditions that do not change from one trial to the next are taken again while their request and moteurs are the same.
      const key = REUSED.has(each.condition) ? createHash("sha256").update(JSON.stringify([engineKey(answerEngine), engineKey(judge), history, attendu, elements ?? null])).digest("hex") : undefined;
      const kept = key && reused[key];
      try {
        if (kept) Object.assign(record, kept, { reused: true });
        else {
          const given = await ask(answerEngine, history);
          record.answer = given.text;
          if (given.input) record.counted = given.input;
          const verdict = await ask(judge, [{ role: "user", content: elements ? judgeGridRequest(question, elements, given.text) : judgeRequest(question, attendu, given.text) }], 300);
          record.verdict = verdict.text.trim();
          record.score = elements ? parseGrid(verdict.text, elements.length) : parseVerdict(verdict.text);
          if (elements) record.grille = true;
          if (key && record.score !== undefined) reused[key] = { answer: record.answer, verdict: record.verdict, score: record.score, ...(record.counted ? { counted: record.counted } : {}) };
        }
      } catch (error) {
        if (isFatal(error.message)) throw error;
        record.error = error.message;
      }
      log("  Q" + (index + 1) + " · " + each.condition + " : " + (record.error ? "échec (" + record.error + ")" : record.score === undefined ? "verdict illisible" : record.score + (kept ? " (repris)" : "")));
    });
    tasks.length = 0;
  }
  } catch (error) {
    if (!isFatal(error.message)) throw error;
    stopped = error.message;
    log("\nArrêt : " + stopped);
  }
  if (dry) return log("\nEssai : rien n'a été envoyé.");
  await writeFile(reusedFile, JSON.stringify(reused, null, 1));

  const rows = summarize(answers);
  const report = [
    "# Banc d'essai de la mémoire — " + stamp, "",
    ...(stopped ? ["**Relevé incomplet** : arrêté sur « " + stopped + " ». Seules les questions posées avant l'arrêt comptent.", ""] : []),
    "Moteur de réponse : " + answerEngine.name + " · juge : " + judge.name + (judge.grille ? " (sur grille)" : "") + " · petit moteur simulé : " + (config.smallContext ?? 8192) + " tokens (" + budget + " pour l'envoi).", "",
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
      "| Conversation | Moteur | Méthode | Tranches | Opérations | Appliquées | Déformées / non soutenues / pertes / non jugées | Refusées par le code (sans source, partie absente, copie de la consigne, perte au resserrage, doublon, répétition) | Requalifiées en révision | Recopies de messages | Sections visées au lieu d'une partie | Repères désignés / message seul / écartés / douteux / plages | Liens pris dans une plage / calculés / phrases sans lien | Phrases sourcées | Mots / cible | Parties + détails | Sources par quart | Resserrages | Tailles par passe | Trop longues | Échecs | Tokens envoyés |",
      "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
      ...trialStats.map(t => t.method === "synthèse"
        ? `| ${t.conversation} | ${t.engine} | synthèse | ${t.tranches} | ${t.operations} | ${t.applied} | ${t.deforme} / ${t.nonSoutenu} / ${t.perte} / ${t.unjudged} | ${t.unsourced} / ${t.badTarget} / ${t.echo} / ${t.codeRefused} / ${t.duplicates} / ${t.repeated ?? 0} | ${t.requalified} | ${t.copied} | ${t.sectionTarget} | ${t.designated} / ${t.loose} / ${t.dropped} / ${t.doubtful} / ${t.ranges} | ${t.fromRange} / ${t.computed} / ${t.unlinked} | ${t.sourced} sur ${t.sentences} | ${t.words} / ${t.target} | ${t.parts} + ${t.details} | ${t.quarters.join(" · ")} % | ${t.condensed} (−${t.condenseSaved ?? 0} mots, ${t.offTarget ?? 0} hors cible, ${t.notShorter ?? 0} sans raccourcir, ${t.epochs ?? 0} époques) | ${t.sizes.join(", ")} | ${t.overBudget} | ${t.failed} | ${t.sentTokens} |`
        : `| ${t.conversation} | ${t.engine} | compaction | ${t.tranches} | | | | | | | | | | | ${t.words} / ${t.target} | | | | ${t.sizes.join(", ")} | ${t.overBudget} | ${t.failed} | ${t.sentTokens} |`), ""] : [])
  ].join("\n");
  const doubles = trialStats.filter(each => each.pairs?.length);
  const judgeReport = doubles.length ? ["", "## Jugement avec et sans réflexion", "",
    "Les mêmes opérations jugées deux fois ; la colonne « décide » dit lequel a été appliqué.", "",
    "| Conversation | Moteur | Décide | Opérations | Mêmes verdicts | FIDELE sans réflexion, refusées avec | Refusées sans réflexion, FIDELE avec | Sans verdict, refait sans réflexion | Durée sans / avec (s) |",
    "|---|---|---|---|---|---|---|---|---|",
    ...doubles.map(each => {
      const same = each.pairs.filter(pair => pair.plain === pair.thinking).length;
      const stricter = each.pairs.filter(pair => pair.plain === "FIDELE" && pair.thinking && pair.thinking !== "FIDELE").length;
      const looser = each.pairs.filter(pair => pair.plain && pair.plain !== "FIDELE" && pair.thinking === "FIDELE").length;
      return `| ${each.conversation} | ${each.engine} | ${each.thinkVerify ? "avec réflexion" : "sans réflexion"} | ${each.pairs.length} | ${same} | ${stricter} | ${looser} | ${each.judgeFallback} | ${Math.round((each.plainMs ?? 0) / 1000)} / ${Math.round((each.thinkingMs ?? 0) / 1000)} |`;
    }), ""].join("\n") : "";
  await writeFile(join(out, "rapport.md"), report + judgeReport);
  await writeFile(join(out, "details.json"), JSON.stringify({ config: { ...config, answer: answerEngine.name, judge: judge.name, memory: memoryEngines.map(e => e.name) }, answers, memoryStats, trialStats }, null, 2));
  log("\n" + report + "\nRésultats : " + out);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
