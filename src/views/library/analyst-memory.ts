import type { Engine } from "../../engines/engine";
import { aboutOf, analysisLine, changeAnalystMemory, readAnalysis, turnOfEntry, type Analysis } from "../../data/analyses";
import {
  aboutLabel, acceptProposal, liveItems, memoryRequest, openProposals, parseMemoryReply, refuseProposal,
  type ConversationMemory, type MemoryItem, type MemoryProposal, type ReviewScope
} from "../../data/memory";
import { readArchive } from "../../data/store";
import { openEngine, type EngineSession } from "./engines";
import { addForm, itemRow, type SaveItems } from "./memory-panel";
import { memoryEngine, proposalCard } from "./memory-review";
import { acceptAll, proposalGroups, refuseAll, rereadControl, type RereadTarget } from "./memory-reread";

/**
 * The Analyste's own memory (docs/memoire.md, « Deux mémoires »): what its dialogue established
 * about the conversation, apart from the conversation's memory, which the Analyste reads and never
 * writes. A moteur reads the new exchanges and proposes; nothing changes without the person.
 * Each item says what state of the conversation it was established on: « sur les messages 1 à 12 ».
 */

export interface AnalystMemoryContext {
  /** The analysed conversation's key: its dialogue's too. */
  key: string;
  engines: () => Engine[];
  /** A change was saved: the backup and the other browsers are told, the panels drawn again. */
  changed: () => void;
}

const running = new Map<string, string>();
const notes = new Map<string, string>();

export function analystReviewing(key: string): string | undefined {
  return running.get(key);
}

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

/** Where an entry of the dialogue is: « échange 2 ». */
function exchanges(ids: string[]): HTMLElement | undefined {
  const turns = [...new Set(ids.map(turnOfEntry).filter(index => index >= 0))].sort((a, b) => a - b).map(index => index + 1);
  if (!turns.length) return undefined;
  return element("span", "memory-sources", (turns.length > 1 ? "échanges " : "échange ") + turns.join(", "));
}

/** « sur les messages 1 à 12 », marked when the conversation has gone on since. */
function anchor(item: MemoryItem, messages: number): HTMLElement | undefined {
  if (!item.about) return undefined;
  const node = element("span", "memory-anchor", aboutLabel(item.about));
  if (messages > item.about) {
    node.classList.add("memory-anchor-old");
    const more = messages - item.about;
    node.title = "La conversation a " + more + (more > 1 ? " messages" : " message") + " de plus depuis : à relire s’il tient encore";
  }
  return node;
}

/**
 * Asks the moteur for proposals on the exchanges it has not read yet; saves them with how far it
 * read. Resolves to what to tell the person.
 */
export async function runAnalystReview(context: AnalystMemoryContext, engine: Engine,
  open: (engine: Engine) => EngineSession = openEngine): Promise<string> {
  if (running.has(context.key)) return "Un examen est déjà en cours.";
  let session: EngineSession | undefined;
  const note = (line: string) => { notes.set(context.key, line); return line; };
  running.set(context.key, engine.name);
  context.changed();
  try {
    const analysis = await readAnalysis(context.key);
    const line = analysisLine(analysis);
    const read = analysis.memory?.reviewedUpTo ? line.findIndex(entry => entry.id === analysis.memory!.reviewedUpTo) + 1 : 0;
    if (!line.length || read >= line.length) return note("Rien de nouveau dans le dialogue.");
    const archive = await readArchive(context.key);
    const scope: ReviewScope = {
      line, from: read, fils: [], crowded: false, analyst: { messages: archive?.messages.length ?? 0 },
      ...(analysis.memory ? { memory: analysis.memory } : {})
    };
    session = open(engine);
    const outcome = await session.reply(memoryRequest(scope), () => {});
    if (outcome.status === "failed") return note("« " + engine.name + " » n’a pas pu relire le dialogue : " + outcome.reason);
    if (outcome.status !== "done") return note("Examen arrêté.");
    let made = 0;
    let unfound = 0;
    // Read again inside the save: the memory may have changed while the moteur read.
    await changeAnalystMemory(context.key, memory => {
      const parsed = parseMemoryReply(outcome.markdown ?? "", { ...scope, memory }, engine.name);
      made = parsed.proposals.length;
      unfound = parsed.unfound;
      memory.proposals.push(...parsed.proposals);
      memory.reviewedUpTo = line.at(-1)!.id;
    });
    return note((made ? made + (made > 1 ? " propositions" : " proposition") + " à examiner." : "Rien à garder de nouveau.") +
      (unfound ? " " + unfound + (unfound > 1 ? " autres écartées : leurs citations" : " autre écartée : sa citation") + " ne se retrouvai" + (unfound > 1 ? "ent" : "t") + " pas mot pour mot." : ""));
  } catch (error) {
    return note("Examen impossible : " + (error instanceof Error ? error.message : String(error)));
  } finally {
    await session?.close().catch(() => {});
    running.delete(context.key);
    context.changed();
  }
}

