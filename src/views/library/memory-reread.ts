import { capabilities, type Engine } from "../../engines/engine";
import {
  acceptProposal, memoryRequest, parseMemoryReply, refuseProposal, tokensOf, tranches,
  type ConversationMemory, type LineEntry, type MemoryProposal, type ReviewScope
} from "../../data/memory";
import { openEngine, type EngineSession } from "./engines";
import { engineBudget, tokenCount } from "./memory-send";

/**
 * « Relire depuis le début » (docs/memoire.md): a memory that could not be built as the dialogue
 * went is built afterwards, by a moteur that reads it again in tranches, each fitting in what it
 * reads. Nothing is erased, nothing applied: its proposals wait, by tranche, for the person.
 * Stopped, it goes on from the last tranche read. The same for the conversation's memory and the
 * Analyste's.
 */

export interface RereadTarget {
  /** Of what is read, so that two rereads of it do not run together. */
  id: string;
  line: () => Promise<LineEntry[]>;
  /** The memory as it is now. */
  memory: () => Promise<ConversationMemory | undefined>;
  /** What the moteur is asked to read, from `from` to `to` (excluded) of the line. */
  scope: (line: LineEntry[], from: number, to: number, memory: ConversationMemory | undefined) => Promise<ReviewScope>;
  save: (change: (memory: ConversationMemory) => void) => Promise<unknown>;
  changed: () => void;
}

export interface RereadPlan {
  tranches: { from: number; to: number; tokens: number }[];
  /** Where it goes on: the first tranche not read yet. */
  next: number;
  /** All that is sent, the instructions of each tranche included. */
  tokens: number;
}

const running = new Map<string, { at: number; of: number; stop: () => void }>();
/** What the last reread said, by what it read: shown until the next one. */
const notes = new Map<string, string>();
/** Confirmations open: a redraw of the panel (a sync, an answer) keeps them open. */
const confirming = new Set<string>();

export function rereading(id: string): { at: number; of: number; stop: () => void } | undefined {
  return running.get(id);
}

/** The tranches for this moteur, and where a reread stopped goes on. */
export async function rereadPlan(target: RereadTarget, engine: Engine): Promise<RereadPlan> {
  const line = await target.line();
  const memory = await target.memory();
  // The room left beside the instructions and the memory, sent with each tranche.
  const bare = tokensOf(memoryRequest(await target.scope([], 0, 0, memory)));
  const room = Math.max(1_000, engineBudget(engine) - bare - 600);
  const cut = tranches(line, room);
  const upTo = memory?.reread?.upTo;
  const read = upTo ? line.findIndex(entry => entry.id === upTo) + 1 : 0;
  const next = Math.max(0, cut.findIndex(tranche => tranche.to > read));
  const left = cut.slice(next);
  return { tranches: cut, next, tokens: left.reduce((sum, tranche) => sum + tranche.tokens + bare, 0) };
}

/** Reads the tranches left, one after the other; resolves to what to tell the person. */
export async function runReread(target: RereadTarget, engine: Engine, open: (engine: Engine) => EngineSession = openEngine): Promise<string> {
  if (running.has(target.id)) return "Une relecture est déjà en cours.";
  notes.delete(target.id);
  const line = await reread(target, engine, open);
  notes.set(target.id, line);
  target.changed();
  return line;
}

