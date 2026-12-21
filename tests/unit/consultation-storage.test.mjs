import { test } from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { build } from "vite";

const bundle = await build({
  configFile: false, logLevel: "silent",
  plugins: [{
    name: "consultation-storage",
    resolveId(id) { if (id === "fixture") return id; },
    load(id) { if (id === "fixture") return [
      'export * from "/src/data/consultations.ts";',
      'export * from "/src/sync/consultations.ts";',
      'export {getSetting,setSetting} from "/src/data/store.ts";',
      'export {MemoryFolder} from "/src/sync/memory-folder.ts";',
      'export {importZip} from "/src/sync/folder.ts";',
      'export {textEntry,writeStoredZip} from "/src/views/export/zip-exporter.ts";'
    ].join("\n"); }
  }],
  build: {write:false, rollupOptions: {input:"fixture", preserveEntrySignatures:"strict",
    output:{format:"es", inlineDynamicImports:true}}}
});
const api = await import("data:text/javascript;base64," + Buffer.from(bundle.output[0].code).toString("base64"));
const createdAt = "2026-01-02T00:00:00.000Z";
const turn = {createdAt, question:"Q", answers:[{site:"gemini", state:"saved", markdown:"Réponse",
  source:{key:"gemini:t", url:"https://gemini.google.com/app/t", messageId:"a", revision:0, capturedAt:createdAt}}]};

test("migration, incremental edits, ZIP recovery, remote changes and deletions", async () => {
  const row = {id:"group", turns:Array.from({length:300},(_,i) => ({...turn,question:"Q"+i}))};
  await api.setSetting("consultations-v1",[row]);
  const [stored] = await api.listConsultations();
  assert.equal(await api.getSetting("consultations-v1"),undefined);
  assert.deepEqual(stored.turns,row.turns);
  stored.turns[0].question = "unsaved";
  stored.turns[299].analysis = [turn];
  await api.save(stored,stored.turns[299]);
  stored.draft = {title:"Plan",blocks:[{key:"gemini:t",brinId:"b"},{text:"Note",section:false}]};
  stored.decisions = ["Retenir"];
  await api.save(stored);
  const rows = await api.consultationRecords();
  assert.equal(rows[0].turns[0].question,"Q0");
  assert.deepEqual(rows[0].turns[299].analysis,[turn]);
  const manifest = api.serializeConsultations(rows);
  assert.throws(() => api.parseConsultations(manifest.replace("gemini.google.com","example.org")));
  const withEngine = (engine) => api.serializeConsultations([{...rows[0], turns:[{...turn, answers:[{...turn.answers[0], engine}]}]}]);
  assert.equal(api.parseConsultations(withEngine({id:"relay:gemini",name:"Gemini",kind:"relay"})).length,1);
  assert.throws(() => api.parseConsultations(withEngine({id:"relay:gemini",name:"",kind:"relay"})));
  const zip = new File([api.writeStoredZip([api.textEntry("export/consultations.json",manifest)])],"test.zip");
  const remote = new api.MemoryFolder("sync");
  await api.syncConsultations(remote,"test");
  const file = await remote.getFileHandle(api.CONSULTATIONS_FILE);
  const read = async () => api.parseConsultations(await (await file.getFile()).text());
  assert.deepEqual(await read(),rows);
  await api.forget("group");
  await api.syncConsultations(remote,"test");
  assert.equal((await read())[0].deleted,true);
  assert.equal((await api.importZip(zip)).imported,1);
  assert.equal((await api.importZip(zip)).skipped,1);
  const [restored] = await api.listConsultations();
  assert.deepEqual(restored,{...rows[0],updatedAt:restored.updatedAt});
  const writer = await file.createWritable();
  await writer.write(api.serializeConsultations([{...restored,title:"Remote",updatedAt:new Date(Date.now()+10000).toISOString()}]));
  await writer.close();
  await api.syncConsultations(remote,"test");
  assert.equal((await api.listConsultations())[0].title,"Remote");
});

test("a reverted answer remains bound to the revision captured", () => {
  const message = {id:"a",role:"assistant",markdown:"Réponse"};
  const archive = {provider:"gemini", messages:[message], revisions:[]};
  assert.equal(api.sourceMessage(archive,turn.answers[0]),message);
  archive.revisions.push({messageId:"a"});
  assert.equal(api.sourceMessage(archive,turn.answers[0]),undefined);
});

