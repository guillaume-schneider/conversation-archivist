import { capabilities, type Engine } from "../../engines/engine";
import { conversationLine } from "../../data/held-conversations";
import {
  acceptProposal, covers, kindLabel, liveItems, openProposals, refuseProposal, type MemoryItem, type MemoryProposal
} from "../../data/memory";
import type { StoredArchive } from "../../data/schema";
import { readArchive } from "../../data/store";
import { openEngine, type EngineSession } from "./engines";
import { reviewEngine, reviewSettings } from "./consultation-review";
import { memorySaver, sourceLinks, type SaveMemory } from "./memory-panel";
import { plannedSend } from "./memory-send";
import { passesSection, rereadControl, rereading, rereadPlan, runReread, type RereadTarget } from "./memory-reread";

/**
 * The conversation's memory kept up to date (docs/memoire.md, « Comment elle se construit »): a
 * moteur reads, in the background, what the memory does not cover yet, by passes, and what stands
 * on its passages is applied without asking. « À examiner » keeps only what the person decides: a
 * pass that would change a note of theirs (pinned), and a change of subject (« Séparer »). No fil
 * is proposed here: the fils are knowledge, which the memory neither holds nor proposes.
 */

export interface MemoryReviewContext {
  key: string;
  engines: () => Engine[];
  /** The moteur « Répondre » sends to: the memory is needed when the history no longer fits it. */
  answering: () => Engine | undefined;
  changed: () => void;
  /** « Séparer »: a new conversation, its first message drafted from the memory. */
  split: (draft: string, lead: string, folderId: string | undefined) => void;
}

/** The moteur that keeps the memory: the bilan's, chosen in Paramètres → Analyste, even when the bilan is off. */
export async function memoryEngine(engines: Engine[]): Promise<{ engine: Engine } | { reason: string }> {
  const { off: _off, ...settings } = await reviewSettings();
  const found = reviewEngine(engines, settings);
  return "engine" in found ? found : { reason: found.reason.replace("Pas de bilan de fin de tour", "Pas de mise à jour de la mémoire").replace("pour le bilan", "pour le bilan et la mémoire") };
}

/** The moteur under way on this conversation's memory, if any. */
export function reviewing(key: string): boolean {
  return !!rereading("conversation:" + key);
}

/** The passes left, run now; resolves to what to tell the person. */
export function runMemoryReview(context: MemoryReviewContext, engine: Engine,
  open: (engine: Engine) => EngineSession = openEngine): Promise<string> {
  return runReread(conversationReread(context), engine, open);
}

/** Share of what « Répondre » reads from which the memory starts: built before it is needed, by small passes. */
const NEAR = 0.8;

/**
 * After a kept answer, on its own: once the conversation fills most of what « Répondre » reads, and
 * two messages at least are not covered. A moteur off this machine goes on alone only for one tranche;
 * more (a long conversation never read) waits for « Mettre à jour la mémoire », which says the cost.
 */
export async function reviewAfterAnswer(context: MemoryReviewContext, open: (engine: Engine) => EngineSession = openEngine): Promise<void> {
  const target = conversationReread(context);
  if (rereading(target.id)) return;
  const archive = await readArchive(context.key);
  if (!archive) return;
  const origin = archive.conversation.continues ? await readArchive(archive.conversation.continues.key) : undefined;
  const line = conversationLine(archive, origin);
  if (line.length - covers(archive.memory, line) < 2) return;
  const answering = context.answering();
  if (!answering || answering.kind === "relay") return;
  const plan = await plannedSend(answering, archive, origin, "");
  if (!plan.uncovered && plan.whole < plan.budget * NEAR) return;
  const found = await memoryEngine(context.engines());
  if (!("engine" in found)) return;
  if (capabilities(found.engine).leavesDevice && (await rereadPlan(target, found.engine)).tranches.length > 1) return;
  await runReread(target, found.engine, open);
}

/** What is read for the conversation's memory: its line and its memory. */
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

