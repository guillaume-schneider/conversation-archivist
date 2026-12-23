import assert from "node:assert/strict";
import { before, test } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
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
  for (const name of ["data/memory", "data/store", "data/merge", "data/fils"]) {
    modules[name] = await import("data:text/javascript;base64," + Buffer.from(await bundle(name)).toString("base64"));
  }
});

const at = "2026-12-22T10:00:00.000Z";
/** A conversation of `count` exchanges, each question and answer about `size` characters. */
const lineOf = (count, size = 700) => Array.from({ length: count * 2 }, (_, index) => ({
  id: "m" + (index + 1), role: index % 2 ? "assistant" : "user",
  content: (index % 2 ? "Réponse " : "Question ") + (index + 1) + " " + "x".repeat(size)
}));

test("a conversation that fits goes whole, as before", () => {
  const { planSend } = modules["data/memory"];
  const line = lineOf(3);
  const plan = planSend({ line, question: "Et ensuite ?", budget: 100_000 });
  assert.equal(plan.cut, 0);
  assert.equal(plan.uncovered, 0);
  assert.equal(plan.memoryText, "");
  assert.deepEqual(plan.history, line.map(({ role, content }) => ({ role, content })));
});

test("too long: the last exchanges go whole, the memory and the knowledge before them, each under its name, and the cut is to be asked", () => {
  const { planSend, newItem } = modules["data/memory"];
  const line = lineOf(20);
  const memory = { items: [newItem({ kind: "contrainte", text: "Budget de 5 000 €" })], proposals: [], updatedAt: at };
  const brins = [{ id: "b1", messageId: "m2", quote: { exact: "Réponse 2", prefix: "", suffix: "" }, markdown: "Réponse 2, retenue", createdAt: at, updatedAt: at }];
  const plan = planSend({ line, question: "Et ensuite ?", memory, brins, fils: ["Le client paie en deux fois"], budget: 2_000 });
  assert.ok(plan.fits);
  assert.ok(plan.cut > 0 && plan.kept > 0);
  assert.equal(plan.kept % 2, 0, "whole exchanges only");
  assert.equal(plan.uncovered, plan.cut);
  assert.ok(plan.tokens <= 2_000);
  // The memory, what a machine understood; then the knowledge, what the person holds as established.
  assert.deepEqual(plan.history.slice(0, 2).map(each => each.role), ["system", "system"]);
  assert.equal(plan.history[0].content, plan.memoryText);
  assert.match(plan.memoryText, /^\[Brinfolio · mémoire de cette conversation\]/);
  assert.match(plan.memoryText, /Contrainte : Budget de 5 000 €/);
  assert.doesNotMatch(plan.memoryText, /Réponse 2, retenue|deux fois/, "no brin, no fil in the memory");
  assert.equal(plan.history[1].content, plan.knowledgeText);
  assert.match(plan.knowledgeText, /^\[Brinfolio · connaissance de la personne\]/);
  assert.match(plan.knowledgeText, /\(message 2\) Réponse 2, retenue/);
  assert.match(plan.knowledgeText, /- Le client paie en deux fois/);
  assert.doesNotMatch(plan.knowledgeText, /Budget de 5 000/);
  assert.equal(plan.history[2].content, line[plan.cut].content);
  assert.equal(plan.history.at(-1).content, line.at(-1).content);
});

test("what the memory covers is left out without asking", () => {
  const { planSend } = modules["data/memory"];
  const line = lineOf(20);
  const memory = { items: [], proposals: [], distilledUpTo: "m36", updatedAt: at };
  const plan = planSend({ line, question: "Et ensuite ?", memory, budget: 2_000 });
  assert.ok(plan.cut > 0 && plan.cut <= 36, String(plan.cut));
  assert.equal(plan.uncovered, 0);
});

test("a question that names an old passage gets it back word for word", () => {
  const { planSend } = modules["data/memory"];
  const line = lineOf(20);
  line[2].content = "Le serveur Hetzner coûte 40 euros par mois avec sauvegardes.";
  const plan = planSend({ line, question: "Combien coûtait le serveur Hetzner par mois ?", budget: 2_000 });
  assert.equal(plan.recalled.length, 1);
  assert.equal(plan.recalled[0].number, 3);
  assert.match(plan.recalledText, /^\[Brinfolio · passages rappelés\]/);
  assert.match(plan.recalledText, /\(message 3\) Le serveur Hetzner coûte 40 euros/);
  assert.equal(plan.memoryText, "", "a passage recalled is not the memory");
  assert.equal(plan.history[0].content, plan.recalledText);
});