test("without the Analyste in backups: written raw, and a raw copy keeps the dialogue already here", async () => {
  const analyst = {...turn, question:"Bilan", answers:[{...turn.answers[0], source:{key:"gemini:bilan", url:"https://gemini.google.com/app/bilan"}}]};
  const row = {id:"raw", decisions:["Garder"], turns:[{...turn, analysis:[analyst]}, {...turn, question:"Suite"}]};
  await api.save(row);
  assert.deepEqual([...api.analystKeys([row])], ["gemini:bilan"]);
  await api.setSetting(api.ANALYST_BACKUP, false);
  assert.deepEqual([...await api.keptOutOfBackups()], ["gemini:bilan"]);
  const remote = new api.MemoryFolder("raw");
  await api.syncConsultations(remote, "raw");
  const file = await remote.getFileHandle(api.CONSULTATIONS_FILE);
  const [written] = api.parseConsultations(await (await file.getFile()).text()).filter(r => r.id === "raw");
  assert.equal(written.analystOmitted, true);
  assert.equal(written.decisions, undefined);
  assert.equal(written.turns[0].analysis, undefined);
  // Changed elsewhere, received raw: the turns follow, the Analyste's part stays.
  await api.mergeConsultations([{...written, title:"Renommée", updatedAt:"2099-01-01T00:00:00.000Z"}]);
  const [merged] = (await api.listConsultations()).filter(r => r.id === "raw");
  assert.equal(merged.title, "Renommée");
  assert.equal(merged.analystOmitted, undefined);
  assert.deepEqual(merged.decisions, ["Garder"]);
  assert.deepEqual(merged.turns[0].analysis, [analyst]);
  assert.equal(merged.turns[1].analysis, undefined);
  await api.setSetting(api.ANALYST_BACKUP, true);
  assert.equal((await api.keptOutOfBackups()).size, 0);
});

test("an answer kept here by a local engine is read back; one claiming a site, or an archive not held here, is not", () => {
  const engine = { id: "own:q", name: "Qwen local", kind: "openai" };
  const row = answer => api.serializeConsultations([{ id: "loc", updatedAt: createdAt, turns: [{ createdAt, question: "Q", answers: [answer] }] }]);
  const kept = { engine, state: "answered", markdown: "R", answeredModel: "qwen3:4b" };
  assert.equal(api.parseConsultations(row(kept))[0].turns[0].answers[0].answeredModel, "qwen3:4b");
  assert.throws(() => api.parseConsultations(row({ ...kept, site: "claude" })));
  assert.throws(() => api.parseConsultations(row({ ...kept, state: "saved" })));
  assert.throws(() => api.parseConsultations(row({ ...kept, source: turn.answers[0].source })));
  assert.throws(() => api.parseConsultations(row({ state: "answered", markdown: "R", site: "claude" })), "a site's relay never answers in place");
  assert.throws(() => api.parseConsultations(row({ markdown: "R", state: "saved" })), "no site, no engine");
  // Kept in a conversation held in Brinfolio: its archive, never a site's.
  const held = { ...kept, state: "saved", source: { key: "brinfolio:0b9e6a1c-1d2e-4f00-8a7b-123456789abc", url: "", messageId: "m2", revision: 0, capturedAt: createdAt } };
  assert.equal(api.parseConsultations(row(held))[0].turns[0].answers[0].source.key, held.source.key);
  assert.throws(() => api.parseConsultations(row({ ...held, state: "answered" })));
  assert.throws(() => api.parseConsultations(row({ ...held, source: { ...held.source, url: "https://claude.ai/chat/x" } })));
  assert.throws(() => api.parseConsultations(row({ ...held, source: { ...held.source, key: "claude:x" } })));
  // Its tokens, as the API counted them; never a relay's.
  assert.deepEqual(api.parseConsultations(row({ ...held, usage: { input: 10, output: 2 } }))[0].turns[0].answers[0].usage, { input: 10, output: 2 });
  assert.throws(() => api.parseConsultations(row({ ...held, usage: { input: -1, output: 2 } })));
  assert.throws(() => api.parseConsultations(row({ ...turn.answers[0], usage: { input: 1, output: 1 } })));
});

test("a consultation's folder and tags travel with it, and nothing else in their place", () => {
  const row = {id:"group", updatedAt:createdAt, title:"Écrans", folderId:"f-1", tags:["achat","maison"], turns:[turn]};
  const [back] = api.parseConsultations(api.serializeConsultations([row]));
  assert.equal(back.folderId, "f-1");
  assert.deepEqual(back.tags, ["achat","maison"]);
  for (const bad of [{folderId:"../x"}, {folderId:3}, {tags:"achat"}, {tags:[""]}, {tags:["x".repeat(41)]}, {tags:Array.from({length:21},(_,i) => "t"+i)}]) {
    assert.throws(() => api.parseConsultations(api.serializeConsultations([{...row, ...bad}])), /invalide/, JSON.stringify(bad));
  }
});
