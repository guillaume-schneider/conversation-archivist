import type { Engine } from "../../engines/engine";
import { conversationLine } from "../../data/held-conversations";
import {
  acceptProposal, kindLabel, liveItems, memoryRequest, openProposals, parseMemoryReply, refuseProposal,
  reviewStart, reviewTranches, tokensOf, type MemoryItem, type MemoryProposal, type ReviewScope
} from "../../data/memory";
import type { StoredArchive } from "../../data/schema";
import { readArchive } from "../../data/store";
import { openEngine, type EngineSession } from "./engines";
import { reviewEngine, reviewSettings } from "./consultation-review";
import { memorySaver, sourceLinks, type SaveMemory } from "./memory-panel";
import { engineBudget, plannedSend } from "./memory-send";
import { acceptAll, proposalGroups, refuseAll, rereadControl, type RereadTarget } from "./memory-reread";

/**
 * « À examiner » (docs/memoire.md, steps 3 to 5): a moteur reads the conversation in the
 * background, as the bilan does, and proposes changes to its memory; each one waits, with its
 * reason and its passages, for « Accepter », « Modifier » or « Refuser ». Starting a new
 * conversation from the memory is a proposal too, and the person can also do it by hand. No fil
 * is proposed here: the fils are knowledge, which the memory neither holds nor proposes.
 */

export interface MemoryReviewContext {
  key: string;
  engines: () => Engine[];
  /** The moteur « Répondre » sends to: the history is « crowded » when it no longer fits it. */
  answering: () => Engine | undefined;
  changed: () => void;
  /** « Séparer »: a new conversation, its first message drafted from the memory. */
  split: (draft: string, lead: string, folderId: string | undefined) => void;
}

/** The moteur that makes the proposals: the bilan's, chosen in Paramètres → Analyste, even when the bilan is off. */
export async function memoryEngine(engines: Engine[]): Promise<{ engine: Engine } | { reason: string }> {
  const { off: _off, ...settings } = await reviewSettings();
  const found = reviewEngine(engines, settings);
  return "engine" in found ? found : { reason: found.reason.replace("Pas de bilan de fin de tour", "Pas de propositions").replace("pour le bilan", "pour le bilan et la mémoire") };
}

const running = new Map<string, { stop: () => void; engine: string }>();
/** What the last review said, by conversation: shown in the panel until the next one. */
const notes = new Map<string, string>();

export function reviewing(key: string): string | undefined {
  return running.get(key)?.engine;
}

/**
 * Asks the moteur for proposals on what it has not read yet; saves them, with how far it read.
 * Resolves to what to tell the person.
 */
export async function runMemoryReview(context: MemoryReviewContext, engine: Engine,
  open: (engine: Engine) => EngineSession = openEngine): Promise<string> {
  if (running.has(context.key)) return "Un examen est déjà en cours.";
  let session: EngineSession | undefined;
  let stopped = false;
  const note = (line: string) => { notes.set(context.key, line); return line; };
  running.set(context.key, { engine: engine.name, stop: () => { stopped = true; session?.stop(); } });
  context.changed();
  try {
    const archive = await readArchive(context.key);
    if (!archive) return note("Cette conversation n’est plus dans les archives.");
    const origin = archive.conversation.continues ? await readArchive(archive.conversation.continues.key) : undefined;
    const line = conversationLine(archive, origin);
    if (!line.length) return note("Rien à examiner pour l’instant.");
    const read = archive.memory?.reviewedUpTo ? line.findIndex(message => message.id === archive.memory!.reviewedUpTo) + 1 : 0;
    const answering = context.answering();
    const crowded = !!answering && answering.kind !== "relay" && (await plannedSend(answering, archive, origin, "")).uncovered > 0;
    const from = reviewStart(archive.memory, line, read, crowded);
    if (from >= line.length) return note("Rien de nouveau à examiner.");
    // What the moteur reads goes in tranches that fit in it, beside the instructions and the memory:
    // a long stretch, or the beginning of a conversation that no longer fits, is never sent whole.
    const bare = tokensOf(memoryRequest({ line: [], from: 0, to: 0, crowded, ...(archive.memory ? { memory: archive.memory } : {}) }));
    const cut = reviewTranches(line, from, Math.max(1_000, engineBudget(engine) - bare - 600));
    const save = memorySaver(context.key, context.changed);
    let made = 0;
    let unfound = 0;
    for (const [index, tranche] of cut.entries()) {
      const where = cut.length > 1 ? " (tranche " + (index + 1) + " sur " + cut.length + ")" : "";
      if (stopped) return note("Examen arrêté" + where + ".");
      const memory = (await readArchive(context.key))?.memory;
      const scope: ReviewScope = { line, from: tranche.from, to: tranche.to, crowded, ...(memory ? { memory } : {}) };
      session = open(engine);
      const outcome = await session.reply(memoryRequest(scope), () => {});
      await session.close().catch(() => {});
      session = undefined;
      if (outcome.status === "failed") return note("« " + engine.name + " » n’a pas pu examiner la conversation" + where + " : " + outcome.reason);
      if (outcome.status !== "done") return note("Examen arrêté" + where + ".");
      // Read again inside the save: the memory may have changed while the moteur read.
      await save(memory => {
        const parsed = parseMemoryReply(outcome.markdown ?? "", { ...scope, memory }, engine.name);
        made += parsed.proposals.length;
        unfound += parsed.unfound;
        memory.proposals.push(...parsed.proposals);
        const before = memory.reviewedUpTo ? line.findIndex(message => message.id === memory.reviewedUpTo) : -1;
        if (tranche.to - 1 > before) memory.reviewedUpTo = line[tranche.to - 1]!.id;
      });
    }
    return note((made ? made + (made > 1 ? " propositions" : " proposition") + " à examiner." : "Rien à changer dans la mémoire.") +
      (unfound ? " " + unfound + (unfound > 1 ? " autres écartées : leurs citations" : " autre écartée : sa citation") + " ne se retrouvai" + (unfound > 1 ? "ent" : "t") + " pas mot pour mot." : ""));
  } catch (error) {
    return note("Examen impossible : " + (error instanceof Error ? error.message : String(error)));
  } finally {
    await session?.close().catch(() => {});
    running.delete(context.key);
    context.changed();
  }
}