test("nothing fits: the plan says so", () => {
  const { planSend } = modules["data/memory"];
  const plan = planSend({ line: lineOf(2), question: "y".repeat(10_000), budget: 1_000 });
  assert.equal(plan.fits, false);
});

test("budget: the moteur's size, less room for the answer", () => {
  const { contextSize, sendBudget } = modules["data/memory"];
  assert.equal(contextSize({ kind: "openai" }, true), 8_192);
  assert.equal(contextSize({ kind: "anthropic" }, false), 200_000);
  assert.equal(contextSize({ kind: "openai", contextTokens: 32_000 }, true), 32_000);
  assert.equal(sendBudget(8_192), 6_144);
  assert.equal(sendBudget(200_000), 191_808);
});

test("a pass: operations stand on their passages and their check, then apply without asking; a statement already there is not added twice", () => {
  const { parsePass, verifyRequest, parseVerdicts, applyPass, undoPass, newItem, liveItems, covers } = modules["data/memory"];
  const line = [
    { id: "a", role: "user", content: "Mon budget est de 5 000 €." },
    { id: "b", role: "assistant", content: "Entendu." },
    { id: "c", role: "user", content: "Finalement, le budget passe à **8 000 €**." }
  ];
  const old = newItem({ kind: "contrainte", text: "Budget de 5 000 €", sources: ["a"], by: "engine" });
  assert.equal(old.pinned, undefined, "read by the machine: a pass may change it");
  const memory = { items: [old], proposals: [], updatedAt: at };
  const scope = { line, from: 0, memory, crowded: false };
  const reply = `
<operation op="ajouter" nature="contrainte">
<texte>Budget de 5 000 €</texte>
<citation message="1">Mon budget est de 5 000 €</citation>
</operation>
<operation op="reviser" nature="contrainte" element="E1">
<texte>Budget de 8 000 €</texte>
<raison>Corrigé au message 3.</raison>
<citation message="3">le budget passe à 8 000 €</citation>
</operation>
<operation op="ajouter" nature="question">
<texte>Quel hébergeur ?</texte>
<citation message="2">Je propose Hetzner.</citation>
</operation>
<operation op="invalider" element="E9"><raison>x</raison><citation message="2">Entendu.</citation></operation>`;
  const { ops, unfound } = parsePass(reply, scope, "Qwen");
  assert.equal(unfound, 2, "a passage not found word for word; an item that does not exist");
  assert.deepEqual(ops.map(op => op.op), ["add", "revise"]);
  assert.equal(ops[1].target, old.id);

  // The check reads each statement with its passages; only a faithful one stands.
  const check = verifyRequest(ops, scope);
  assert.match(check, /V2 : Budget de 8 000 €\n  Passage \(message 3\)/);
  assert.deepEqual(parseVerdicts("V1 : FIDELE\nV2 : **FIDÈLE**", 2), [true, true]);
  assert.deepEqual(parseVerdicts("V2 : DEFORME\nV1 : NON SOUTENU", 2), [false, false]);
  assert.deepEqual(parseVerdicts("V1 : FIDELE", 2), [true, false], "one not judged is not kept");

  const order = line.map(message => message.id);
  const pass = applyPass(memory, ops, { engine: "Qwen", span: [1, 3], upTo: "c", order, unfound, refused: 0 });
  const added = memory.items.find(item => item.text === "Budget de 8 000 €");
  assert.equal(old.state, "replaced");
  assert.equal(old.replacedBy, added.id);
  assert.equal(added.by, "engine");
  assert.deepEqual(added.sources, ["c"]);
  assert.equal(pass.duplicates, 1, "already there: not added twice");
  assert.deepEqual(pass.changes.map(change => change.op), ["revise"]);
  assert.equal(memory.proposals.length, 0, "nothing waits for the person");
  assert.equal(covers(memory, line), 3, "the memory covers the tranche read");
  assert.equal(memory.passes.length, 1);

  // Undone: the memory is as it was, and covers as much as before.
  undoPass(memory, pass.id);
  assert.deepEqual(liveItems(memory).map(item => [item.text, item.state]), [["Budget de 5 000 €", "active"]]);
  assert.equal(covers(memory, line), 0);
  assert.equal(memory.passes[0].undone, true);
  assert.equal(undoPass(memory, pass.id), undefined, "once");
});

