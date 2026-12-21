import assert from "node:assert/strict";
import { before, test } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { JSDOM } from "jsdom";
import { build } from "vite";

const modules = {};
const bundle = async name => {
  const result = await build({
    configFile: false, logLevel: "silent",
    build: { write: false, minify: false, rollupOptions: { input: "src/" + name + ".ts", preserveEntrySignatures: "strict", output: { format: "es", inlineDynamicImports: true } } }
  });
  return result.output.find(entry => entry.type === "chunk").code;
};
before(async () => {
  globalThis.indexedDB = new IDBFactory();
  globalThis.IDBKeyRange = IDBKeyRange;
  for (const name of ["data/brins", "shared/markdown-render", "data/merge", "views/library/brins", "data/store", "views/export/markdown-exporter", "views/export/html-exporter"]) {
    modules[name] = await import("data:text/javascript;base64," + Buffer.from(await bundle(name)).toString("base64"));
  }
});

const message = (id, role, text) => ({ id, index: 0, role, text, markdown: text, html: "<p>" + text + "</p>", sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] });
const archiveOf = (key, messages, extra = {}) => ({
  schemaVersion: "1.0.0", provider: "claude", key, createdAt: "2026-12-18T10:00:00.000Z", updatedAt: "2026-12-18T10:00:00.000Z", revisions: [],
  conversation: { title: "Hébergement", url: "https://claude.ai/chat/" + key.slice(7), exportedAt: "2026-12-18T10:00:00.000Z" },
  messages, sources: [], attachments: [], artifacts: [],
  diagnostics: { status: "complete", provider: "claude", messageCount: messages.length, sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: [] },
  ...extra
});
const brinOf = (id, messageId, exact, extra = {}) => ({
  id, messageId, quote: { exact, prefix: "", suffix: "" }, markdown: exact,
  createdAt: "2026-12-18T11:00:00.000Z", updatedAt: "2026-12-18T11:00:00.000Z", ...extra
});

const reply = "L’offre gratuite limite à 100 Go par mois.\n\nL’offre Pro limite à 1 To par mois.";

test("a quote finds its passage again, whatever the whitespace, and tells repeated words apart", () => {
  const { quoteOf, findQuote } = modules["data/brins"];
  const second = reply.lastIndexOf("limite");
  const quote = quoteOf(reply, second, second + "limite à 1 To".length);
  assert.equal(quote.exact, "limite à 1 To");
  assert.match(quote.prefix, /L’offre Pro $/);
  assert.deepEqual(findQuote(reply, quote), { start: second, end: second + "limite à 1 To".length });

  // « limite à » is in both sentences: the surroundings choose.
  const twice = quoteOf(reply, second, second + "limite à".length);
  assert.equal(findQuote(reply, twice).start, second);
  const first = quoteOf(reply, reply.indexOf("limite"), reply.indexOf("limite") + "limite à".length);
  assert.equal(findQuote(reply, first).start, reply.indexOf("limite"));

  // Taken across the paragraph break, found again in a text laid out otherwise.
  const across = quoteOf(reply, reply.indexOf("mois."), reply.indexOf("Pro") + 3);
  assert.equal(across.exact, "mois. L’offre Pro");
  const relaid = reply.replace("\n\n", "\n   ");
  const found = findQuote(relaid, across);
  assert.equal(relaid.slice(found.start, found.end), "mois.\n   L’offre Pro");
  assert.equal(findQuote(reply, { exact: "absent", prefix: "", suffix: "" }), undefined);
  assert.equal(findQuote(reply, { exact: "  ", prefix: "", suffix: "" }), undefined);
});

