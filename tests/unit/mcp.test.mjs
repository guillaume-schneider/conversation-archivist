import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { extractFacts, findExactQuote, lostFacts, makeBrinQuote, parsePassageRef, resolvePassage, splitPassages, ungroundedFacts } from "../../host/mcp-checks.mjs";

/* The MCP server of host/: agent toolkit over stdio (read context, explore [n.k] passages, propose verified deltas). */

function base(t) {
  const root = mkdtempSync(join(tmpdir(), "brinfolio-mcp-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (name, data) => writeFileSync(join(root, name), JSON.stringify(data, null, 2));
  const at = "2026-12-19T10:00:00.000Z";
  write("folders.json", { folders: [{ id: "site", name: "Site vitrine", color: "sauge", createdAt: at, updatedAt: at }, { id: "gone", name: "Ancien", deleted: true, createdAt: at, updatedAt: at }] });
  write("index.json", {
    "claude:host": { folder: "2026-12-18_claude_hebergement", updatedAt: at },
    "claude-code:sess1": { folder: "2026-12-19_cc_deploy", updatedAt: "2026-12-19T12:00:00.000Z" }
  });
  mkdirSync(join(root, "2026-12-18_claude_hebergement"));
  writeFileSync(join(root, "2026-12-18_claude_hebergement", "conversation.json"), JSON.stringify({
    provider: "claude", key: "claude:host", folderId: "site", updatedAt: at,
    conversation: { title: "Hébergement", url: "https://claude.ai/chat/host" },
    messages: [
      { id: "u1", role: "user", text: "Quelle offre ?" },
      { id: "a1", role: "assistant", text: "L’offre gratuite limite à 100 Go par mois.\n\nLe plan Pro coûte 20 € par mois pour 1 To." }
    ],
    brins: [
      { id: "b1", messageId: "a1", quote: { exact: "L’offre gratuite limite à 100 Go par mois.", prefix: "", suffix: "" }, note: "Assez pour nous", createdAt: at, updatedAt: at },
      { id: "b2", messageId: "a1", deleted: true, createdAt: at, updatedAt: at }
    ],
    memory: {
      items: [
        { id: "m1", kind: "contrainte", text: "Budget hébergement plafonné à 0 €.", state: "active", sources: ["a1"], by: "person", pinned: true, createdAt: at, updatedAt: at }
      ],
      proposals: [],
      passes: []
    }
  }));
  mkdirSync(join(root, "2026-12-19_cc_deploy"));
  writeFileSync(join(root, "2026-12-19_cc_deploy", "conversation.json"), JSON.stringify({
    provider: "claude-code", key: "claude-code:sess1", folderId: "site", updatedAt: "2026-12-19T12:00:00.000Z",
    conversation: { title: "Déploiement CI", url: "file:///D:/site", project: "site-vitrine", branch: "main" },
    messages: [
      { id: "c1", role: "user", text: "Vérifie la limite de bande passante dans deploy.yml." },
      { id: "c2", role: "assistant", text: "Après vérification de deploy.yml, le trafic réel atteint 250 Go par mois.\n\nIl faut passer au plan Pro à 20 € par mois." }
    ],
    brins: []
  }));
  write("folios.json", {
    folios: [
      {
        id: "fol1", title: "Note hébergement", createdAt: at, updatedAt: at,
        items: [
          { kind: "text", id: "t1", markdown: "## Synthèse\nChoix initial." },
          { kind: "brin", id: "fb1", archiveKey: "claude:host", brinId: "b1" }
        ]
      }
    ]
  });
  const fil = (id, statement, status, extra = {}) => ({ id, statement, status, folderId: "site", sources: [], createdAt: at, updatedAt: at, ...extra });
  write("fils.json", { fils: [
    fil("f1", "On héberge sur l’offre gratuite de A.", "validated", { labels: ["décision"], sources: [{ archiveKey: "claude:host", brinId: "b1" }, { archiveKey: "claude:host", brinId: "b2" }] }),
    fil("f2", "Cent Go par mois suffisent.", "to-check", { relations: [{ kind: "refines", filId: "f1" }] }),
    fil("f3", "On héberge sur B.", "replaced"),
    fil("f4", "Le site sort en mars.", "proposed"),
    fil("f5", "Hors dossier", "validated", { folderId: undefined })
  ] });
  // A copy made by a sync app: its newer f4 wins, its f5 deletion too.
  write("fils (1).json", { fils: [
    fil("f4", "Le site sort en avril.", "proposed", { updatedAt: "2026-12-20T10:00:00.000Z" }),
    { id: "f5", statement: "", status: "validated", sources: [], createdAt: at, updatedAt: at, deleted: true }
  ] });
  return root;
}

function server(t, root, extraArgs = []) {
  const child = spawn(process.execPath, ["host/brinfolio-mcp.mjs", "--root", root, ...extraArgs], { stdio: ["pipe", "pipe", "inherit"] });
  t.after(() => child.kill());
  const waiting = new Map();
  createInterface({ input: child.stdout }).on("line", line => {
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  });
  let next = 0;
  const ask = (method, params) => new Promise(resolve => {
    const id = ++next;
    waiting.set(id, resolve);
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }) + "\n");
  });
  const call = async (name, args = {}) => {
    const res = await ask("tools/call", { name, arguments: args });
    if (res.error) return { text: res.error.message, error: true, rpcError: res.error.code };
    return { text: res.result.content[0].text, error: res.result.isError === true };
  };
  return { child, ask, call };
}

