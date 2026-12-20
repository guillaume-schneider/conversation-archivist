import { answerQuestions } from "./dialogs.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { JSDOM } from "jsdom";
import { build } from "vite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentSessions, claudeProjects, handle } from "../../host/archivist-host.mjs";

/* Claude Code's sessions, read from their files (capture/agents) and taken in as archives (sync/agent-import). */

const modules = {};
let libraryBundle;
before(async () => {
  for (const name of ["capture/agents/claude-code", "sync/agent-import", "data/store"]) {
    const result = await build({
      configFile: false, logLevel: "silent",
      build: { write: false, minify: false, rollupOptions: { input: "src/" + name + ".ts", preserveEntrySignatures: "strict", output: { format: "es", inlineDynamicImports: true } } }
    });
    const code = result.output.find(entry => entry.type === "chunk").code;
    modules[name] = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
    // A second store, for a test of its own: the first keeps the database it opened.
    if (name === "data/store") modules.store2 = await import("data:text/javascript;base64," + Buffer.from(code + "\n// 2").toString("base64"));
  }
  const result = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: false, rollupOptions: { input: "src/views/library/library.ts", output: { format: "iife", inlineDynamicImports: true } } }
  });
  libraryBundle = result.output.find(entry => entry.type === "chunk").code;
});

const S = "11111111-2222-3333-4444-555555555555";
const base = { sessionId: S, cwd: "D:\\Projects\\site-vitrine", gitBranch: "main", version: "2.1.0", userType: "external" };
let clock = 0;
const at = () => new Date(Date.UTC(2026, 11, 19, 10, 0, clock++)).toISOString();
const user = (uuid, parentUuid, content, extra = {}) => ({ ...base, type: "user", uuid, parentUuid, timestamp: at(), message: { role: "user", content }, ...extra });
const assistant = (uuid, parentUuid, id, block, extra = {}) => ({ ...base, type: "assistant", uuid, parentUuid, timestamp: at(), message: { id, role: "assistant", model: "claude-opus-5-5", content: [block] }, ...extra });

function session() {
  clock = 0;
  return [
    { type: "session-owner", sessionId: S },
    user("u1", null, "<command-name>/review</command-name><command-message>review</command-message><command-args>src/app.ts</command-args>"),
    { ...base, type: "attachment", uuid: "at1", parentUuid: "u1", attachment: { type: "environment" } },
    assistant("a1", "at1", "m1", { type: "thinking", thinking: "Lire le fichier d’abord." }),
    assistant("a2", "a1", "m1", { type: "text", text: "Je regarde **app.ts**." }),
    assistant("a3", "a2", "m1", { type: "tool_use", id: "t1", name: "Read", input: { file_path: "src/app.ts" } }),
    user("r1", "a3", [{ type: "tool_result", tool_use_id: "t1", content: "x".repeat(2500) }], { toolUseResult: {} }),
    assistant("a4", "r1", "m2", { type: "tool_use", id: "t2", name: "Bash", input: { command: "npm test", description: "Run the tests" } }),
    user("r2", "a4", [{ type: "tool_result", tool_use_id: "t2", is_error: true, content: [{ type: "text", text: "1 failing" }] }]),
    assistant("a5", "r2", "m2", { type: "tool_use", id: "t3", name: "Edit", input: { file_path: "src/app.ts", old_string: "a = 1", new_string: "a = 2" } }),
    user("r3", "a5", [{ type: "tool_result", tool_use_id: "t3", content: "ok" }]),
    assistant("a6", "r3", "m3", { type: "text", text: "Corrigé : `a` vaut 2." }),
    // A subagent's step, and a note Claude Code adds: not the conversation.
    assistant("side", "a6", "m9", { type: "text", text: "Sous-agent" }, { isSidechain: true }),
    user("meta", "a6", "<local-command-caveat>Caveat</local-command-caveat>", { isMeta: true }),
    // A first try, rewound: its branch is left.
    user("u2", "a6", "Ajoute un test."),
    assistant("a7", "u2", "m4", { type: "text", text: "Branche abandonnée." }),
    user("u3", "a6", "<system-reminder>Rappel interne</system-reminder>Ajoute un test, en français."),
    { ...base, type: "system", subtype: "compact_boundary", uuid: "c1", parentUuid: null, logicalParentUuid: "u3", timestamp: at() },
    user("sum", "c1", "Résumé de ce qui précède…", { isCompactSummary: true }),
    assistant("a8", "sum", "m5", { type: "text", text: "Test ajouté." }),
    { type: "ai-title", sessionId: S, aiTitle: "Revue de app.ts" },
    "{ cut in the middle"
  ].map(row => typeof row === "string" ? row : JSON.stringify(row)).join("\n");
}