test("a note of the person's is pinned: no pass changes it, a contradiction waits for them, once", () => {
  const { parsePass, applyPass, acceptProposal, refuseProposal, newItem, parseMemory, memoryRequest } = modules["data/memory"];
  const line = lineOf(3, 20);
  line[4].content = "Finalement, le budget passe à 8 000 €.";
  const note = newItem({ kind: "contrainte", text: "Budget de 5 000 €" });
  assert.equal(note.pinned, true, "written by the person");
  const memory = { items: [note], proposals: [], updatedAt: at };
  const scope = { line, from: 0, memory, crowded: false };
  assert.match(memoryRequest(scope), /E1 \(Contrainte, épinglé\) : Budget de 5 000 €/);
  const reply = `<operation op="preciser" element="E1"><texte>Budget de 5 000 € TTC</texte><citation message="5">le budget passe</citation></operation>
<operation op="reviser" element="E1"><texte>Budget de 8 000 €</texte><raison>Corrigé.</raison><citation message="5">le budget passe à 8 000 €</citation></operation>`;
  const { ops } = parsePass(reply, scope, "Qwen");
  const order = line.map(message => message.id);
  const meta = { engine: "Qwen", span: [1, 6], upTo: "m6", order, unfound: 0, refused: 0 };
  const pass = applyPass(memory, ops, meta);
  assert.deepEqual(pass.changes, [], "the note is as the person wrote it");
  assert.equal(note.text, "Budget de 5 000 €");
  assert.equal(note.state, "active");
  assert.equal(memory.proposals.length, 1);
  const [proposal] = memory.proposals;
  assert.equal(proposal.contradicts, true);
  assert.equal(proposal.op, "update");
  assert.equal(proposal.target, note.id);
  applyPass(memory, parsePass(reply, { ...scope, memory }, "Qwen").ops, meta);
  assert.equal(memory.proposals.length, 1, "the same contradiction is not asked twice");

  // Replaced by the person's choice: what replaces the note is theirs too.
  acceptProposal(memory, proposal.id, order);
  const replacing = memory.items.find(item => item.text === "Budget de 8 000 €");
  assert.equal(note.state, "replaced");
  assert.equal(replacing.pinned, true);
  // Kept: the note stays, and the contradiction is not made again.
  const other = { items: [newItem({ kind: "contrainte", text: "Budget de 5 000 €" })], proposals: [], updatedAt: at };
  applyPass(other, parsePass(reply, { ...scope, memory: other }, "Qwen").ops, meta);
  refuseProposal(other, other.proposals[0].id);
  applyPass(other, parsePass(reply, { ...scope, memory: other }, "Qwen").ops, meta);
  assert.equal(other.proposals.length, 1);
  assert.equal(other.items[0].state, "active");

  // An earlier memory: what the person wrote is pinned; proposals other than a contradiction or « Séparer » are gone.
  const read = parseMemory({ updatedAt: at,
    items: [{ id: "i1", kind: "fait", text: "À la main", state: "active", sources: [], by: "person", createdAt: at, updatedAt: at },
      { id: "i2", kind: "fait", text: "Lu", state: "active", sources: [], by: "engine", createdAt: at, updatedAt: at }],
    proposals: [{ id: "p1", op: "distill", reason: "r", quotes: [], text: "t", state: "open", createdAt: at, updatedAt: at },
      { id: "p2", op: "update", target: "i1", contradicts: true, reason: "r", quotes: [], text: "t", state: "open", createdAt: at, updatedAt: at },
      { id: "p3", op: "split", reason: "r", quotes: [], state: "refused", createdAt: at, updatedAt: at }] });
  assert.deepEqual(read.items.map(item => !!item.pinned), [true, false]);
  assert.deepEqual(read.proposals.map(each => each.id), ["p2", "p3"]);
  // Stored before pins, read as it is: written by the person, pinned all the same.
  const stored = { items: [{ id: "i9", kind: "contrainte", text: "Budget de 5 000 €", state: "active", sources: [], by: "person", createdAt: at, updatedAt: at }], proposals: [], updatedAt: at };
  applyPass(stored, parsePass(reply, { ...scope, memory: stored }, "Qwen").ops, meta);
  assert.equal(stored.items[0].state, "active");
  assert.equal(stored.proposals.length, 1);
});