test("a brin is located in its message, in another one, in a replaced text, or nowhere", () => {
  const { locateBrin } = modules["data/brins"];
  const archive = archiveOf("claude:1", [message("u1", "user", "Quelle offre ?"), message("a1", "assistant", reply)], {
    revisions: [{ messageId: "a0", role: "assistant", text: "Ancienne réponse : tout est gratuit.", markdown: "", replacedAt: "2026-12-18T12:00:00.000Z", reason: "edited" }]
  });
  assert.equal(locateBrin(brinOf("b1", "a1", "100 Go"), archive).status, "found");
  const moved = locateBrin(brinOf("b2", "assistant-2", "100 Go"), archive);
  assert.deepEqual([moved.status, moved.messageId], ["moved", "a1"]);
  const changed = locateBrin(brinOf("b3", "a0", "tout est gratuit"), archive);
  assert.equal(changed.status, "changed");
  assert.equal(changed.revision.text, "Ancienne réponse : tout est gratuit.");
  assert.deepEqual(locateBrin(brinOf("b4", "u1", "100 Go par an"), archive), { status: "changed" });
  assert.deepEqual(locateBrin(brinOf("b5", "zz", "introuvable"), archive), { status: "missing" });
});

test("new brins are cleaned, edited and deleted as tombstones", () => {
  const { newBrin, editedBrin, brinTombstone, liveBrins } = modules["data/brins"];
  assert.throws(() => newBrin({ messageId: "a1", quote: { exact: "  ", prefix: "", suffix: "" }, markdown: "" }), /Sélectionnez/);
  const brin = newBrin({ messageId: "a1", quote: { exact: " 100\n Go ", prefix: "à ", suffix: " par" }, markdown: "", note: "  ", labels: ["#contrainte", "Contrainte", " à  revoir "] }, Date.parse("2026-12-18T11:00:00Z"));
  assert.equal(brin.quote.exact, "100 Go");
  assert.equal(brin.markdown, "100 Go", "the quote stands for a missing copy");
  assert.equal(brin.note, undefined);
  assert.deepEqual(brin.labels, ["contrainte", "à revoir"]);

  const noted = editedBrin(brin, { note: " Assez pour nous " }, Date.parse("2026-12-18T10:00:00Z"));
  assert.equal(noted.note, "Assez pour nous");
  assert.ok(noted.updatedAt > brin.updatedAt, "an edit is later than the brin, whatever the clock says");
  assert.equal(editedBrin(noted, { labels: [] }).labels, undefined);

  const gone = brinTombstone(noted);
  assert.equal(gone.deleted, true);
  assert.equal(gone.markdown + gone.quote.exact + (gone.note ?? ""), "", "nothing of its text remains");
  assert.deepEqual(liveBrins({ brins: [gone, brin] }).map(each => each.id), [brin.id]);
});

test("two lists of brins merge one by one, deletions included", () => {
  const { mergeBrins } = modules["data/brins"];
  const a = brinOf("a", "a1", "100 Go");
  const b = brinOf("b", "a1", "1 To");
  const aNoted = { ...a, note: "assez", updatedAt: "2026-12-18T12:00:00.000Z" };
  const aGone = { ...a, deleted: true, updatedAt: "2026-12-18T11:00:00.000Z" };
  assert.equal(mergeBrins(undefined, []), undefined);
  assert.deepEqual(mergeBrins([a], [b]).map(each => each.id), ["a", "b"], "each side keeps what the other lacks");
  assert.deepEqual(mergeBrins([aNoted], [a]), [aNoted], "the later change wins");
  assert.deepEqual(mergeBrins([a], [aNoted]), [aNoted]);
  assert.deepEqual(mergeBrins([a], [aGone]), [aGone], "a deletion wins a tie");
  assert.deepEqual(mergeBrins([aGone], [aNoted]), [aNoted], "a change made after the deletion was seen brings it back");
});