test("a Claude Code session becomes an archive: questions, and each reply with its work folded", () => {
  const { readClaudeCodeSession, TOOL_TEXT } = modules["capture/agents/claude-code"];
  const doc = new JSDOM("").window.document;
  const archive = readClaudeCodeSession(session(), doc, "2026-12-20T09:00:00.000Z");
  assert.equal(archive.key, "claude-code:" + S);
  assert.equal(archive.provider, "claude-code");
  assert.deepEqual(archive.conversation, {
    id: S, title: "Revue de app.ts", url: "file:///D:/Projects/site-vitrine",
    createdAt: archive.messages[0].createdAt, updatedAt: archive.conversation.updatedAt, exportedAt: "2026-12-20T09:00:00.000Z",
    project: "site-vitrine", branch: "main"
  });
  assert.deepEqual(archive.messages.map(message => [message.id, message.role]), [["u1", "user"], ["a1", "assistant"], ["u3", "user"], ["c1", "assistant"]]);
  assert.equal(archive.messages[0].text, "/review src/app.ts", "a command, as typed");
  assert.equal(archive.messages[2].text, "Ajoute un test, en français.", "without Claude Code's reminders; the rewound branch left");
  const reply = archive.messages[1];
  assert.equal(reply.model, "claude-opus-5-5");
  assert.equal(reply.text, "Je regarde **app.ts**.\n\n[Read : src/app.ts]\n\n[Bash : Run the tests]\n\n[Edit : src/app.ts]\n\nCorrigé : `a` vaut 2.");
  assert.match(reply.markdown, /^<details><summary>Réflexion<\/summary>\n\nLire le fichier d’abord\.\n\n<\/details>\n\nJe regarde \*\*app\.ts\*\*\./);
  assert.match(reply.markdown, /<details><summary>Bash : Run the tests \(erreur\)<\/summary>\n\n```sh\nnpm test\n```\n\n```\n1 failing\n```\n\n<\/details>/);
  assert.match(reply.markdown, /```diff\nsrc\/app\.ts\n- a = 1\n\+ a = 2\n```/);
  assert.match(reply.markdown, new RegExp("x{" + TOOL_TEXT + "}\\n… \\(500 caractères de plus\\)"), "a long output cut");
  const html = new JSDOM(reply.html).window.document;
  assert.deepEqual([...html.querySelectorAll("details.agent-tool")].map(each => [each.dataset.tool, each.querySelector("summary").textContent, each.classList.contains("failed")]),
    [["Read", "Read src/app.ts", false], ["Bash", "Bash Run the tests (erreur)", true], ["Edit", "Edit src/app.ts", false]]);
  assert.equal(html.querySelector("p strong").textContent, "app.ts", "its words formatted");
  assert.equal(html.querySelector("details.agent-thinking summary").textContent, "Réflexion");
  assert.match(archive.messages[3].html, /agent-compacted[\s\S]*Test ajouté\./, "where the context was compacted");
  assert.equal(readClaudeCodeSession('{"type":"session-owner"}\n', doc), undefined, "nothing to keep");
});

test("prompts cleaned and tools summed up as Claude Code shows them", () => {
  const { cleanPrompt, toolSummary } = modules["capture/agents/claude-code"];
  assert.equal(cleanPrompt("<ide_opened_file>a.ts</ide_opened_file>Corrige ça"), "Corrige ça");
  assert.equal(cleanPrompt("<command-name>/clear</command-name><command-message>clear</command-message><command-args></command-args>"), "/clear");
  assert.equal(cleanPrompt("<local-command-stdout>Done</local-command-stdout>"), "```\nDone\n```");
  assert.equal(toolSummary("AskUserQuestion", { questions: [{ question: "Quel site ?" }] }), "Quel site ?");
  assert.equal(toolSummary("Grep", { pattern: "TODO", path: "src" }), "src");
  assert.equal(toolSummary("TodoWrite", { todos: [] }), "liste de tâches");
  const { isSessionFile } = modules["sync/agent-import"];
  assert.deepEqual(["p/" + S + ".jsonl", S + ".jsonl", "p/" + S + "/subagents/x.jsonl", "p/agent-12.jsonl", "p/notes.txt"].map(isSessionFile), [true, true, false, false, false]);
});