/** What the proposal would do, in words; `said`: where its passage is (« Le message 52 »). */
function change(proposal: MemoryProposal, items: MemoryItem[], said: string): string {
  const target = items.find(item => item.id === proposal.target);
  const quoted = (text: string | undefined) => "« " + (text ?? "?") + " »";
  if (proposal.contradicts) return said + " semble contredire votre note " + quoted(target?.text) +
    (proposal.op === "update" ? " ; il dirait plutôt " + quoted(proposal.text) + "." : proposal.op === "close" ? " : la question aurait sa réponse." : " : elle serait dépassée.");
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

/** The panel's extra part: « Mise à jour de la mémoire », then « À examiner », then the last passes. */
export function memoryExtras(context: MemoryReviewContext, root: ShadowRoot) {
  return async (archive: StoredArchive, line: { id: string }[], save: SaveMemory, redraw: () => void): Promise<HTMLElement[]> => {
    const items = liveItems(archive.memory);
    const order = line.map(message => message.id);
    const say = element("p", "memory-review-state");
    say.setAttribute("role", "status");
    const found = await memoryEngine(context.engines());

    const update = element("section", "memory-update");
    const head = element("div", "memory-section-head");
    head.append(element("h3", "", "Mise à jour de la mémoire"));
    update.append(head, rereadControl(conversationReread(context), "engine" in found ? found.engine : undefined, archive.memory, line, say, redraw));
    if (!("engine" in found)) update.append(element("p", "memory-hint", found.reason));
    else if (!archive.memory?.distilledUpTo && !say.textContent) update.append(element("p", "memory-hint",
      "« " + found.engine.name + " » la tient à jour seul quand la conversation remplit ce que lit « Répondre » : ce qui tient appuyé sur ses passages y entre, et chaque passe peut être annulée."));
    update.append(say);
    const passes = passesSection(archive.memory, change => save(memory => change(memory)));
    if (passes) update.append(passes);

    // « À examiner »: what only the person decides.
    const proposals = openProposals(archive.memory).filter(proposal => proposal.contradicts || proposal.op === "split");
    if (!proposals.length) return [update];
    const review = element("section", "memory-review");
    const reviewHead = element("div", "memory-section-head");
    reviewHead.append(element("h3", "", "À examiner · " + proposals.length));
    review.append(reviewHead);
    const list = element("ul", "memory-list");
    for (const proposal of proposals) list.append(proposalCard(proposal, items, ids => sourceLinks(ids, line, root), {
      accept: async edited => {
        await save(memory => { acceptProposal(memory, proposal.id, order, edited); });
        if (proposal.op === "split") {
          const { lead, draft } = splitDraft(archive);
          context.split(draft, lead, archive.folderId);
        }
      },
      refuse: () => void save(memory => refuseProposal(memory, proposal.id))
    }, where(proposal, order, "Le message ")));
    review.append(list);
    return [review, update];
  };
}

/** « Le message 52 », where the first passage of a proposal is. */
export function where(proposal: MemoryProposal, order: string[], unit: string): string {
  const at = proposal.quotes.map(quote => order.indexOf(quote.messageId)).filter(index => index >= 0).sort((x, y) => x - y)[0];
  return at === undefined ? "Un message" : unit + (at + 1);
}

/**
 * A proposal, its reason and its passages (`from` says where each comes from), and its gestures. A
 * contradiction of a pinned note: « Remplacer » (or « Mettre de côté », « Clore »), « Modifier », « Garder ma note ».
 */
export function proposalCard(proposal: MemoryProposal, items: MemoryItem[], from: (ids: string[]) => HTMLElement | undefined,
  act: { accept: (edited?: string) => Promise<void>; refuse: () => void }, said = "Un message"): HTMLElement {
  const card = element("li", "memory-item memory-proposal");
  card.dataset.op = proposal.op;
  const top = element("div", "memory-item-top");
  top.append(element("span", "memory-kind", opLabels[proposal.op]));
  if (proposal.engine) top.append(element("span", "memory-by", "lu par « " + proposal.engine + " »"));
  const what = element("p", "memory-text memory-change", change(proposal, items, said));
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
  const yes = !proposal.contradicts ? "Accepter" : proposal.op === "update" ? "Remplacer" : proposal.op === "close" ? "Clore" : "Mettre de côté";
  const no = proposal.contradicts ? "Garder ma note" : "Refuser";
  const accept = button(yes, "memory-accept primary", () => {
    accept.disabled = true;
    void act.accept();
  });
  actions.append(accept);
  if (editable) actions.append(button("Modifier", "memory-modify", () => {
    const field = element("textarea", "memory-field");
    field.value = proposal.text ?? items.find(item => item.id === proposal.target)?.text ?? "";
    field.rows = 3;
    const done = button(proposal.contradicts ? "Remplacer ainsi" : "Accepter ainsi", "memory-accept-edited primary", () => {
      if (!field.value.trim()) return field.focus();
      done.disabled = true;
      void act.accept(field.value);
    });
    const buttons = element("div", "memory-actions");
    buttons.append(done, button(no, "memory-refuse", act.refuse));
    actions.replaceWith(field, buttons);
    field.focus();
  }));
  actions.append(button(no, "memory-refuse", act.refuse, proposal.contradicts ? "Votre note reste telle quelle ; ce changement ne sera plus proposé" : "Elle ne sera plus proposée"));
  card.append(top, what, why, ...(proposal.quotes.length ? [quotes] : []), actions);
  return card;
}
