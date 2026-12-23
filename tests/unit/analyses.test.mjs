import { test } from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { build } from "vite";

const bundle = await build({
  configFile: false, logLevel: "silent",
  plugins: [{
    name: "analyses",
    resolveId(id) { if (id === "fixture") return id; },
    load(id) { if (id === "fixture") return [
      'export * from "/src/data/analyses.ts";',
      'export * from "/src/sync/analyses.ts";',
      'export {ANALYST_BACKUP,keptOutOfBackups} from "/src/data/consultations.ts";',
      'export {setSetting} from "/src/data/store.ts";',
      'export {MemoryFolder} from "/src/sync/memory-folder.ts";',
      'export {memoryRequest,parsePass,applyPass,changedMemory} from "/src/data/memory.ts";'
    ].join("\n"); }
  }],
  build: {write:false, rollupOptions: {input:"fixture", preserveEntrySignatures:"strict",
    output:{format:"es", inlineDynamicImports:true}}}
});
const api = await import("data:text/javascript;base64," + Buffer.from(bundle.output[0].code).toString("base64"));
const createdAt = "2026-12-21T10:00:00.000Z";
const turn = (question, thread = "bilan") => ({createdAt, question, archiveVersion: createdAt, answers:[{site:"claude", state:"saved", markdown:"Avis",
  source:{key:"claude:" + thread, url:"https://claude.ai/chat/" + thread}}]});