test("« Où on en est », « porté par » and « piste écartée »: read from a pass, checked, sent, undone", () => {
  const { parsePass, verifyRequest, applyPass, undoPass, planSend, parseMemory, mergeMemory, memoryRequest, memoryDigest } = modules["data/memory"];
  const line = [
    { id: "a", role: "user", content: "Où héberger le site ?" },
    { id: "b", role: "assistant", content: "Je propose Hetzner, ou OVH." },
    { id: "c", role: "user", content: "OVH, non : trop cher. On part sur Hetzner." },
    { id: "d", role: "assistant", content: "Entendu, Hetzner." }
  ];
  const order = line.map(message => message.id);
  const memory = { items: [], proposals: [], updatedAt: at };
  const first = parsePass(`<operation op="ajouter" nature="decision" porte="IA"><texte>Héberger chez Hetzner</texte><citation message="2">Je propose Hetzner</citation></operation>
<ou-on-en-est>
<ligne messages="1, 2">On cherche un hébergeur ; une IA propose Hetzner.</ligne>
<ligne messages="9">Hors de ce qui a été lu.</ligne>
</ou-on-en-est>`, { line, from: 0, to: 2, memory, crowded: false });
  assert.equal(first.ops[0].holder, "ai");
  assert.deepEqual(first.now, [{ text: "On cherche un hébergeur ; une IA propose Hetzner.", sources: ["a", "b"] }], "a line on messages not read is dropped");
  assert.match(verifyRequest(first.ops, { line, from: 0, to: 2, memory, crowded: false }), /V1 : Une IA propose, sans que ce soit décidé : Héberger chez Hetzner/);
  const one = applyPass(memory, first.ops, { engine: "Qwen", span: [1, 2], upTo: "b", order, unfound: 0, refused: 0, now: first.now });
  assert.equal(memory.items[0].holder, "ai");
  assert.equal(memory.now.pass, one.id);
  const request = memoryRequest({ line, from: 2, to: 4, memory, crowded: false });
  assert.match(request, /E1 \(Décision, proposé par l’IA, non décidé\) : Héberger chez Hetzner/);
  assert.match(request, /État présent, à réécrire :\n- On cherche un hébergeur ; une IA propose Hetzner\. \(messages 1, 2\)/);
  assert.match(request, /porte="personne\|ia\|decide"/);

  // The person chooses: the AI's proposal is decided; OVH set aside, with why; the state rewritten.
  const second = parsePass(`<operation op="preciser" element="E1" porte="decide"><texte>Héberger chez Hetzner</texte><citation message="3">On part sur Hetzner.</citation></operation>
<operation op="ajouter" nature="ecartee" porte="personne"><texte>OVH écarté : trop cher</texte><citation message="3">OVH, non : trop cher.</citation></operation>
<ou-on-en-est><ligne messages="3">Hetzner est choisi ; OVH écarté pour son prix.</ligne></ou-on-en-est>`, { line, from: 2, to: 4, memory, crowded: false });
  const two = applyPass(memory, second.ops, { engine: "Qwen", span: [3, 4], upTo: "d", order, unfound: 0, refused: 0, now: second.now });
  assert.deepEqual(memory.items.map(item => [item.kind, item.holder, item.text]), [["decision", "decided", "Héberger chez Hetzner"], ["ecartee", "person", "OVH écarté : trop cher"]]);
  assert.deepEqual(memory.now.lines.map(each => each.text), ["Hetzner est choisi ; OVH écarté pour son prix."]);
  assert.deepEqual(two.nowBefore.lines.map(each => each.text), ["On cherche un hébergeur ; une IA propose Hetzner."]);

  // Sent: the state first, then the items with who holds them.
  const plan = planSend({ line: [...line, ...lineOf(30, 400)], question: "Et ensuite ?", memory, budget: 3_000 });
  assert.match(plan.memoryText, /Où on en est :\n- Hetzner est choisi ; OVH écarté pour son prix\.\n\nÉléments :\n- Décision \(décidé\) : Héberger chez Hetzner\n- Piste écartée \(dit par la personne\) : OVH écarté : trop cher/);
  assert.match(memoryDigest(memory), /^Où on en est :/);
  // Kept as read, and the later state wins a merge.
  const read = parseMemory(JSON.parse(JSON.stringify(memory)));
  assert.deepEqual(read.now, memory.now);
  assert.equal(read.items[1].holder, "person");
  assert.equal(read.passes[1].wroteNow, true);
  const older = { ...read, now: { lines: [{ text: "Ancien", sources: [] }], updatedAt: "2026-01-01T00:00:00.000Z" }, updatedAt: "2030-01-01T00:00:00.000Z" };
  assert.deepEqual(mergeMemory(older, read).now, memory.now);

  // Undone: the decision is the AI's proposal again, the earlier state comes back.
  undoPass(memory, two.id);
  assert.equal(memory.items[0].holder, "ai");
  assert.deepEqual(memory.now.lines.map(each => each.text), ["On cherche un hébergeur ; une IA propose Hetzner."]);
  undoPass(memory, one.id);
  assert.equal(memory.now, undefined);
});