/** « Relire depuis le début » on the Analyste's dialogue: its line, its own memory. */
export function analystReread(context: AnalystMemoryContext): RereadTarget {
  return {
    id: "analyst:" + context.key,
    line: async () => analysisLine(await readAnalysis(context.key)),
    memory: async () => (await readAnalysis(context.key)).memory,
    scope: async (line, from, to, memory) => ({
      line, from, to, fils: [], crowded: false, analyst: { messages: (await readArchive(context.key))?.messages.length ?? 0 },
      ...(memory ? { memory } : {})
    }),
    save: change => changeAnalystMemory(context.key, change),
    changed: context.changed
  };
}

/** After an answer of the Analyste, on its own, once three exchanges at least are new. */
export async function reviewAnalystAfterAnswer(context: AnalystMemoryContext): Promise<void> {
  if (running.has(context.key)) return;
  const analysis = await readAnalysis(context.key);
  const line = analysisLine(analysis);
  const read = analysis.memory?.reviewedUpTo ? line.findIndex(entry => entry.id === analysis.memory!.reviewedUpTo) + 1 : 0;
  if (line.length - read < 6) return;
  const found = await memoryEngine(context.engines());
  if ("engine" in found) await runAnalystReview(context, found.engine);
}

/**
 * The Analyste's part of « Mémoire »: what waits for the person, then what the memory holds.
 * None while the conversation has no dialogue with the Analyste.
 */
