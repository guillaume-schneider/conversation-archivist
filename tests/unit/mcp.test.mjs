import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";

/* The MCP server of host/: the fils of a central base, read by an agent over stdio. */

function base(t) {
  const root = mkdtempSync(join(tmpdir(), "brinfolio-mcp-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (name, data) => writeFileSync(join(root, name), JSON.stringify(data, null, 2));
  const at = "2026-12-19T10:00:00.000Z";
  write("folders.json", { folders: [{ id: "site", name: "Site vitrine", color: "sauge", createdAt: at, updatedAt: at }, { id: "gone", name: "Ancien", deleted: true, createdAt: at, updatedAt: at }] });
  write("index.json", { "claude:host": { folder: "2026-12-18_claude_hebergement", updatedAt: at } });
  mkdirSync(join(root, "2026-12-18_claude_hebergement"));
  writeFileSync(join(root, "2026-12-18_claude_hebergement", "conversation.json"), JSON.stringify({
    provider: "claude", key: "claude:host", conversation: { title: "Hébergement", url: "https://claude.ai/chat/host" },
    messages: [{ id: "u1", role: "user", text: "Quelle offre ?" }, { id: "a1", role: "assistant", text: "L’offre gratuite limite à 100 Go par mois." }],
    brins: [
      { id: "b1", messageId: "a1", quote: { exact: "L’offre gratuite limite à 100 Go par mois.", prefix: "", suffix: "" }, note: "Assez pour nous", createdAt: at, updatedAt: at },
      { id: "b2", messageId: "a1", deleted: true, createdAt: at, updatedAt: at }
    ]
  }));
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

function server(t, root) {
  const child = spawn(process.execPath, ["host/brinfolio-mcp.mjs", "--root", root], { stdio: ["pipe", "pipe", "inherit"] });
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
    const { result } = await ask("tools/call", { name, arguments: args });
    return { text: result.content[0].text, error: result.isError === true };
  };
  return { child, ask, call };
}

test("the MCP server says what it offers, and reads the fils of a central base", async t => {
  const { child, ask, call } = server(t, base(t));
  const init = await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.equal(init.result.serverInfo.name, "brinfolio");
  assert.deepEqual(init.result.capabilities, { tools: { listChanged: false } });
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  assert.equal((await ask("initialize", { protocolVersion: "1999-01-01" })).result.protocolVersion, "2025-06-18", "the latest it knows");
  assert.deepEqual((await ask("tools/list")).result.tools.map(tool => tool.name), ["list_folders", "folder_context", "search_fils", "get_fil"]);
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

test("the MCP server says so when the base is not there", async t => {
  const { ask, call } = server(t, join(tmpdir(), "brinfolio-absent-" + Date.now()));
  await ask("initialize", { protocolVersion: "2025-06-18" });
  const result = await call("list_folders");
  assert.equal(result.error, true);
  assert.match(result.text, /^Dossier de la base introuvable/);
});