test("a version 3 library gains the analyses store and keeps its consultations", async () => {
  // Made first, before the code under test opens the library at version 4.
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open("archivist-library", 3);
    request.onupgradeneeded = () => {
      const made = request.result;
      for (const name of ["summaries", "archives", "consultations"]) made.createObjectStore(name, { keyPath: name === "consultations" ? "id" : "key" });
      made.createObjectStore("files", { keyPath: ["key", "id"] }).createIndex("byArchive", "key");
      made.createObjectStore("settings");
      made.createObjectStore("synced", { keyPath: "key" });
      made.createObjectStore("consultationTurns", { keyPath: ["owner", "position"] });
      request.transaction.objectStore("consultations").put({ id: "kept", updatedAt: createdAt });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  db.close();
  assert.deepEqual(await api.readAnalysis("claude:x"), {key:"claude:x", turns:[]});
  const upgraded = await new Promise(resolve => { const r = indexedDB.open("archivist-library"); r.onsuccess = () => resolve(r.result); });
  assert.equal(upgraded.version, 4);
  assert.ok(upgraded.objectStoreNames.contains("analyses"));
  const kept = await new Promise(resolve => { const r = upgraded.transaction("consultations").objectStore("consultations").get("kept"); r.onsuccess = () => resolve(r.result); });
  assert.equal(kept.id, "kept");
  upgraded.close();
});

test("one dialogue per conversation: saved, merged, forgotten", async () => {
  const empty = await api.readAnalysis("gemini:long");
  assert.deepEqual(empty, {key:"gemini:long", turns:[]});
  empty.turns.push(turn("Quelle hypothèse n’avons-nous jamais vérifiée ?"));
  empty.decisions = ["Garder le mode hors ligne"];
  await api.saveAnalysis(empty);
  const saved = await api.readAnalysis("gemini:long");
  assert.equal(saved.turns.length, 1);
  assert.equal(saved.updatedAt, empty.updatedAt);
  assert.deepEqual([...api.analysisThreads([saved])], ["claude:bilan"]);
  // An older copy from elsewhere loses; a newer one wins.
  assert.equal(await api.mergeAnalyses([{...saved, turns:[], updatedAt:"2000-01-01T00:00:00.000Z"}]), 0);
  const newer = {...saved, turns:[...saved.turns, turn("Et les limites ?")], updatedAt:"2099-01-01T00:00:00.000Z"};
  assert.equal(await api.mergeAnalyses([newer]), 1);
  assert.equal((await api.readAnalysis("gemini:long")).turns.length, 2);
  await api.forgetAnalysis("gemini:long");
  assert.deepEqual(await api.readAnalysis("gemini:long"), {key:"gemini:long", turns:[]});
  assert.equal((await api.analysisRecords()).find(r => r.key === "gemini:long").deleted, true);
  // A ZIP restores what was forgotten here.
  assert.equal(await api.mergeAnalyses([newer], true), 1);
  assert.equal((await api.readAnalysis("gemini:long")).turns.length, 2);
});

test("the Analyste's own memory: its dialogue as a line, dated items, kept apart from what a question saves", async () => {
  const key = "claude:memoire";
  const dialogue = await api.readAnalysis(key);
  const ask = (question, archiveMessages, answer, context) => ({createdAt, question, archiveMessages, ...(context ? {context} : {}),
    answers:[{state:"answered", markdown:answer, engine:{id:"m", name:"Maison", kind:"openai"}}]});
  dialogue.turns.push(ask("Messages 1 et 2\nL’offre Pro.\n\nQu’en penses-tu ?", 2, "Le plafond de 1 To est le vrai risque.", [{label:"Messages 1 et 2", chars:"Messages 1 et 2\nL’offre Pro.".length}]),
    ask("Et ensuite ?", 6, "Le plafond a été levé au message 5."));
  // Born only when needed: no memory without a dialogue.
  assert.equal(await api.changeAnalystMemory("claude:none", memory => { memory.items.push({}); }), undefined);
  const line = api.analysisLine(dialogue);
  assert.deepEqual(line.map(entry => [entry.id, entry.role]), [["t1q","user"],["t1a0","assistant"],["t2q","user"],["t2a0","assistant"]]);
  // The person's words, with what they joined by name only, and what they were about.
  assert.equal(line[0].content, "[Sur les messages 1 à 2 de la conversation]\n[Joint : Messages 1 et 2]\nQu’en penses-tu ?");
  assert.equal(api.aboutOf(dialogue, ["t1a0"]), 2);
  assert.equal(api.aboutOf(dialogue, ["t1q", "t2a0"]), 6);
  // Its review: the Analyste's operations only, items dated, the conversation's size now.
  const scope = {line, from:0, fils:[{id:"f1", statement:"Un fil"}], crowded:false, analyst:{messages:8}};
  const request = api.memoryRequest(scope);
  assert.match(request, /dialogue d’analyse/);
  assert.match(request, /La conversation en compte 8 aujourd’hui/);
  assert.doesNotMatch(request, /relier|consolider|separer/);
  const reply = '<operation op="ajouter" nature="fait"><texte>Le plafond de 1 To est le vrai risque.</texte><citation message="2">Le plafond de 1 To est le vrai risque.</citation></operation>' +
    '<operation op="relier" fil="F1"><raison>Même sujet.</raison><citation message="2">Le plafond</citation></operation>' +
    '<operation op="separer"><raison>x</raison><citation message="2">Le plafond</citation></operation>';
  const { ops, split } = api.parsePass(reply, scope, "Maison");
  assert.deepEqual(ops.map(op => op.op), ["add"], "no fil from the Analyste's memory");
  assert.equal(split, undefined, "nor a new conversation");
  await api.saveAnalysis(dialogue);
  // Applied with what state of the conversation its passages were about.
  const born = await api.changeAnalystMemory(key, memory => {
    api.applyPass(memory, ops, {engine:"Maison", span:[1, 4], upTo:"t2a0", order:line.map(e => e.id), unfound:0, refused:0,
      about: op => api.aboutOf(dialogue, op.quotes.map(quote => quote.messageId))});
  });
  assert.equal(born.memory.proposals.length, 0);
  assert.equal(born.memory.passes.length, 1);
  let stored = await api.readAnalysis(key);
  assert.deepEqual(stored.memory.items.map(item => [item.text, item.about, item.sources]), [["Le plafond de 1 To est le vrai risque.", 2, ["t1a0"]]]);
  // A question saved from an older copy of the dialogue keeps the memory as stored.
  dialogue.turns.push(ask("Encore ?", 8, "Rien de neuf."));
  await api.saveAnalysis(dialogue);
  stored = await api.readAnalysis(key);
  assert.equal(stored.turns.length, 3);
  assert.equal(stored.memory.items.length, 1);
  // Read from a copy: a malformed memory is dropped, a valid one kept.
  const rows = api.parseAnalyses(api.serializeAnalyses([{...stored, memory:{...stored.memory, items:[...stored.memory.items, {id:"bad"}]}}, {...stored, key:"claude:autre", memory:{items:"no"}}]));
  assert.equal(rows[0].memory.items.length, 1);
  assert.equal(rows[0].memory.items[0].about, 2);
  assert.equal(rows[1].memory, undefined);
  // What a moteur that came into the dialogue was given is marked, and read back from a copy.
  const caught = {...stored, key:"claude:suite", turns:[ask("Échanges\n\nEt toi ?", 2, "Oui.", [{label:"L’échange 1 du dialogue", chars:9, catchUp:true}])]};
  assert.equal(api.parseAnalyses(api.serializeAnalyses([caught]))[0].turns[0].context[0].catchUp, true);
  assert.throws(() => api.parseAnalyses(api.serializeAnalyses([{...caught, turns:[{...caught.turns[0], context:[{label:"x", chars:9, catchUp:"oui"}]}]}])));
  await api.forgetAnalysis(key);
});

test("analyses.json: two ways, checked, and left out with the Analyste", async () => {
  await api.saveAnalysis({key:"chatgpt:plan", turns:[turn("Distille", "plan")]});
  const remote = new api.MemoryFolder("base");
  await api.syncAnalyses(remote, "base");
  const text = await (await (await remote.getFileHandle(api.ANALYSES_FILE)).getFile()).text();
  const rows = api.parseAnalyses(text);
  assert.ok(rows.some(r => r.key === "chatgpt:plan"));
  assert.throws(() => api.parseAnalyses(text.replace('"archiveVersion":"' + createdAt + '"', '"archiveVersion":"hier"')));
  assert.throws(() => api.parseAnalyses(JSON.stringify({version:1, analyses:[rows[0], rows[0]]})));
  // A turn's blocks and the conversation's size then: kept, and checked against the question.
  const withContext = {...rows[0], turns: rows[0].turns.map(t => ({...t, question: "Bloc\n\nDistille", context: [{label: "Toute la conversation", chars: 4}], archiveMessages: 12}))};
  assert.equal(api.parseAnalyses(JSON.stringify({version:1, analyses:[withContext]}))[0].turns[0].archiveMessages, 12);
  assert.throws(() => api.parseAnalyses(JSON.stringify({version:1, analyses:[{...withContext, turns: withContext.turns.map(t => ({...t, context: [{label: "Trop", chars: 99}]}))}]})));
  assert.throws(() => api.parseAnalyses(JSON.stringify({version:1, analyses:[{...withContext, turns: withContext.turns.map(t => ({...t, archiveMessages: -1}))}]})));
  // Another browser's change comes back at the next pass.
  const theirs = rows.map(r => r.key === "chatgpt:plan" ? {...r, decisions:["Vu ailleurs"], updatedAt:"2099-06-01T00:00:00.000Z"} : r);
  const writer = await (await remote.getFileHandle(api.ANALYSES_FILE)).createWritable();
  await writer.write(api.serializeAnalyses(theirs));
  await writer.close();
  await api.syncAnalyses(remote, "base");
  assert.deepEqual((await api.readAnalysis("chatgpt:plan")).decisions, ["Vu ailleurs"]);
  const restored = await api.restoreAnalyses(remote);
  assert.equal(restored.skipped, restored.imported + restored.skipped);
  // Without the Analyste: nothing read or written, its conversations kept out of copies.
  await api.setSetting(api.ANALYST_BACKUP, false);
  const other = new api.MemoryFolder("other");
  await api.syncAnalyses(other, "other");
  await assert.rejects(other.getFileHandle(api.ANALYSES_FILE));
  assert.ok((await api.keptOutOfBackups()).has("claude:plan"));
  await api.setSetting(api.ANALYST_BACKUP, true);
});