function page(t, { factory = new IDBFactory(), search = "", host } = {}) {
  const window = new JSDOM(readFileSync("src/views/library/library.html"), { url: "https://archivist.test/src/library/library.html" + search, runScripts: "outside-only", pretendToBeVisual: true }).window;
  t.after(() => window.close());
  Object.assign(window, { indexedDB: factory, IDBKeyRange, structuredClone, Blob, TextEncoder, File, Response });
  window.URL.createObjectURL = () => "blob:x";
  window.URL.revokeObjectURL = () => {};
  window.chrome = { runtime: { id: "archivist", getURL: path => "chrome-extension://archivist/" + path, sendMessage: async () => undefined, onMessage: { addListener() {} }, ...(host ? { connect: () => hostPort(host) } : {}) } };
  answerQuestions(window);
  const dialogs = window.HTMLDialogElement.prototype;
  dialogs.showModal = function () { this.open = true; };
  dialogs.close = function () { if (!this.open) return; this.open = false; this.dispatchEvent(new window.Event("close")); };
  window.eval(libraryBundle);
  return { page: window, doc: window.document, factory };
}

const until = async (check, label) => {
  const deadline = Date.now() + 5000;
  while (!(await check())) {
    assert.ok(Date.now() < deadline, typeof label === "function" ? label() : label);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
};

test("« Importer une archive » takes a session in, again once it went on, keeping what was decided about it", async t => {
  const { page: window, doc, factory } = page(t);
  const status = doc.getElementById("status");
  const input = doc.getElementById("import-file");
  assert.match(input.accept, /\.jsonl/);
  const send = async text => {
    status.textContent = "";
    Object.defineProperty(input, "files", { configurable: true, value: [new File([text], S + ".jsonl")] });
    input.dispatchEvent(new window.Event("change"));
    await until(() => status.textContent, "the import said");
    return status.textContent;
  };
  await until(() => doc.getElementById("archives"), "the list");
  assert.equal(await send(session()), "1 archive restaurée.");
  await until(() => doc.querySelector(".archive .title")?.textContent === "Revue de app.ts", "in the list");
  assert.match(doc.querySelector(".archive .provider").textContent, /Claude Code/);
  assert.equal(await send(session()), "Aucune archive à restaurer. 1 archive déjà à jour dans l’extension.", "unchanged: left");
  assert.match(await send("pas une session"), /Échec : .*\.jsonl — aucune question ni réponse/);

  // Its row's « Mettre à jour »: no site to open, and here no program to read the file.
  doc.querySelector(".archive .refresh").click();
  await until(() => /installez la base centrale/.test(doc.querySelector(".archive .refresh-status")?.textContent ?? ""), "no site to open");

  // Decided about it here (a folder, a brin, a new title), then grown in Claude Code: taken again, those kept.
  globalThis.indexedDB = factory;
  const store = modules["data/store"];
  await store.updateArchive("claude-code:" + S, archive => {
    archive.folderId = "site";
    archive.conversation = { ...archive.conversation, providerTitle: archive.conversation.title, title: "Ma revue" };
    archive.brins = [{ id: "b1", messageId: "a1", quote: { exact: "Corrigé", prefix: "", suffix: "" }, markdown: "Corrigé", createdAt: "2026-12-19T12:00:00.000Z", updatedAt: "2026-12-19T12:00:00.000Z" }];
    return true;
  });
  const before = await store.readArchive("claude-code:" + S);
  const grown = session() + "\n" + JSON.stringify(user("u4", "a8", "Merci !")) + "\n" + JSON.stringify(assistant("a9", "u4", "m6", { type: "text", text: "Avec plaisir." }));
  assert.equal(await send(grown), "1 archive restaurée.");
  const after = await store.readArchive("claude-code:" + S);
  assert.equal(after.messages.length, 6);
  assert.equal(after.folderId, "site");
  assert.equal(after.conversation.title, "Ma revue");
  assert.equal(after.conversation.providerTitle, "Revue de app.ts");
  assert.deepEqual(after.brins.map(brin => brin.id), ["b1"]);
  assert.equal(after.createdAt, before.createdAt);
  assert.ok(after.updatedAt > before.updatedAt, "the change reaches the copies");
});

/** The bridge to the central base's program, answered by its own handler. */
function hostPort(root) {
  const listeners = [];
  return {
    onMessage: { addListener: fn => listeners.push(fn) },
    onDisconnect: { addListener() {} },
    postMessage: request => void handle(root, request, join(root, "config.json")).then(
      reply => ({ id: request.id, ...reply }),
      error => ({ id: request.id, error: error.message })
    ).then(reply => setTimeout(() => listeners.forEach(fn => fn(reply)))),
    disconnect() {}
  };
}

/** Claude Code's folder, as it keeps it: a folder per project, subagents' sessions beside. */
function claudeFolder(t) {
  const home = mkdtempSync(join(tmpdir(), "brinfolio-claude-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const previous = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = home;
  t.after(() => { if (previous === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = previous; });
  const projects = claudeProjects();
  const site = join(projects, "D--Projects-site-vitrine");
  const notes = join(projects, "D--Projects-notes");
  mkdirSync(join(site, S, "subagents"), { recursive: true });
  mkdirSync(notes, { recursive: true });
  writeFileSync(join(site, S + ".jsonl"), session());
  writeFileSync(join(site, "agent-1.jsonl"), session());
  writeFileSync(join(site, S, "subagents", "agent-2.jsonl"), session());
  const other = "99999999-2222-3333-4444-555555555555";
  writeFileSync(join(notes, other + ".jsonl"), session().replaceAll(S, other).replaceAll("site-vitrine", "notes"));
  return { home, projects, site: join(site, S + ".jsonl"), notes: join(notes, other + ".jsonl"), other };
}

test("the central base's program lists Claude Code's sessions and reads only them", async t => {
  const folder = claudeFolder(t);
  const { sessions } = await agentSessions();
  assert.deepEqual(sessions.map(session => [session.path, session.cwd]).sort(), [
    ["D--Projects-notes/" + folder.other + ".jsonl", "D:\\Projects\\notes"],
    ["D--Projects-site-vitrine/" + S + ".jsonl", "D:\\Projects\\site-vitrine"]
  ], "subagents' sessions left out; each project's real path");
  const part = await handle(folder.home, { op: "agentRead", path: "D--Projects-site-vitrine/" + S + ".jsonl", offset: 0 });
  assert.equal(Buffer.from(part.data, "base64").toString("utf8"), session());
  for (const path of ["../secret.jsonl", "D--Projects-notes/../../x.jsonl", "D--Projects-notes/notes.txt", join(folder.site)]) {
    await assert.rejects(handle(folder.home, { op: "agentRead", path, offset: 0 }), /Chemin refusé/, path);
  }
});

test("Claude Code connected once in the settings: its sessions archived, then only those that went on", async t => {
  const folder = claudeFolder(t);
  const factory = new IDBFactory();
  const { page: window, doc } = page(t, { factory, search: "?settings", host: folder.home });
  await until(() => doc.querySelector("#agent-settings .agent-on"), "the section");
  const section = doc.getElementById("agent-settings");
  assert.equal(section.querySelector(".agent-found").textContent.split(".")[0], "2 sessions trouvées dans 2 projets");
  assert.ok(section.querySelector(".agent-projects").hidden, "projects shown once on");
  const state = () => doc.querySelector("#agent-settings .agent-state")?.textContent ?? "";

  doc.querySelector("#agent-settings .agent-on").click();
  await until(() => /2 sessions archivées/.test(state()) && !doc.querySelector("#agent-settings .agent-now").hidden, "both taken in");
  globalThis.indexedDB = factory;
  const store = modules.store2;
  assert.deepEqual((await store.listArchives()).map(summary => summary.key).sort(), ["claude-code:" + S, "claude-code:" + folder.other]);
  assert.deepEqual([...doc.querySelectorAll("#agent-settings .agent-project-name")].map(name => name.textContent), ["notes", "site-vitrine"]);

  // Gone on in Claude Code: only that file read again.
  appendFileSync(folder.site, "\n" + JSON.stringify(user("u4", "a8", "Merci !")) + "\n" + JSON.stringify(assistant("a9", "u4", "m6", { type: "text", text: "Avec plaisir." })));
  doc.querySelector("#agent-settings .agent-now").click();
  await until(() => /: 1 session archivée\.$/.test(state()), () => "the grown one only: " + state());
  assert.equal((await store.readArchive("claude-code:" + S)).messages.length, 6);

  // A project no longer followed: its sessions left.
  const notes = [...doc.querySelectorAll("#agent-settings .agent-project")].find(label => label.textContent.startsWith("notes")).querySelector("input");
  notes.click();
  await until(async () => (await store.getSetting("claudeCode"))?.skipped?.length === 1, "set aside");
  appendFileSync(folder.notes, "\n" + JSON.stringify(user("n4", "a8", "Encore ?")));
  doc.querySelector("#agent-settings .agent-now").click();
  await until(() => /rien de nouveau/.test(state()), "not read");

  // « Mettre à jour » on the session reads its file again.
  appendFileSync(folder.site, "\n" + JSON.stringify(user("u5", "a9", "Et la doc ?")) + "\n" + JSON.stringify(assistant("a10", "u5", "m7", { type: "text", text: "Faite." })));
  const list = page(t, { factory, host: folder.home });
  await until(() => list.doc.querySelector(".archive .refresh"), "the list");
  const row = [...list.doc.querySelectorAll(".archive")].find(item => item.querySelector(".title").textContent === "Revue de app.ts" && /site-vitrine|Claude Code/.test(item.textContent) && item.querySelector(".refresh"));
  row.querySelector(".refresh").click();
  await until(async () => (await store.readArchive("claude-code:" + S)).messages.length === 8, "read again");
  void window;
});