test("a pass fits what its moteur reads, however large the memory: items chosen, tranches cut between exchanges, the thread counted", () => {
  const { memoryRequest, passRooms, reviewTranches, tokensOf, passItems, parsePass, newItem } = modules["data/memory"];
  // Exchanges of a question and four answers; long messages; a memory of 120 items.
  const line = Array.from({ length: 60 }, (_, index) => ({ id: "m" + (index + 1), role: index % 5 ? "assistant" : "user",
    content: (index % 5 ? "Réponse " : "Question ") + (index + 1) + " " + "mot ".repeat(index === 4 ? 2_000 : 150) }));
  const items = Array.from({ length: 120 }, (_, index) => ({ ...newItem({ kind: index === 7 ? "decision" : "fait", text: "Élément " + index + " " + "détail ".repeat(12), by: "engine" }), createdAt: at }));
  items[50].text = "Le serveur Hetzner coûte 40 euros";
  line[21].content = "Question 22 : le serveur Hetzner tient-il la charge ?";
  const memory = { items, proposals: [], updatedAt: at };
  const budget = 6_144;
  const bare = tokensOf(memoryRequest({ line: [], from: 0, to: 0, crowded: false }));
  const { itemRoom, room } = passRooms(budget, bare);
  const cut = reviewTranches(line, 0, room);
  assert.ok(cut.length > 3);
  assert.ok(cut.every(each => line[each.from].role === "user"), "cut between exchanges: " + JSON.stringify(cut));
  for (const { from, to } of cut) {
    const sent = tokensOf(memoryRequest({ line, from, to, crowded: false, memory, itemRoom }));
    assert.ok(sent <= budget - 300, "tranche " + (from + 1) + "–" + to + " : " + sent + " tokens");
  }
  // Shown: the items that frame the rest and those of the tranche, numbered among themselves.
  const scope = { line, from: 20, to: 25, crowded: false, memory, itemRoom };
  const shown = passItems(scope);
  assert.ok(shown.length < 120 && shown.length > 10);
  assert.ok(shown.includes(items[7]) && shown.includes(items[50]));
  const request = memoryRequest(scope);
  assert.match(request, new RegExp("Éléments actifs de la mémoire \\(les " + shown.length + " plus utiles ici, sur 120\\)"));
  const e = shown.indexOf(items[50]) + 1;
  const { ops } = parsePass(`<operation op="invalider" element="E${e}"><raison>x</raison><citation message="22">le serveur Hetzner tient-il la charge</citation></operation>`, scope);
  assert.equal(ops[0].target, items[50].id, "E${n} names an item as shown");
  // A long message before the tranche is cut as it is shown, and what is not shown cannot be quoted.
  const after = memoryRequest({ line, from: 6, to: 10, crowded: false });
  assert.match(after, /<message n="5"[^>]*>\nRéponse 5 (mot ){100,}[^<]*\[…\]\n<\/message>/);
  assert.equal(parsePass(`<operation op="ajouter" nature="fait"><texte>T</texte><citation message="5">${"mot ".repeat(1_900).trim()}</citation></operation>`, { line, from: 6, to: 10, crowded: false }).ops.length, 0);
});

