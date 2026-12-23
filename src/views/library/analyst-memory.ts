import type { Engine } from "../../engines/engine";
import { aboutOf, analysisLine, changeAnalystMemory, readAnalysis, turnOfEntry } from "../../data/analyses";
import { aboutLabel, acceptProposal, covers, liveItems, openProposals, refuseProposal, type ConversationMemory, type MemoryItem } from "../../data/memory";
import { readArchive } from "../../data/store";
import { openEngine, type EngineSession } from "./engines";
import { addForm, itemRow, type SaveItems } from "./memory-panel";
import { memoryEngine, proposalCard, where } from "./memory-review";
import { passesSection, rereadControl, rereading, runReread, type RereadTarget } from "./memory-reread";

/**
 * The Analyste's own memory (docs/memoire.md, « Deux mémoires »): what its dialogue established
 * about the conversation, apart from the conversation's memory, which the Analyste reads and never
 * writes. A moteur reads the new exchanges by passes, as for the conversation's memory; what the
 * person wrote or corrected is pinned, and a pass that would change it waits for them.
 * Each item says what state of the conversation it was established on: « sur les messages 1 à 12 ».
 */

export interface AnalystMemoryContext {
  /** The analysed conversation's key: its dialogue's too. */
  key: string;
  engines: () => Engine[];
  /** A change was saved: the backup and the other browsers are told, the panels drawn again. */
  changed: () => void;
}

export function analystReviewing(key: string): boolean {
  return !!rereading("analyst:" + key);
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

/** The passes left on the dialogue, run now; resolves to what to tell the person. */
export function runAnalystReview(context: AnalystMemoryContext, engine: Engine,
  open: (engine: Engine) => EngineSession = openEngine): Promise<string> {
  return runReread(analystReread(context), engine, open);
}

/** What is read for the Analyste's memory: its dialogue, its own memory, each item dated. */
export function analystReread(context: AnalystMemoryContext): RereadTarget {
  return {
    id: "analyst:" + context.key,
    line: async () => analysisLine(await readAnalysis(context.key)),
    memory: async () => (await readAnalysis(context.key)).memory,
    scope: async (line, from, to, memory) => ({
      line, from, to, crowded: false, analyst: { messages: (await readArchive(context.key))?.messages.length ?? 0 },
      ...(memory ? { memory } : {})
    }),
    save: change => changeAnalystMemory(context.key, change),
    changed: context.changed,
    about: async () => {
      const analysis = await readAnalysis(context.key);
      return op => aboutOf(analysis, op.quotes.map(quote => quote.messageId));
    }
  };
}

/** After an answer of the Analyste, on its own, once three exchanges at least are not covered. */
export async function reviewAnalystAfterAnswer(context: AnalystMemoryContext, open: (engine: Engine) => EngineSession = openEngine): Promise<void> {
  const target = analystReread(context);
  if (rereading(target.id)) return;
  const analysis = await readAnalysis(context.key);
  const line = analysisLine(analysis);
  if (line.length - covers(analysis.memory, line) < 6) return;
  const found = await memoryEngine(context.engines());
  if ("engine" in found) await runReread(target, found.engine, open);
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

  const items = liveItems(memory);
  const order = analysisLine(analysis);
  const say = element("p", "memory-review-state");
  say.setAttribute("role", "status");
  const found = await memoryEngine(context.engines());
  const update = element("section", "memory-update");
  const updateHead = element("div", "memory-section-head");
  updateHead.append(element("h3", "", "Mise à jour"));
  update.append(updateHead, rereadControl(analystReread(context), "engine" in found ? found.engine : undefined, memory, order, say, redraw, "le dialogue"));
  if (!("engine" in found)) update.append(element("p", "memory-hint", found.reason));
  else if (!memory?.distilledUpTo && !say.textContent) update.append(element("p", "memory-hint",
    "« " + found.engine.name + " » la tient à jour seul, après les échanges : ce qui tient appuyé sur leurs passages y entre, et chaque passe peut être annulée."));
  update.append(say);
  const passes = passesSection(memory, change => save(change), "messages du dialogue");
  if (passes) update.append(passes);

  // « À examiner »: a pass would change a note of the person's, or « Séparer ».
  const proposals = openProposals(memory).filter(proposal => proposal.contradicts || proposal.op === "split");
  const review = element("section", "memory-review");
  if (proposals.length) {
    const head = element("div", "memory-section-head");
    head.append(element("h3", "", "À examiner · " + proposals.length));
    const ids = order.map(entry => entry.id);
    const list = element("ul", "memory-list");
    for (const proposal of proposals) list.append(proposalCard(proposal, items, exchanges, {
      accept: async edited => {
        const about = aboutOf(analysis, proposal.quotes.map(quote => quote.messageId));
        await save(next => { acceptProposal(next, proposal.id, ids, edited, about ? { about } : undefined); });
      },
      refuse: () => void save(next => refuseProposal(next, proposal.id))
    }, where(proposal, ids, "Le message ")));
    review.append(head, list);
  }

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
  node.append(...(proposals.length ? [review] : []), update, itemsBox);
  return { node, waiting: proposals.length };
}

/** What the Analyste's memory says, as a block it can be sent: its active items, dated. */
export function analystMemoryText(memory: ConversationMemory | undefined, kindLabel: (kind: MemoryItem["kind"]) => string): string {
  const active = liveItems(memory).filter(item => item.state === "active");
  return active.length ? "Mémoire de l’Analyste\n" + active.map(item =>
    "- " + kindLabel(item.kind) + (item.about ? " (" + aboutLabel(item.about) + ")" : "") + " : " + item.text).join("\n") : "";
}