test("deterministic checks: passages [n.k], exact quote anchoring and facts", () => {
  const parts = splitPassages("Premier paragraphe.\n\n```js\nconst x = 1;\n\nconst y = 2;\n```\n\nDernier paragraphe.");
  assert.equal(parts.length, 3);
  assert.match(parts[1], /const y = 2/);

  assert.deepEqual(parsePassageRef("[2.1]"), { n: 2, k: 1 });
  assert.deepEqual(parsePassageRef("3"), { n: 3 });
  assert.equal(parsePassageRef("0.1"), undefined);

  const msgs = [{ id: "m1", text: "A\n\nB" }, { id: "m2", text: "C\n\nD" }];
  assert.equal(resolvePassage(msgs, "2.2").text, "D");
  assert.equal(resolvePassage(msgs, "9.1"), undefined);

  const full = "L’offre   gratuite limite à 100 Go par mois.";
  const found = findExactQuote(full, "gratuite limite à 100 Go");
  assert.ok(found);
  const quote = makeBrinQuote(full, found.start, found.end);
  assert.equal(quote.exact, "gratuite limite à 100 Go");
  assert.equal(findExactQuote(full, "gratuite limite à 200 Go"), undefined);

  const f = extractFacts("Voir deploy.yml v2.1 : limite 100 Go/mois en 2026.");
  assert.ok(f.includes("deploy.yml"));
  assert.ok(f.includes("v2.1"));
  assert.ok(f.includes("2026"));

  assert.deepEqual(lostFacts("Limite de 100 Go en 2026", "Limite de 250 Go en 2026"), ["100 Go"]);
  assert.deepEqual(ungroundedFacts("Le plan Pro coûte 99 € pour 500 Go.", ["Le plan Pro coûte 20 € pour 1 To."]), ["99 €", "500 Go"]);
});