test("too many items: read again alone, merged or set aside when the check finds it faithful, undone as a pass", () => {
  const { needsConsolidation, consolidationItems, consolidationRequest, parseConsolidation, verifyConsolidation, applyConsolidation, undoPass, newItem, liveItems, CONSOLIDATE_AT } = modules["data/memory"];
  const items = Array.from({ length: CONSOLIDATE_AT + 1 }, (_, index) => newItem({ kind: "fait", text: "Fait numéro " + index, by: "engine", holder: "ai" }));
  const note = newItem({ kind: "decision", text: "Ma note" });
  const memory = { items: [...items, note], proposals: [], distilledUpTo: "m9", updatedAt: at };
  assert.equal(needsConsolidation(memory), true);
  assert.equal(needsConsolidation({ ...memory, items: items.slice(1) }), false, "pinned items do not count");
  const shown = consolidationItems(memory);
  assert.equal(shown.includes(note), false, "a pinned item is never merged");
  assert.match(consolidationRequest(shown), /E1 \(Fait établi, proposé par l’IA, non décidé\) : Fait numéro 0/);
  const ops = parseConsolidation(`<fusion elements="E1,E2" nature="fait"><texte>Faits numéro 0 et 1</texte></fusion>
<fusion elements="E2,E3"><texte>Déjà fusionné</texte></fusion>
<fusion elements="E4"><texte>Seul</texte></fusion>
<depasse element="E5" par="E6"><raison>Le 6 le remplace.</raison></depasse>`, shown);
  assert.deepEqual(ops.map(op => [op.op, op.items.length]), [["merge", 2], ["outdated", 1]]);
  assert.match(verifyConsolidation(ops, shown), /V1 : Faits numéro 0 et 1\n  Énoncé d’origine : « Fait numéro 0 »\n  Énoncé d’origine : « Fait numéro 1 »/);
  const pass = applyConsolidation(memory, ops, { engine: "Qwen", order: ["m1", "m9"], refused: 0 });
  const merged = memory.items.find(item => item.text === "Faits numéro 0 et 1");
  assert.equal(merged.holder, "ai");
  assert.deepEqual([items[0].state, items[0].replacedBy, items[1].state, items[4].state], ["replaced", merged.id, "replaced", "aside"]);
  assert.equal(pass.kind, "consolidation");
  assert.equal(memory.distilledUpTo, "m9");
  undoPass(memory, pass.id);
  assert.deepEqual([items[0].state, items[1].state, items[4].state], ["active", "active", "active"], "both merged items given back");
  assert.equal(liveItems(memory).some(item => item.id === merged.id), false);
  assert.equal(memory.distilledUpTo, "m9", "the coverage stays");
});

test("at sending, a large memory keeps to its share: the passages recalled for the question keep their room", () => {
  const { planSend, newItem, tokensOf } = modules["data/memory"];
  const line = lineOf(30, 700);
  line[2].content = "Le budget mensuel est fixé à 4 200 euros pour l’hébergement.";
  const items = Array.from({ length: 200 }, (_, index) => newItem({ kind: "fait", text: "Fait " + index + " " + "long ".repeat(30), by: "engine" }));
  const plan = planSend({ line, question: "Quel budget mensuel pour l’hébergement ?", memory: { items, proposals: [], updatedAt: at }, budget: 6_144 });
  assert.ok(tokensOf(plan.memoryText) <= 6_144 * 0.35 + 200, "the memory within its share: " + tokensOf(plan.memoryText));
  assert.deepEqual(plan.recalled.map(each => each.number), [3]);
  assert.ok(plan.fits);
});

test("the coverage never goes back: a later pass on an earlier tranche leaves it where it is", () => {
  const { applyPass, covers } = modules["data/memory"];
  const line = lineOf(4, 20);
  const order = line.map(message => message.id);
  const memory = { items: [], proposals: [], updatedAt: at };
  applyPass(memory, [], { engine: "Qwen", span: [1, 6], upTo: "m6", order, unfound: 0, refused: 0 });
  applyPass(memory, [], { engine: "Qwen", span: [1, 4], upTo: "m4", order, unfound: 0, refused: 0 });
  assert.equal(covers(memory, line), 6);
  assert.equal(memory.reviewedUpTo, "m6");
});