/** Reviews on its own after a kept answer, when enough is new or the conversation no longer fits. */
export async function reviewAfterAnswer(context: MemoryReviewContext): Promise<void> {
  if (running.has(context.key)) return;
  const archive = await readArchive(context.key);
  if (!archive) return;
  const origin = archive.conversation.continues ? await readArchive(archive.conversation.continues.key) : undefined;
  const line = conversationLine(archive, origin);
  const read = archive.memory?.reviewedUpTo ? line.findIndex(message => message.id === archive.memory!.reviewedUpTo) + 1 : 0;
  const answering = context.answering();
  const crowded = !!answering && answering.kind !== "relay" && (await plannedSend(answering, archive, origin, "")).uncovered > 0;
  if (line.length - read < (crowded ? 2 : 8)) return;
  const found = await memoryEngine(context.engines());
  if ("engine" in found) await runMemoryReview(context, found.engine);
}

/** « Relire depuis le début » on the conversation: its line and its memory. */
export function conversationReread(context: MemoryReviewContext): RereadTarget {
  const read = async () => {
    const archive = await readArchive(context.key);
    if (!archive) throw new Error("Cette conversation n’est plus dans les archives.");
    const origin = archive.conversation.continues ? await readArchive(archive.conversation.continues.key) : undefined;
    return { archive, line: conversationLine(archive, origin) };
  };
  return {
    id: "conversation:" + context.key,
    line: async () => (await read()).line,
    memory: async () => (await read()).archive.memory,
    scope: async (line, from, to, memory) => ({ line, from, to, crowded: false, ...(memory ? { memory } : {}) }),
    save: change => memorySaver(context.key, context.changed)(memory => change(memory)),
    changed: context.changed
  };
}

const opLabels: Record<MemoryProposal["op"], string> = {
  distill: "Distiller", update: "Mettre à jour", aside: "Mettre de côté", open: "Ouvrir une question", close: "Clore une question",
  split: "Séparer"
};

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};
const button = (text: string, className: string, click: () => void, title = "") => {
  const node = element("button", className, text);
  node.type = "button";
  if (title) node.title = title;
  node.addEventListener("click", click);
  return node;
};

/** What the proposal would do, in words. */
function change(proposal: MemoryProposal, items: MemoryItem[]): string {
  const target = items.find(item => item.id === proposal.target);
  const quoted = (text: string | undefined) => "« " + (text ?? "?") + " »";
  switch (proposal.op) {
    case "distill": return "Garder " + quoted(proposal.text) + " (" + kindLabel(proposal.kind ?? "fait").toLowerCase() + ")";
    case "open": return "Suivre la question " + quoted(proposal.text);
    case "update": return "Remplacer " + quoted(target?.text) + " par " + quoted(proposal.text);
    case "aside": return "Ne plus envoyer " + quoted(target?.text);
    case "close": return "Clore la question " + quoted(target?.text);
    case "split": return "Ouvrir une nouvelle conversation pour le nouveau sujet, avec la mémoire utile";
  }
}

/** The draft of a new conversation from the memory: its active items, and the brins kept. */
export function splitDraft(archive: StoredArchive): { lead: string; draft: string } {
  const items = liveItems(archive.memory).filter(item => item.state === "active");
  const brins = (archive.brins ?? []).filter(brin => !brin.deleted);
  const lines = [
    ...items.map(item => "- " + kindLabel(item.kind) + " : " + item.text),
    ...brins.slice(0, 12).map(brin => "- Passage retenu : " + brin.markdown.trim().replace(/\n/g, " ").slice(0, 400))
  ];
  return {
    lead: "Je reprends un sujet ouvert dans la conversation « " + archive.conversation.title + " ». Ce qui y est établi :",
    draft: lines.join("\n") || "(rien d’établi pour l’instant)"
  };
}