test("the MCP server says what it offers, and reads the fils of a central base", async t => {
  const { child, ask, call } = server(t, base(t));
  const init = await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.equal(init.result.serverInfo.name, "brinfolio");
  assert.deepEqual(init.result.capabilities, { tools: { listChanged: false } });
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  assert.equal((await ask("initialize", { protocolVersion: "1999-01-01" })).result.protocolVersion, "2025-06-18", "the latest it knows");
  const toolNames = (await ask("tools/list")).result.tools.map(tool => tool.name);
  assert.deepEqual(toolNames, [
    "list_folders", "folder_context", "search_fils", "get_fil",
    "search_sources", "read_passages", "list_review_items", "list_folios", "get_folio",
    "propose_brin", "propose_fil_delta", "update_memory_delta", "link_deliverable"
  ]);
  assert.equal((await ask("nope")).error.code, -32601);
  assert.deepEqual((await ask("ping")).result, {});

  assert.equal((await call("list_folders")).text, "- Site vitrine (id site) : 4 fils — 1 validé, 1 à vérifier, 1 proposé, 1 remplacé");

  const context = await call("folder_context", { folder: "site VITRINE" });
  assert.equal(context.text, [
    "---", 'contexte: "Site vitrine"', "fils: 2", "---", "",
    "Ce que l'utilisateur tient pour établi dans ce projet, avec les passages qui l'appuient. Les fils « à vérifier » restent à confirmer.", "",
    "<contexte>",
    '<fil id="f1" statut="validé" étiquettes="décision">\nOn héberge sur l’offre gratuite de A.\n<sources>\n- Claude · Hébergement · message 2 : « L’offre gratuite limite à 100 Go par mois. »\n</sources>\n</fil>\n\n' +
    '<fil id="f2" statut="à vérifier">\nCent Go par mois suffisent.\n<relations>\n- précise : « On héberge sur l’offre gratuite de A. »\n</relations>\n</fil>',
    "</contexte>"
  ].join("\n"));
  assert.match((await call("folder_context", { folder: "site", include_to_check: false })).text, /^---\ncontexte: "Site vitrine"\nfils: 1\n/);
  assert.equal((await call("folder_context", { folder: "Sans dossier" })).text, "Aucun fil validé ou à vérifier dans « Sans dossier ».", "f5 deleted in the copy");
  const unknown = await call("folder_context", { folder: "Blog" });
  assert.equal(unknown.error, true);
  assert.equal(unknown.text, "Aucun dossier « Blog ». Dossiers : Sans dossier, Site vitrine.");

  assert.equal((await call("search_fils", { query: "100 go" })).text,
    "- [f1] (validé) On héberge sur l’offre gratuite de A. — Site vitrine · 2 sources", "found by its passage");
  assert.match((await call("search_fils", {})).text, /\[f4\] \(proposé\) Le site sort en avril\./, "the newer copy");
  assert.doesNotMatch((await call("search_fils", {})).text, /f3/, "replaced: not under way");
  assert.match((await call("search_fils", { status: "replaced" })).text, /^- \[f3\] \(remplacé\) On héberge sur B\./);
  assert.equal((await call("search_fils", { query: "rien de tel" })).text, "Aucun fil trouvé.");

  assert.equal((await call("get_fil", { id: "f1" })).text, [
    "On héberge sur l’offre gratuite de A.", "",
    "Statut : validé", "Étiquettes : décision", "Dossier : Site vitrine", "Créé : 2026-12-19T10:00:00.000Z · modifié : 2026-12-19T10:00:00.000Z", "",
    "Sources :",
    "> L’offre gratuite limite à 100 Go par mois.\n— Claude · Hébergement · message 2 (https://claude.ai/chat/host)\nNote : Assez pour nous\n\n> (ce brin n’existe plus)", "",
    "Relations :", "- précisé par [f2] « Cent Go par mois suffisent. » (à vérifier)"
  ].join("\n"));
  assert.equal((await call("get_fil", { id: "nope" })).error, true);
});