test("the memory holds no knowledge: an earlier memory's fils dropped at reading, none proposed, the linked ones kept on the fils", async () => {
  const { parseMemory, memoryRequest, parsePass } = modules["data/memory"];
  const { accompanying, accompany, createFil, listFils } = modules["data/fils"];
  const old = parseMemory({
    items: [{ id: "i1", kind: "decision", text: "Postgres", state: "active", sources: [], by: "engine", filId: "f1", createdAt: at, updatedAt: at }],
    proposals: [
      { id: "p1", op: "consolidate", target: "i1", reason: "Stable.", quotes: [], state: "open", createdAt: at, updatedAt: at },
      { id: "p2", op: "link", filId: "f1", reason: "Même sujet.", quotes: [], state: "open", createdAt: at, updatedAt: at },
      { id: "p3", op: "aside", target: "i1", reason: "Dépassé.", quotes: [], state: "open", createdAt: at, updatedAt: at }
    ],
    links: ["f1"], updatedAt: at
  });
  assert.equal("filId" in old.items[0], false, "an item is no longer « devenu un fil »");
  assert.deepEqual(old.proposals.map(each => each.id), [], "linking or making a fil is not the memory's to propose");
  assert.deepEqual(old.links, ["f1"], "kept until moved onto the fils");

  const request = memoryRequest({ line: lineOf(2, 20), from: 0, crowded: false });
  assert.doesNotMatch(request, /relier|consolider|Fils du dossier|fil=/);
  const reply = `<proposition op="consolider" element="E1"><raison>Stable.</raison></proposition><proposition op="relier" fil="F1"><raison>x</raison><citation message="1">Question 1</citation></proposition>`;
  assert.deepEqual(parsePass(reply, { line: lineOf(2, 20), from: 0, memory: old, crowded: false }).ops, []);

  const fil = await createFil({ statement: "On garde Postgres" });
  const other = await createFil({ statement: "Ailleurs" });
  await accompany(fil.id, "claude:x", true);
  const fils = await listFils();
  assert.deepEqual(accompanying(fils, "claude:x").map(each => each.id), [fil.id]);
  assert.deepEqual(accompanying(fils, "claude:x", [other.id]).map(each => each.id).sort(), [fil.id, other.id].sort(), "an earlier memory's links read until moved");
  await accompany(fil.id, "claude:x", false);
  assert.deepEqual(accompanying(await listFils(), "claude:x"), []);
});

test("a memory read from a file drops what is malformed; two versions merge item by item", () => {
  const { parseMemory, mergeMemory } = modules["data/memory"];
  const item = (id, text, updatedAt) => ({ id, kind: "fait", text, state: "active", sources: [], by: "person", createdAt: at, updatedAt });
  assert.equal(parseMemory({ items: [] }), undefined);
  const parsed = parseMemory({ items: [item("i1", "Gardé", at), { id: "bad id!", kind: "fait", text: "x" }, { ...item("i2", "x", at), kind: "nope" }], proposals: [{ id: "p" }], updatedAt: at });
  assert.deepEqual(parsed.items.map(each => each.id), ["i1"]);
  assert.deepEqual(parsed.proposals, []);

  const mine = { items: [item("i1", "Ancien", "2026-12-22T10:00:00.000Z"), item("i2", "À moi", at)], proposals: [], updatedAt: "2026-12-22T10:00:00.000Z" };
  const theirs = { items: [item("i1", "Nouveau", "2026-12-22T11:00:00.000Z"), item("i3", "À l’autre", at)], proposals: [], links: ["f1"], updatedAt: "2026-12-22T11:00:00.000Z" };
  const merged = mergeMemory(mine, theirs);
  assert.deepEqual(merged.items.map(each => each.text).sort(), ["Nouveau", "À l’autre", "À moi"].sort());
  assert.deepEqual(merged.links, ["f1"]);
});