async function reread(target: RereadTarget, engine: Engine, open: (engine: Engine) => EngineSession): Promise<string> {
  let session: EngineSession | undefined;
  let stopped = false;
  const state = { at: 0, of: 0, stop: () => { stopped = true; session?.stop(); } };
  running.set(target.id, state);
  try {
    const plan = await rereadPlan(target, engine);
    const line = await target.line();
    if (!plan.tranches.length) return "Rien à relire pour l’instant.";
    state.of = plan.tranches.length;
    let made = 0;
    let unfound = 0;
    await target.save(memory => { memory.reread = { ...(memory.reread?.upTo ? { upTo: memory.reread.upTo } : {}), tranches: plan.tranches.length, engine: engine.name }; });
    target.changed();
    for (let index = plan.next; index < plan.tranches.length; index++) {
      if (stopped) return "Relecture arrêtée après la tranche " + index + " sur " + plan.tranches.length + " : elle reprendra là.";
      state.at = index + 1;
      target.changed();
      const { from, to } = plan.tranches[index]!;
      const scope = await target.scope(line, from, to, await target.memory());
      session = open(engine);
      const outcome = await session.reply(memoryRequest(scope), () => {});
      await session.close().catch(() => {});
      session = undefined;
      if (outcome.status === "failed") return "« " + engine.name + " » n’a pas pu relire la tranche " + (index + 1) + " : " + outcome.reason + ". La relecture reprendra là.";
      if (outcome.status !== "done") return "Relecture arrêtée à la tranche " + (index + 1) + " sur " + plan.tranches.length + " : elle reprendra là.";
      const last = index === plan.tranches.length - 1;
      await target.save(memory => {
        // Read again inside the save: the memory may have changed while the moteur read.
        const parsed = parseMemoryReply(outcome.markdown ?? "", { ...scope, memory }, engine.name);
        made += parsed.proposals.length;
        unfound += parsed.unfound;
        memory.proposals.push(...parsed.proposals.map(proposal => ({ ...proposal, span: [from + 1, to] as [number, number] })));
        if (last) {
          delete memory.reread;
          const before = memory.reviewedUpTo ? line.findIndex(entry => entry.id === memory.reviewedUpTo) : -1;
          if (to - 1 > before) memory.reviewedUpTo = line[to - 1]!.id;
        } else memory.reread = { upTo: line[to - 1]!.id, tranches: plan.tranches.length, engine: engine.name };
      });
      target.changed();
    }
    return "Relecture finie : " + (made ? made + (made > 1 ? " propositions" : " proposition") + " à examiner, par tranche." : "rien à changer dans la mémoire.") +
      (unfound ? " " + unfound + (unfound > 1 ? " autres écartées : leurs citations" : " autre écartée : sa citation") + " ne se retrouvai" + (unfound > 1 ? "ent" : "t") + " pas mot pour mot." : "");
  } catch (error) {
    return "Relecture impossible : " + (error instanceof Error ? error.message : String(error));
  } finally {
    await session?.close().catch(() => {});
    running.delete(target.id);
    target.changed();
  }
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

/**
 * « Relire depuis le début », in a memory's « À examiner »: the button, then, before anything is
 * sent, what it will cost (tranches, tokens, where it goes); under way, its progress and « Arrêter ».
 */
export function rereadControl(target: RereadTarget, engine: Engine | undefined, memory: ConversationMemory | undefined,
  say: HTMLElement, redraw: () => void, what = "la conversation"): HTMLElement {
  const box = element("div", "memory-reread");
  const busy = rereading(target.id);
  if (busy) {
    box.append(element("span", "memory-reread-progress", "Relecture" + (busy.of ? " : tranche " + busy.at + " sur " + busy.of : "") + "…"),
      button("Arrêter", "memory-reread-stop", () => busy.stop(), "Elle reprendra à la tranche suivante"));
    return box;
  }
  const said = notes.get(target.id);
  if (said) box.append(element("p", "memory-reread-note", said));
  if (!engine) return box;
  const stopped = memory?.reread;
  const ask = () => void confirm().catch(error => {
    confirming.delete(target.id);
    start.disabled = false;
    say.textContent = "Relecture impossible : " + (error instanceof Error ? error.message : String(error));
  });
  const start = button(stopped ? "Reprendre la relecture" : "Relire depuis le début", "memory-reread-open", ask,
    stopped ? "Relue en partie : elle reprend où elle s’est arrêtée" : "Relit " + what + " depuis le début, par tranches, pour en proposer la mémoire");
  box.append(start);
  if (confirming.has(target.id)) ask();
  async function confirm() {
    confirming.add(target.id);
    start.disabled = true;
    const plan = await rereadPlan(target, engine!);
    const left = plan.tranches.length - plan.next;
    const sizes = plan.tranches.slice(plan.next).map(tranche => tranche.to - tranche.from);
    const each = Math.round(sizes.reduce((sum, n) => sum + n, 0) / Math.max(1, sizes.length));
    const card = element("div", "memory-reread-confirm");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Relire depuis le début");
    card.append(element("p", "memory-reread-title", (stopped ? "Reprendre la relecture" : "Relire " + what + " depuis le début") + " avec « " + engine!.name + " »"));
    if (!left) {
      card.append(element("p", "memory-hint", "Rien à relire pour l’instant."));
    } else {
      card.append(element("p", "", (left > 1 ? left + " tranches d’environ " + each + " messages" : "Une tranche de " + each + (each > 1 ? " messages" : " message")) +
        (stopped ? (left > 1 ? " restent" : " reste") : "") + ", ≈ " + tokenCount(plan.tokens) + " tokens envoyés en tout, la mémoire et les consignes comprises."));
      card.append(element("p", "memory-hint", (capabilities(engine!).leavesDevice
        ? "Envoyé à une API, hors de cette machine : ces tokens peuvent être facturés. "
        : "Lu sur cette machine. ") +
        "Rien n’est effacé ni changé : les propositions attendront ici, par tranche, avec leurs raisons et leurs passages."));
    }
    const actions = element("div", "memory-actions");
    const go = button("Lancer", "memory-reread-go primary", () => {
      confirming.delete(target.id);
      card.remove();
      say.textContent = "« " + engine!.name + " » relit " + what + "…";
      void runReread(target, engine!).then(redraw);
      redraw();
    });
    go.disabled = !left;
    actions.append(go, button("Annuler", "memory-reread-cancel", () => { confirming.delete(target.id); card.remove(); start.disabled = false; start.focus(); }));
    card.append(actions);
    if (!box.isConnected && !start.isConnected) return;
    box.append(card);
    go.focus();
  }
  return box;
}

/**
 * Proposals of a reread, by tranche: each tranche under its heading, each proposal with a box to
 * tick; « Accepter la sélection » and « Refuser la sélection » do what was ticked, and only that.
 * Others (made outside a reread) are drawn one by one by `card`. Proposals that need more than the
 * memory (a fil, a new conversation) keep their own buttons.
 */
export function proposalGroups(proposals: MemoryProposal[], card: (proposal: MemoryProposal) => HTMLElement,
  act: { accept: (ids: string[]) => Promise<void>; refuse: (ids: string[]) => Promise<void> }, unit = "Messages"): HTMLElement[] {
  const single = (proposal: MemoryProposal) => !proposal.span || ["consolidate", "split", "link"].includes(proposal.op);
  const loose = proposals.filter(single);
  const spans = new Map<string, MemoryProposal[]>();
  for (const proposal of proposals.filter(each => !single(each))) {
    const key = proposal.span!.join("-");
    spans.set(key, [...(spans.get(key) ?? []), proposal]);
  }
  const nodes: HTMLElement[] = [];
  if (loose.length) {
    const list = element("ul", "memory-list");
    for (const proposal of loose) list.append(card(proposal));
    nodes.push(list);
  }
  for (const [key, group] of [...spans].sort((a, b) => Number(a[0].split("-")[0]) - Number(b[0].split("-")[0]))) {
    const [from, to] = key.split("-").map(Number) as [number, number];
    const box = element("section", "memory-group");
    const head = element("div", "memory-group-head");
    head.append(element("strong", "", (from === to ? unit.replace(/s$/, "") + " " + from : unit + " " + from + " à " + to) + " · " +
      group.length + (group.length > 1 ? " propositions" : " proposition")));
    const all = button("Tout cocher", "memory-group-all", () => {
      const on = boxes.some(each => !each.checked);
      for (const each of boxes) each.checked = on;
      sync();
    });
    head.append(all);
    const list = element("ul", "memory-list");
    const boxes: HTMLInputElement[] = [];
    for (const proposal of group) {
      const node = card(proposal);
      const tick = element("input", "memory-pick");
      tick.type = "checkbox";
      tick.dataset.id = proposal.id;
      tick.setAttribute("aria-label", "Choisir cette proposition");
      tick.onchange = () => sync();
      boxes.push(tick);
      node.classList.add("memory-pickable");
      node.prepend(tick);
      list.append(node);
    }
    const actions = element("div", "memory-group-actions");
    const accept = button("Accepter la sélection", "memory-group-accept primary", () => void run(act.accept));
    const refuse = button("Refuser la sélection", "memory-group-refuse", () => void run(act.refuse));
    actions.append(accept, refuse);
    const sync = () => {
      const count = boxes.filter(each => each.checked).length;
      accept.disabled = refuse.disabled = !count;
      accept.textContent = "Accepter la sélection" + (count ? " (" + count + ")" : "");
      refuse.textContent = "Refuser la sélection" + (count ? " (" + count + ")" : "");
      all.textContent = boxes.every(each => each.checked) ? "Tout décocher" : "Tout cocher";
    };
    const run = async (done: (ids: string[]) => Promise<void>) => {
      accept.disabled = refuse.disabled = true;
      await done(boxes.filter(each => each.checked).map(each => each.dataset.id!));
    };
    sync();
    box.append(head, list, actions);
    nodes.push(box);
  }
  return nodes;
}

/** Several proposals accepted at once, without changes; those that need the page are left. */
export function acceptAll(memory: ConversationMemory, ids: string[], order: string[], about?: (proposal: MemoryProposal) => number | undefined) {
  for (const id of ids) {
    const proposal = memory.proposals.find(each => each.id === id);
    if (!proposal || ["consolidate", "split", "link"].includes(proposal.op)) continue;
    const at = about?.(proposal);
    acceptProposal(memory, id, order, undefined, at ? { about: at } : undefined);
  }
}

export function refuseAll(memory: ConversationMemory, ids: string[]) {
  for (const id of ids) refuseProposal(memory, id);
}