test("brins read from a file keep only what is well formed", () => {
  const { parseBrins } = modules["data/brins"];
  assert.equal(parseBrins("nope"), undefined);
  assert.equal(parseBrins([]), undefined);
  const parsed = parseBrins([
    brinOf("ok", "a1", "100 Go", { labels: ["x", 3, "X"], note: 5 }),
    brinOf("../bad", "a1", "100 Go"),
    brinOf("notime", "a1", "100 Go", { updatedAt: "hier" }),
    brinOf("empty", "a1", "   "),
    { ...brinOf("gone", "a1", "secret"), note: "secret", deleted: true },
    null
  ]);
  assert.deepEqual(parsed.map(each => each.id), ["ok", "gone"]);
  assert.deepEqual(parsed[0].labels, ["x"]);
  assert.equal(parsed[0].note, undefined);
  assert.equal(JSON.stringify(parsed[1]).includes("secret"), false);
});

test("a capture keeps the brins of the archive, and another stored version brings its own", () => {
  const { mergeArchive } = modules["data/merge"];
  const messages = [message("u1", "user", "Quelle offre ?"), message("a1", "assistant", reply)];
  const stored = archiveOf("claude:2", messages, { brins: [brinOf("a", "a1", "100 Go")] });
  const capture = archiveOf("claude:2", [...messages, message("u2", "user", "Et la Pro ?")]);
  delete capture.key;
  const merged = mergeArchive(stored, capture, "claude:2", "2026-12-18T13:00:00.000Z", true);
  assert.deepEqual(merged.archive.brins.map(each => each.id), ["a"]);
  assert.equal(merged.archive.messages.length, 3);

  const other = archiveOf("claude:2", messages, { brins: [brinOf("b", "a1", "1 To")] });
  const synced = mergeArchive(structuredClone(stored), other, "claude:2", "2026-12-18T13:00:00.000Z", false, false);
  assert.deepEqual(synced.archive.brins.map(each => each.id), ["a", "b"]);
  assert.equal(mergeArchive(undefined, capture, "claude:2", "2026-12-18T13:00:00.000Z", true).archive.brins, undefined);
});

test("brins are kept, edited and deleted in the library, and no rewrite of the archive loses them", async () => {
  const { keepBrin, editBrin, deleteBrin, listBrins } = modules["views/library/brins"];
  const { saveArchive, readArchive } = modules["data/store"];
  const key = "claude:3";
  const before = archiveOf(key, [message("u1", "user", "Quelle offre ?"), message("a1", "assistant", reply)]);
  await saveArchive(structuredClone(before));

  await assert.rejects(keepBrin(key, { messageId: "zz", quote: { exact: "100 Go", prefix: "", suffix: "" }, markdown: "" }), /plus dans l’archive/);
  assert.equal(await keepBrin("claude:none", { messageId: "a1", quote: { exact: "100 Go", prefix: "", suffix: "" }, markdown: "" }), undefined);
  const { brin, summary } = await keepBrin(key, { messageId: "a1", quote: { exact: "100 Go", prefix: "à ", suffix: " par" }, markdown: "100 Go", labels: ["contrainte"] });
  assert.ok(summary.updatedAt > before.updatedAt, "the archive changed: the sync will carry the brin");
  assert.deepEqual([summary.brinCount, summary.brinLabels], [1, ["contrainte"]], "the list knows its brins without reading the archive");

  // A reply of the relay, built from the archive as it was before the brin: the brin stays.
  await saveArchive({ ...structuredClone(before), messages: [...before.messages, message("u2", "user", "Et la Pro ?")], updatedAt: "2026-12-18T14:00:00.000Z" });
  assert.equal((await readArchive(key)).messages.length, 3);
  assert.deepEqual((await listBrins(key)).map(each => each.id), [brin.id]);

  const edited = await editBrin(key, brin.id, { note: "Assez pour nous" });
  assert.equal(edited.note, "Assez pour nous");
  assert.deepEqual(edited.labels, ["contrainte"], "labels left as they were");
  assert.equal(await editBrin(key, brin.id, { note: "Assez pour nous" }), undefined, "nothing to change");

  assert.equal(await deleteBrin(key, brin.id), true);
  assert.equal(await deleteBrin(key, brin.id), false);
  assert.deepEqual(await listBrins(key), []);
  // A version still holding the brin, older than its deletion, does not bring it back.
  await saveArchive({ ...structuredClone(before), brins: [brin], updatedAt: "2026-12-18T15:00:00.000Z" });
  const stored = await readArchive(key);
  assert.equal(stored.brins.length, 1);
  assert.equal(stored.brins[0].deleted, true);
  assert.deepEqual(await listBrins(key), []);
});