/** « À examiner »: the panel's extra part. */
export function memoryExtras(context: MemoryReviewContext, root: ShadowRoot) {
  return async (archive: StoredArchive, line: { id: string }[], save: SaveMemory, redraw: () => void): Promise<HTMLElement[]> => {
    const items = liveItems(archive.memory);
    const order = line.map(message => message.id);
    const say = element("p", "memory-review-state", notes.get(context.key) ?? "");
    say.setAttribute("role", "status");

    // « À examiner »
    const review = element("section", "memory-review");
    const proposals = openProposals(archive.memory);
    const reviewHead = element("div", "memory-section-head");
    review.append(reviewHead);
    const busy = reviewing(context.key);
    const found = await memoryEngine(context.engines());
    const run = button(busy ? "Examen par « " + busy + " »…" : "Examiner la conversation", "memory-run", () => {
      if (!("engine" in found)) return;
      run.disabled = true;
      say.textContent = "« " + found.engine.name + " » lit la conversation…";
      void runMemoryReview(context, found.engine).then(redraw);
    }, "engine" in found ? "« " + found.engine.name + " » propose ; rien ne change sans votre accord" : "");
    run.disabled = !!busy || !("engine" in found);
    run.textContent = busy ? "Examen par « " + busy + " »…" : "Examiner";
    reviewHead.append(element("h3", "", "À examiner" + (proposals.length ? " · " + proposals.length : "")), run);
    // Built afterwards, for a conversation whose memory could not be built as it went.
    review.append(rereadControl(conversationReread(context), "engine" in found ? found.engine : undefined, archive.memory, say, redraw));
    if (!("engine" in found)) review.append(element("p", "memory-hint", found.reason));
    else if (!proposals.length && !say.textContent) review.append(element("p", "memory-hint",
      "Rien en attente. « " + found.engine.name + " » relit la conversation après vos échanges et propose ce qui change ; rien ne change sans votre accord."));
    review.append(say);
    const card = (proposal: MemoryProposal) => proposalCard(proposal, items, ids => sourceLinks(ids, line, root), {
      accept: async edited => {
        await save(memory => { acceptProposal(memory, proposal.id, order, edited); });
        if (proposal.op === "split") {
          const { lead, draft } = splitDraft(archive);
          context.split(draft, lead, archive.folderId);
        }
      },
      refuse: () => void save(memory => refuseProposal(memory, proposal.id))
    });
    review.append(...proposalGroups(proposals, card, {
      accept: async ids => { await save(memory => acceptAll(memory, ids, order)); },
      refuse: async ids => { await save(memory => refuseAll(memory, ids)); }
    }));
    return [review];
  };
}

/** A proposal, its reason and its passages (`from` says where each comes from), and Accepter / Modifier / Refuser. */
export function proposalCard(proposal: MemoryProposal, items: MemoryItem[], from: (ids: string[]) => HTMLElement | undefined,
  act: { accept: (edited?: string) => Promise<void>; refuse: () => void }): HTMLElement {
  const card = element("li", "memory-item memory-proposal");
  card.dataset.op = proposal.op;
  const top = element("div", "memory-item-top");
  top.append(element("span", "memory-kind", opLabels[proposal.op]));
  if (proposal.engine) top.append(element("span", "memory-by", "proposé par « " + proposal.engine + " »"));
  const what = element("p", "memory-text memory-change", change(proposal, items));
  const why = element("p", "memory-reason");
  why.append(element("strong", "", "Pourquoi : "), proposal.reason);
  const quotes = element("div", "memory-quotes");
  for (const quote of proposal.quotes) {
    const block = element("blockquote", "memory-quote", quote.text);
    const said = from([quote.messageId]);
    if (said) block.append(" ", said);
    quotes.append(block);
  }
  const actions = element("div", "memory-actions");
  const editable = ["distill", "update", "open"].includes(proposal.op);
  const accept = button("Accepter", "memory-accept primary", () => {
    accept.disabled = true;
    void act.accept();
  });
  actions.append(accept);
  if (editable) actions.append(button("Modifier", "memory-modify", () => {
    const field = element("textarea", "memory-field");
    field.value = proposal.text ?? items.find(item => item.id === proposal.target)?.text ?? "";
    field.rows = 3;
    const done = button("Accepter ainsi", "memory-accept-edited primary", () => {
      if (!field.value.trim()) return field.focus();
      done.disabled = true;
      void act.accept(field.value);
    });
    const buttons = element("div", "memory-actions");
    buttons.append(done, button("Refuser", "memory-refuse", act.refuse));
    actions.replaceWith(field, buttons);
    field.focus();
  }));
  actions.append(button("Refuser", "memory-refuse", act.refuse, "Elle ne sera plus proposée"));
  card.append(top, what, why, ...(proposal.quotes.length ? [quotes] : []), actions);
  return card;
}