test("saving an archive keeps a memory written meanwhile in another page", async () => {
  const { saveArchive, readArchive } = modules["data/store"];
  const archive = {
    schemaVersion: "2.0.0", provider: "claude", key: "claude:mem1", createdAt: at, updatedAt: at, revisions: [],
    conversation: { title: "Mémoire", url: "https://claude.ai/chat/mem1", exportedAt: at },
    messages: [{ id: "m1", index: 0, role: "user", text: "Bonjour", markdown: "Bonjour", html: "<p>Bonjour</p>", sourceRefs: [], attachmentRefs: [], artifactRefs: [], warnings: [] }],
    sources: [], attachments: [], artifacts: [],
    diagnostics: { status: "complete", provider: "claude", messageCount: 1, sourceCount: 0, attachmentCount: 0, artifactCount: 0, warnings: [] }
  };
  const memory = { items: [{ id: "i1", kind: "fait", text: "Gardé", state: "active", sources: [], by: "person", createdAt: at, updatedAt: at }], proposals: [], updatedAt: at };
  await saveArchive({ ...structuredClone(archive), memory });
  // An older reading of the archive, saved again without the memory: it stays.
  await saveArchive(structuredClone(archive));
  assert.equal((await readArchive("claude:mem1")).memory.items[0].text, "Gardé");
});

test("« Relire depuis le début »: tranches that fit, no more than 24 messages, a large message alone; kept in a copy", () => {
  const { tranches, parseMemory, memoryRequest } = modules["data/memory"];
  const line = lineOf(20, 350); // 40 messages of about 110 tokens
  const cut = tranches(line, 2_000);
  assert.ok(cut.every(each => each.tokens <= 2_000));
  assert.equal(cut[0].from, 0);
  assert.equal(cut.at(-1).to, 40);
  assert.ok(cut.every((each, index) => !index || each.from === cut[index - 1].to), "end to end");
  // Small messages: 24 at most a tranche, read closely rather than skimmed.
  assert.deepEqual(tranches(lineOf(30, 10), 100_000).map(each => [each.from, each.to]), [[0, 24], [24, 48], [48, 60]]);
  const big = [{ id: "a", role: "user", content: "x".repeat(70_000) }, ...lineOf(1, 10)];
  assert.deepEqual(tranches(big, 2_000).map(each => [each.from, each.to]), [[0, 1], [1, 3]], "too large: alone");
  // One tranche of the line: the request stops at its end.
  const request = memoryRequest({ line: lineOf(10, 10), from: 4, to: 8, crowded: false });
  assert.match(request, /<message n="3"/);
  assert.match(request, /<message n="8"/);
  assert.doesNotMatch(request, /<message n="9"/);
  const kept = parseMemory({ items: [], updatedAt: at, reread: { upTo: "m12", tranches: 3, engine: "Maison" },
    proposals: [{ id: "p1", op: "split", reason: "r", quotes: [], state: "open", span: [1, 24], createdAt: at, updatedAt: at },
      { id: "p2", op: "split", reason: "r", quotes: [], state: "open", span: [5, 2], createdAt: at, updatedAt: at }] });
  assert.deepEqual(kept.reread, { upTo: "m12", tranches: 3, engine: "Maison" });
  assert.deepEqual(kept.proposals.map(proposal => proposal.span), [[1, 24], undefined]);
});

test("a pass reads what the memory does not cover, in tranches, never whole", () => {
  const { covers, reviewTranches, memoryRequest, parsePass } = modules["data/memory"];
  const line = lineOf(40, 350); // 80 messages of about 110 tokens
  const memory = { items: [], proposals: [], distilledUpTo: "m10", updatedAt: at };
  assert.equal(covers(memory, line), 10);
  assert.equal(covers(undefined, line), 0);
  // Tranches from there to the end, end to end, each within the room.
  const cut = reviewTranches(line, covers(memory, line), 2_000);
  assert.equal(cut[0].from, 10);
  assert.equal(cut.at(-1).to, 80);
  assert.ok(cut.length > 1 && cut.every(each => each.tokens <= 2_000 && each.to - each.from <= 24));
  assert.ok(cut.every((each, index) => !index || each.from === cut[index - 1].to), "end to end");
  // A crowded request starts two messages before its tranche, not at the first message.
  const request = memoryRequest({ line, from: 30, to: 40, crowded: true });
  assert.doesNotMatch(request, /<message n="1"/);
  assert.match(request, /<message n="29"/);
  assert.doesNotMatch(request, /<message n="41"/);
  // A passage stands only in a message the moteur was given.
  const quoting = n => `<operation op="ajouter" nature="fait"><texte>T</texte><citation message="${n}">${line[n - 1].content.slice(0, 20)}</citation></operation>`;
  const scope = { line, from: 30, to: 40, crowded: true };
  assert.deepEqual([1, 29, 40, 41].map(n => parsePass(quoting(n), scope).ops.length), [0, 1, 1, 0]);
});