test("a brin's copy is formatted again from its Markdown, without letting markup in", () => {
  const { renderMarkdown } = modules["shared/markdown-render"];
  const doc = new JSDOM("").window.document;
  const html = markdown => {
    const box = doc.createElement("div");
    box.append(renderMarkdown(markdown, doc));
    return box.innerHTML;
  };
  assert.equal(html("**Un cerveau en plein chantier :** À l’adolescence, le _système_ `limbique`"),
    "<p><strong>Un cerveau en plein chantier :</strong> À l’adolescence, le <em>système</em> <code>limbique</code></p>");
  assert.equal(html("- un\n- **deux**\n\n1. premier\n2. second"), "<ul><li>un</li><li><strong>deux</strong></li></ul><ol><li>premier</li><li>second</li></ol>");
  assert.equal(html("# Titre\nligne un\nligne deux"), "<h3>Titre</h3><p>ligne un<br>ligne deux</p>");
  assert.equal(html("```js\nconst a = 1 < 2;\n```"), '<pre><code data-language="js">const a = 1 &lt; 2;</code></pre>');
  assert.equal(html("| A | B |\n| --- | --- |\n| 1 | **2** |"), "<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td><strong>2</strong></td></tr></tbody></table>");
  assert.equal(html("> cité"), "<blockquote><p>cité</p></blockquote>");
  assert.equal(html("[site](https://exemple.fr) et [piège](javascript:alert(1)) ![schéma](blob:x)"),
    '<p><a href="https://exemple.fr" target="_blank" rel="noopener noreferrer">site</a> et piège [image : schéma]</p>');
  assert.equal(html("[Lyon](https://fr.wikipedia.org/wiki/Lyon_(ville)) !"), '<p><a href="https://fr.wikipedia.org/wiki/Lyon_(ville)" target="_blank" rel="noopener noreferrer">Lyon</a> !</p>');
  assert.equal(html("snake_case_name et 2 * 3 * 4 \\*pas italique\\*"), "<p>snake_case_name et 2 * 3 * 4 *pas italique*</p>");
  assert.equal(html("<img src=x onerror=alert(1)> **gras non fermé"), "<p>&lt;img src=x onerror=alert(1)&gt; **gras non fermé</p>");
});

test("a whole answer keeps its headings, its rules and its nested lists", () => {
  const { renderMarkdown, WHOLE } = modules["shared/markdown-render"];
  const doc = new JSDOM("").window.document;
  const html = (markdown, options) => {
    const box = doc.createElement("div");
    box.append(renderMarkdown(markdown, doc, options));
    return box.innerHTML;
  };
  const answer = [
    "Voici un plan :",
    "",
    "---",
    "",
    "### 1. Définir votre vision",
    "- **Objectif** : clarifier",
    "  - pour l’équipe",
    "  - pour les clients",
    "- **Mesure**",
    "",
    "***",
    "",
    "1. premier",
    "",
    "2. second",
    "   suite du second",
    "",
    "   - détail",
    "3) autre genre ? non, même liste"
  ].join("\n");
  assert.equal(html(answer, WHOLE),
    "<p>Voici un plan :</p><hr><h3>1. Définir votre vision</h3>" +
    "<ul><li><strong>Objectif</strong> : clarifier<ul><li>pour l’équipe</li><li>pour les clients</li></ul></li><li><strong>Mesure</strong></li></ul>" +
    "<hr>" +
    "<ol><li>premier</li><li><p>second<br>suite du second</p><ul><li>détail</li></ul></li><li>autre genre ? non, même liste</li></ol>");
  assert.equal(html("## Titre ##", WHOLE), "<h2>Titre</h2>");
  assert.equal(html("## Titre"), "<h4>Titre</h4>", "a brin's copy keeps its headings smaller");
  assert.equal(html("texte\n---\nsuite"), "<p>texte</p><hr><p>suite</p>");
  assert.equal(html("3. trois\n4. quatre"), '<ol start="3"><li>trois</li><li>quatre</li></ol>');
  assert.equal(html("* * *\n- a\n\tb"), "<hr><ul><li>a<br>b</li></ul>");
});