test("exploration tools: search_sources, read_passages, list_folios, get_folio, list_review_items", async t => {
  const { ask, call } = server(t, base(t));
  await ask("initialize", { protocolVersion: "2025-06-18" });

  const sources = await call("search_sources", { query: "250 Go", provider: "claude-code" });
  assert.equal(sources.error, false);
  assert.match(sources.text, /\[claude-code:sess1\] Claude Code · Déploiement CI/);
  assert.match(sources.text, /\[2\.1\]/);

  const passages = await call("read_passages", { archive_key: "claude:host" });
  assert.equal(passages.error, false);
  assert.match(passages.text, /\[2\.1\] L’offre gratuite limite à 100 Go par mois\./);
  assert.match(passages.text, /\[2\.2\] Le plan Pro coûte 20 € par mois pour 1 To\./);
  assert.match(passages.text, /Faits repérés :.*100 Go/);
  assert.match(passages.text, /Brins déjà retenus : \[b1\]/);

  const targeted = await call("read_passages", { archive_key: "claude:host", refs: ["2.2"] });
  assert.match(targeted.text, /\[2\.2\][\s\S]*20 €/);
  assert.doesNotMatch(targeted.text, /\[1\.1\]/);

  const folios = await call("list_folios");
  assert.match(folios.text, /\[fol1\] Note hébergement — 1 brin\(s\), 1 bloc\(s\) texte/);

  const folioMd = await call("get_folio", { folio: "Note hébergement" });
  assert.match(folioMd.text, /^# Note hébergement/);
  assert.match(folioMd.text, /> L’offre gratuite limite à 100 Go par mois\./);

  const folioCtx = await call("get_folio", { folio: "fol1", format: "context" });
  assert.match(folioCtx.text, /<folio>[\s\S]*<brin archive="claude:host" id="b1"/);

  const review = await call("list_review_items", { folder: "Site vitrine" });
  assert.match(review.text, /Fils proposés \(1\)/);
  assert.match(review.text, /Fils à vérifier \(1\)/);
  assert.match(review.text, /1 source\(s\) disparue\(s\)/);
});

test("proposal tools enforce word-for-word anchoring and preserve human arbitration", async t => {
  const root = base(t);
  const { ask, call } = server(t, root);
  await ask("initialize", { protocolVersion: "2025-06-18" });

  // 1. propose_brin via [n.k] ref + deduplication + rejection of non-exact quote.
  const brin1 = await call("propose_brin", {
    archive_key: "claude-code:sess1",
    passage_ref: "2.1",
    note: "Trafic mesuré",
    labels: ["fait"]
  });
  assert.equal(brin1.error, false);
  assert.match(brin1.text, /^Brin créé :/);
  const brinDup = await call("propose_brin", { archive_key: "claude-code:sess1", passage_ref: "2.1" });
  assert.match(brinDup.text, /^Brin déjà existant réutilisé :/);
  const brinBad = await call("propose_brin", { archive_key: "claude-code:sess1", message_number: 2, quote: "trafic de 999 Go inventé" });
  assert.equal(brinBad.error, true);
  assert.match(brinBad.text, /Citation introuvable mot pour mot/);

  // 2. propose_fil_delta: replace validated fil f1 -> creates a PROPOSED fil, never mutates f1.
  const delta = await call("propose_fil_delta", {
    op: "replace",
    target_fil_id: "f1",
    statement: "On passe sur le plan Pro à 20 € par mois car le trafic atteint 250 Go.",
    sources: [
      { archive_key: "claude-code:sess1", passage_ref: "2.1" },
      { archive_key: "claude-code:sess1", passage_ref: "2.2" }
    ],
    labels: ["décision"]
  });
  assert.equal(delta.error, false);
  assert.match(delta.text, /Statut : proposé/);
  assert.match(delta.text, /remplace \[f1\]/);
  assert.match(delta.text, /Contrôle des faits : OK/);

  // Verify f1 is still validated in fils.json!
  const filsDisk = JSON.parse(readFileSync(join(root, "fils.json"), "utf8")).fils;
  const f1After = filsDisk.find(fil => fil.id === "f1");
  assert.equal(f1After.status, "validated", "validated fil must never be overwritten by an agent");
  const proposedNew = filsDisk.find(fil => fil.statement.includes("250 Go"));
  assert.equal(proposedNew.status, "proposed");
  assert.equal(proposedNew.sources.length, 2);

  // Strict facts check rejects invented numbers.
  const badFacts = await call("propose_fil_delta", {
    op: "add",
    folder: "Site vitrine",
    statement: "Le plan coûte 999 € par mois.",
    sources: [{ archive_key: "claude-code:sess1", passage_ref: "2.2" }],
    strict_facts: true
  });
  assert.equal(badFacts.error, true);
  assert.match(badFacts.text, /Faits absents des sources/);

  // 3. update_memory_delta: targeting pinned item m1 creates an open proposal with contradicts=true, never mutates m1.
  const mem = await call("update_memory_delta", {
    archive_key: "claude:host",
    op: "update",
    target_item_id: "m1",
    kind: "contrainte",
    text: "Le plan Pro à 20 € est nécessaire.",
    reason: "Le trafic dépasse l’offre gratuite.",
    quotes: [{ passage_ref: "2.2" }]
  });
  assert.equal(mem.error, false);
  assert.match(mem.text, /Proposition mémoire enregistrée/);
  assert.match(mem.text, /épinglé par l’utilisateur/);

  const convAfter = JSON.parse(readFileSync(join(root, "2026-12-18_claude_hebergement", "conversation.json"), "utf8"));
  assert.equal(convAfter.memory.items[0].text, "Budget hébergement plafonné à 0 €.", "pinned memory item untouched");
  assert.equal(convAfter.memory.proposals.length, 1);
  assert.equal(convAfter.memory.proposals[0].contradicts, true);
  assert.equal(convAfter.memory.proposals[0].state, "open");

  // Unfound quote in update_memory_delta is rejected.
  const memBad = await call("update_memory_delta", {
    archive_key: "claude:host",
    op: "open",
    reason: "Test",
    quotes: [{ message_number: 2, text: "citation qui n’existe pas" }]
  });
  assert.equal(memBad.error, true);

  // 4. link_deliverable: links docs/hebergement.md to f1 and fol1, and shows up in get_fil.
  const deliv = await call("link_deliverable", {
    path: "docs/hebergement.md",
    title: "Architecture hébergement",
    kind: "doc",
    fil_ids: ["f1"],
    folio_ids: ["fol1"]
  });
  assert.equal(deliv.error, false);
  assert.match(deliv.text, /Livrable lié :/);
  const f1Detail = await call("get_fil", { id: "f1" });
  assert.match(f1Detail.text, /Livrables liés :\n- \[doc\] Architecture hébergement — docs\/hebergement\.md/);

  // list_review_items now surfaces the new open memory proposal and the contradiction/replacement alert on f1.
  const reviewAfter = await call("list_review_items", { folder: "Site vitrine" });
  assert.match(reviewAfter.text, /Propositions de mémoire à examiner \(1\)/);
  assert.match(reviewAfter.text, /visé par une proposition de contradiction ou remplacement/);
});

test("--read-only mode hides and blocks write tools", async t => {
  const { ask, call } = server(t, base(t), ["--read-only"]);
  await ask("initialize", { protocolVersion: "2025-06-18" });
  const names = (await ask("tools/list")).result.tools.map(tool => tool.name);
  assert.ok(names.includes("read_passages"));
  assert.ok(!names.includes("propose_brin"));
  assert.ok(!names.includes("propose_fil_delta"));
  const blocked = await call("propose_brin", { archive_key: "claude:host", passage_ref: "2.1" });
  assert.equal(blocked.error, true);
});

test("the MCP server says so when the base is not there", async t => {
  const { ask, call } = server(t, join(tmpdir(), "brinfolio-absent-" + Date.now()));
  await ask("initialize", { protocolVersion: "2025-06-18" });
  const result = await call("list_folders");
  assert.equal(result.error, true);
  assert.match(result.text, /^Dossier de la base introuvable/);
});