export async function analystMemorySection(context: AnalystMemoryContext, redraw: () => void):
  Promise<{ node: HTMLElement; waiting: number } | undefined> {
  const analysis = await readAnalysis(context.key);
  if (!analysis.turns.length) return undefined;
  const archive = await readArchive(context.key);
  const messages = archive?.messages.length ?? 0;
  const memory: ConversationMemory | undefined = analysis.memory;
  const save: SaveItems = async change => {
    // What the person writes is about the conversation as it is now.
    const saved = await changeAnalystMemory(context.key, next => {
      const known = new Set(next.items.map(item => item.id));
      change(next);
      for (const item of next.items) if (!known.has(item.id) && !item.about && messages) item.about = messages;
    });
    context.changed();
    redraw();
    return saved;
  };
  const node = element("div", "memory-analyst");
  node.append(element("p", "memory-hint memory-analyst-lead",
    "Ce que l’analyse a établi, à part de la mémoire de la conversation : l’Analyste lit celle-ci, il n’y écrit jamais."));

  // « À examiner »
  const proposals = openProposals(memory);
  const items = liveItems(memory);
  const review = element("section", "memory-review");
  const head = element("div", "memory-section-head");
  const say = element("p", "memory-review-state", notes.get(context.key) ?? "");
  say.setAttribute("role", "status");
  const busy = analystReviewing(context.key);
  const found = await memoryEngine(context.engines());
  const run = button(busy ? "Examen par « " + busy + " »…" : "Examiner", "memory-run", () => {
    if (!("engine" in found)) return;
    run.disabled = true;
    say.textContent = "« " + found.engine.name + " » relit le dialogue…";
    void runAnalystReview(context, found.engine).then(redraw);
  }, "engine" in found ? "« " + found.engine.name + " » relit les nouveaux échanges et propose ; rien ne change sans votre accord" : "");
  run.disabled = !!busy || !("engine" in found);
  head.append(element("h3", "", "À examiner" + (proposals.length ? " · " + proposals.length : "")), run);
  review.append(head);
  // Built afterwards, for a dialogue whose memory could not be built as it went.
  review.append(rereadControl(analystReread(context), "engine" in found ? found.engine : undefined, memory, say, redraw, "le dialogue"));
  if (!("engine" in found)) review.append(element("p", "memory-hint", found.reason));
  else if (!proposals.length && !say.textContent) review.append(element("p", "memory-hint", memory
    ? "Rien en attente. « " + found.engine.name + " » relit les nouveaux échanges de temps en temps et propose ce qui change."
    : "Pas encore de mémoire de l’Analyste : elle naît quand le dialogue établit quelque chose. « Examiner » demande à « " + found.engine.name + " » de relire les échanges."));
  review.append(say);
  const order = analysisLine(analysis).map(entry => entry.id);
  const aboutQuotes = (proposal: MemoryProposal) => aboutOf(analysis, proposal.quotes.map(quote => quote.messageId));
  const card = (proposal: MemoryProposal) => proposalCard(proposal, items, [], exchanges, {
    accept: async edited => {
      const about = aboutQuotes(proposal);
      await save(next => { acceptProposal(next, proposal.id, order, edited, about ? { about } : undefined); });
    },
    refuse: () => void save(next => refuseProposal(next, proposal.id))
  });
  review.append(...proposalGroups(proposals, card, {
    accept: async ids => { await save(next => acceptAll(next, ids, order, aboutQuotes)); },
    refuse: async ids => { await save(next => refuseAll(next, ids)); }
  }, "Dialogue, messages"));

  // Items: active first, the others folded; written by hand behind « + Ajouter ».
  const active = items.filter(item => item.state === "active");
  const others = items.filter(item => item.state !== "active");
  const itemsBox = element("section", "memory-items");
  const add = addForm(save);
  add.hidden = true;
  const itemsHead = element("div", "memory-section-head");
  const adding = button("+ Ajouter", "memory-add-open", () => {
    add.hidden = !add.hidden;
    adding.setAttribute("aria-expanded", String(!add.hidden));
    if (!add.hidden) add.querySelector("textarea")?.focus();
  }, "Écrire ce que l’analyse a établi : une conclusion, un point à vérifier…");
  adding.setAttribute("aria-expanded", "false");
  itemsHead.append(element("h3", "", "Éléments" + (active.length ? " · " + active.length : "")), adding);
  itemsBox.append(itemsHead, add);
  const from = (item: MemoryItem) => [anchor(item, messages), exchanges(item.sources)].filter((each): each is HTMLElement => !!each);
  if (active.length) {
    const rows = element("ul", "memory-list");
    for (const item of active) rows.append(itemRow(item, from, save));
    itemsBox.append(rows);
  }
  if (others.length) {
    const fold = element("details", "memory-others");
    fold.append(element("summary", "", "Remplacés, mis de côté, clos · " + others.length));
    const rest = element("ul", "memory-list");
    for (const item of others) rest.append(itemRow(item, from, save));
    fold.append(rest);
    itemsBox.append(fold);
  }
  node.append(review, itemsBox);
  return { node, waiting: proposals.length };
}

/** What the Analyste's memory says, as a block it can be sent: its active items, dated. */
export function analystMemoryText(memory: ConversationMemory | undefined, kindLabel: (kind: MemoryItem["kind"]) => string): string {
  const active = liveItems(memory).filter(item => item.state === "active");
  return active.length ? "Mémoire de l’Analyste\n" + active.map(item =>
    "- " + kindLabel(item.kind) + (item.about ? " (" + aboutLabel(item.about) + ")" : "") + " : " + item.text).join("\n") : "";
}