test("the exports list the brins after the messages, in the thread's order", () => {
  const { exportMarkdown } = modules["views/export/markdown-exporter"];
  const { exportHtml } = modules["views/export/html-exporter"];
  const brin = (id, messageId, exact, createdAt, extra = {}) => ({ id, messageId, quote: { exact, prefix: "", suffix: "" }, markdown: exact, createdAt, updatedAt: createdAt, ...extra });
  const archive = archiveOf("claude:host", [
    message("u1", "user", "Quelle offre <choisir> ?"),
    message("a1", "assistant", "L’offre gratuite limite à 100 Go par mois. L’offre Pro à 1 To.")
  ], { brins: [
    brin("b1", "a1", "1 To", "2026-12-18T11:00:00.000Z", { labels: ["idée"] }),
    brin("b2", "a1", "100 Go par mois", "2026-12-18T12:00:00.000Z", { labels: ["contrainte", "à revoir"], note: "Assez pour <nous>" }),
    brin("b3", "u1", "<choisir>", "2026-12-18T13:00:00.000Z"),
    brin("b4", "a1", "1 Po par jour", "2026-12-18T14:00:00.000Z"),
    { ...brin("b5", "a1", "L’offre Pro", "2026-12-18T15:00:00.000Z"), deleted: true }
  ] });
  const markdown = exportMarkdown(archive);
  const section = markdown.slice(markdown.indexOf("## Brins"));
  assert.ok(markdown.indexOf("## Brins") > markdown.lastIndexOf("### "), "after the messages");
  assert.equal(section,
    "## Brins\n\n> <choisir>\n\n— Message 1 · retenu le 2026-12-18\n\n" +
    "> 100 Go par mois\n\n**Note :** Assez pour <nous>\n\n— Message 2 · #contrainte #à revoir · retenu le 2026-12-18\n\n" +
    "> 1 To\n\n— Message 2 · #idée · retenu le 2026-12-18\n\n" +
    "> 1 Po par jour\n\n— retenu le 2026-12-18 · le passage a changé depuis\n\n");
  assert.equal(exportMarkdown(archiveOf("claude:plain", [message("u1", "user", "Bonjour")])).includes("## Brins"), false);

  const html = exportHtml(archive);
  const doc = new JSDOM(html).window.document;
  const items = [...doc.querySelectorAll(".brins-export li")];
  assert.equal(doc.querySelector(".brins-export summary").textContent, "Brins (4)");
  assert.deepEqual(items.map(item => item.querySelector("blockquote").textContent), ["<choisir>", "100 Go par mois", "1 To", "1 Po par jour"], "escaped, in order");
  assert.equal(items[1].querySelector(".brin-note").textContent, "Assez pour <nous>");
  assert.equal(items[1].querySelector(".brin-meta a").getAttribute("href"), "#a1");
  assert.deepEqual([...items[1].querySelectorAll(".brin-label")].map(label => label.textContent), ["contrainte", "à revoir"]);
  assert.match(items[3].querySelector(".brin-meta").textContent, /le passage a changé depuis/);
  assert.equal(items[3].querySelector("a"), null);
  assert.ok(html.indexOf('<details class="brins-export"') > html.indexOf('id="a1"'), "after the messages");
});
