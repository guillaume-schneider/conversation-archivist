import { capabilities, type Engine } from "../../engines/engine";
import {
  applyConsolidation, applyPass, consolidationItems, consolidationRequest, covers, liveItems, livePasses, memoryRequest, needsConsolidation, parseConsolidation,
  parsePass, parseVerdicts, passRooms, reviewTranches, tokensOf, undoPass, verifyConsolidation, verifyRequest,
  type ConversationMemory, type LineEntry, type MemoryPass, type PassOp, type ReviewScope
} from "../../data/memory";
import { openEngine, type EngineSession } from "./engines";
import { engineBudget, tokenCount } from "./memory-send";

/**
 * The passes (docs/memoire.md, « Comment elle se construit »): a moteur reads what the memory does
 * not cover yet, tranche by tranche, each fitting in what it reads, and returns operations; a
 * second request checks each statement against its passages; what stands is applied without
 * asking, and the coverage moves to the end of the tranche. Stopped or failed, the next pass goes
 * on from there. The same for the conversation's memory and the Analyste's.
 */

export interface RereadTarget {
  /** Of what is read, so that two runs on it do not go together. */
  id: string;
  /** What is read, in order. */
  line: () => Promise<LineEntry[]>;
  /** The memory as it is now. */
  memory: () => Promise<ConversationMemory | undefined>;
  /** What the moteur is asked to read, from `from` to `to` (excluded) of the line. */
  scope: (line: LineEntry[], from: number, to: number, memory: ConversationMemory | undefined) => Promise<ReviewScope>;
  save: (change: (memory: ConversationMemory) => void) => Promise<unknown>;
  changed: () => void;
  /** The Analyste's memory: what state of the conversation the passages of an operation were about. */
  about?: () => Promise<(op: PassOp) => number | undefined>;
}

export interface RereadPlan {
  /** The tranches left, from what the memory covers to the end. */
  tranches: { from: number; to: number; tokens: number }[];
  /** All that is sent, the instructions and the checks included, roughly. */
  tokens: number;
  /** Tokens for the items shown to each pass. */
  itemRoom: number;
}

const running = new Map<string, { at: number; of: number; stop: () => void }>();
/** What the last run said, by what it read: shown until the next one. */
const notes = new Map<string, string>();
/** Confirmations open: a redraw of the panel (a sync, an answer) keeps them open. */
const confirming = new Set<string>();

export function rereading(id: string): { at: number; of: number; stop: () => void } | undefined {
  return running.get(id);
}

export function passNote(id: string): string | undefined {
  return notes.get(id);
}

/** The tranches left for this moteur, from what the memory covers. */
export async function rereadPlan(target: RereadTarget, engine: Engine): Promise<RereadPlan> {
  const line = await target.line();
  const memory = await target.memory();
  // The room left beside the instructions, the items shown and « Où on en est », sent with each tranche.
  const bare = tokensOf(memoryRequest(await target.scope([], 0, 0, undefined)));
  const { itemRoom, room } = passRooms(engineBudget(engine), bare);
  const cut = reviewTranches(line, covers(memory, line), room);
  const items = Math.min(itemRoom, liveItems(memory).filter(item => item.state === "active").reduce((sum, item) => sum + tokensOf(item.text) + 16, 0));
  // A check reads the passages again: about a fifth of the tranche, said roughly.
  return { tranches: cut, itemRoom, tokens: cut.reduce((sum, tranche) => sum + tranche.tokens + bare + items + Math.round(tranche.tokens / 5) + 200, 0) };
}

const plural = (count: number, one: string, many: string) => count + " " + (count > 1 ? many : one);

/** What a pass did, in words. */
export function passSummary(pass: Pick<MemoryPass, "changes" | "unfound" | "refused" | "duplicates" | "wroteNow" | "kind">): string {
  const count = (op: string) => pass.changes.filter(change => change.op === op).length;
  if (pass.kind === "consolidation") {
    const merges = pass.changes.filter(change => change.op === "revise");
    const into = new Set(merges.map(change => change.by)).size;
    const done = [
      merges.length ? merges.length + " éléments fusionnés en " + into : "",
      count("aside") ? plural(count("aside"), "dépassé mis de côté", "dépassés mis de côté") : "",
      count("close") ? plural(count("close"), "question close", "questions closes") : ""
    ].filter(Boolean);
    return (done.length ? done.join(", ") : "rien de changé") + (pass.refused ? " ; écartés : " + plural(pass.refused, "jugé infidèle", "jugés infidèles") : "");
  }
  const done = [
    count("add") ? plural(count("add"), "ajouté", "ajoutés") : "",
    count("refine") ? plural(count("refine"), "précisé", "précisés") : "",
    count("revise") ? plural(count("revise"), "révisé", "révisés") : "",
    count("aside") ? plural(count("aside"), "mis de côté", "mis de côté") : "",
    count("close") ? plural(count("close"), "question close", "questions closes") : "",
    pass.wroteNow ? "« Où on en est » réécrit" : ""
  ].filter(Boolean);
  const set = [
    pass.unfound ? plural(pass.unfound, "sans passage retrouvé mot pour mot", "sans passage retrouvé mot pour mot") : "",
    pass.refused ? plural(pass.refused, "jugé infidèle à ses passages", "jugés infidèles à leurs passages") : "",
    pass.duplicates ? plural(pass.duplicates, "déjà là", "déjà là") : ""
  ].filter(Boolean);
  return (done.length ? done.join(", ") : "rien de changé") + (set.length ? " ; écartés : " + set.join(", ") : "");
}

/** Runs the passes left, one after the other; resolves to what to tell the person. */
export async function runReread(target: RereadTarget, engine: Engine, open: (engine: Engine) => EngineSession = openEngine): Promise<string> {
  if (running.has(target.id)) return "Une mise à jour est déjà en cours.";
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
  target.changed();
  const ask = async (request: string) => {
    session = open(engine);
    const outcome = await session.reply(request, () => {});
    await session.close().catch(() => {});
    session = undefined;
    return outcome;
  };
  try {
    const plan = await rereadPlan(target, engine);
    const line = await target.line();
    if (!plan.tranches.length) return "La mémoire couvre déjà tout.";
    state.of = plan.tranches.length;
    const passes: MemoryPass[] = [];
    let contradictions = 0;
    let split = false;
    const where = (index: number) => plan.tranches.length > 1 ? " (tranche " + (index + 1) + " sur " + plan.tranches.length + ")" : "";
    for (const [index, { from, to }] of plan.tranches.entries()) {
      if (stopped) break;
      state.at = index + 1;
      target.changed();
      const scope = { ...await target.scope(line, from, to, await target.memory()), itemRoom: plan.itemRoom };
      const outcome = await ask(memoryRequest(scope));
      if (outcome.status === "failed") return summary(passes, contradictions, split) + "« " + engine.name + " » n’a pas pu lire" + where(index) + " : " + outcome.reason + ". La prochaine mise à jour reprendra là.";
      if (outcome.status !== "done") break;
      const parsed = parsePass(outcome.markdown ?? "", scope, engine.name);
      // The check: only what is faithful to its passages is applied.
      let verdicts: boolean[] = [];
      if (parsed.ops.length) {
        const checked = await ask(verifyRequest(parsed.ops, scope));
        if (checked.status === "failed") return summary(passes, contradictions, split) + "« " + engine.name + " » n’a pas pu vérifier" + where(index) + " : " + checked.reason + ". La prochaine mise à jour reprendra là.";
        if (checked.status !== "done") break;
        verdicts = parseVerdicts(checked.markdown ?? "", parsed.ops.length);
      }
      const kept = parsed.ops.filter((_, at) => verdicts[at]);
      const about = await target.about?.();
      await target.save(memory => {
        const before = memory.proposals.filter(proposal => proposal.contradicts && proposal.state === "open" && !proposal.deleted).length;
        passes.push(applyPass(memory, kept, {
          engine: engine.name, span: [from + 1, to], upTo: line[to - 1]!.id, order: line.map(entry => entry.id),
          unfound: parsed.unfound, refused: parsed.ops.length - kept.length, ...(about ? { about } : {}), ...(parsed.now ? { now: parsed.now } : {})
        }));
        contradictions += memory.proposals.filter(proposal => proposal.contradicts && proposal.state === "open" && !proposal.deleted).length - before;
        if (parsed.split && !memory.proposals.some(proposal => proposal.op === "split" && proposal.state !== "accepted" && !proposal.deleted && proposal.messageId === parsed.split!.messageId)) {
          memory.proposals.push(parsed.split);
          split = true;
        }
      });
      target.changed();
    }
    const done = summary(passes, contradictions, split);
    if (passes.length < plan.tranches.length) return done + "Arrêtée après " + plural(passes.length, "tranche", "tranches") + " sur " + plan.tranches.length + " : la prochaine mise à jour reprendra là.";
    // Too many items: read again alone, merged or set aside, checked the same way.
    let consolidated = "";
    if (!stopped && needsConsolidation(await target.memory())) {
      const items = consolidationItems(await target.memory(), Math.min(plan.itemRoom * 2, Math.floor(engineBudget(engine) / 2)));
      const outcome = await ask(consolidationRequest(items));
      const ops = outcome.status === "done" ? parseConsolidation(outcome.markdown ?? "", items) : [];
      const checked = ops.length ? await ask(verifyConsolidation(ops, items)) : undefined;
      if (checked?.status === "done") {
        const verdicts = parseVerdicts(checked.markdown ?? "", ops.length);
        const kept = ops.filter((_, at) => verdicts[at]);
        await target.save(memory => {
          const pass = applyConsolidation(memory, kept, { engine: engine.name, order: line.map(entry => entry.id), refused: ops.length - kept.length });
          if (pass?.changes.length) consolidated = " Consolidée : " + passSummary(pass) + ".";
        });
        target.changed();
      }
    }
    return (done.trim() + consolidated).trim() || "Mémoire à jour.";
  } catch (error) {
    return "Mise à jour impossible : " + (error instanceof Error ? error.message : String(error));
  } finally {
    await session?.close().catch(() => {});
    running.delete(target.id);
    target.changed();
  }
}

function summary(passes: MemoryPass[], contradictions: number, split: boolean): string {
  if (!passes.length) return "";
  const all = { changes: passes.flatMap(pass => pass.changes), unfound: passes.reduce((sum, pass) => sum + pass.unfound, 0),
    refused: passes.reduce((sum, pass) => sum + pass.refused, 0), duplicates: passes.reduce((sum, pass) => sum + pass.duplicates, 0),
    ...(passes.some(pass => pass.wroteNow) ? { wroteNow: true as const } : {}) };
  const span = passes.at(-1)!.span[1];
  return "Lue jusqu’au message " + span + " : " + passSummary(all) + "." +
    (contradictions ? " " + plural(contradictions, "changement touche une note épinglée", "changements touchent des notes épinglées") + " : à examiner." : "") +
    (split ? " La conversation semble changer de sujet : à examiner." : "") + " ";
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
 * « Mettre à jour la mémoire »: the button, then, for a moteur off this machine, what it will cost
 * before anything is sent (tranches, tokens); under way, its progress and « Arrêter ».
 */
export function rereadControl(target: RereadTarget, engine: Engine | undefined, memory: ConversationMemory | undefined, line: { id: string }[],
  say: HTMLElement, redraw: () => void, what = "la conversation"): HTMLElement {
  const box = element("div", "memory-reread");
  const busy = rereading(target.id);
  if (busy) {
    box.append(element("span", "memory-reread-progress", "Mise à jour" + (busy.of ? " : tranche " + busy.at + " sur " + busy.of : "") + "…"),
      button("Arrêter", "memory-reread-stop", () => busy.stop(), "La prochaine mise à jour reprendra à la tranche suivante"));
    return box;
  }
  const said = notes.get(target.id);
  if (said) box.append(element("p", "memory-reread-note", said));
  if (!engine) return box;
  const covered = covers(memory, line);
  const start = button("Mettre à jour la mémoire", "memory-reread-open", () => ask(),
    covered >= line.length ? "La mémoire couvre déjà tout " + what : "« " + engine.name + " » lit " + what + " depuis le message " + (covered + 1) + ", par tranches");
  start.disabled = covered >= line.length;
  box.append(start);
  const go = () => {
    confirming.delete(target.id);
    say.textContent = "« " + engine.name + " » lit " + what + "…";
    void runReread(target, engine).then(redraw);
    redraw();
  };
  // Off this machine, nothing is sent before « Lancer »: what it costs first.
  const ask = () => capabilities(engine).leavesDevice ? void confirm().catch(error => {
    confirming.delete(target.id);
    start.disabled = false;
    say.textContent = "Mise à jour impossible : " + (error instanceof Error ? error.message : String(error));
  }) : go();
  if (confirming.has(target.id)) ask();
  async function confirm() {
    confirming.add(target.id);
    start.disabled = true;
    const plan = await rereadPlan(target, engine!);
    const sizes = plan.tranches.map(tranche => tranche.to - tranche.from);
    const each = Math.round(sizes.reduce((sum, n) => sum + n, 0) / Math.max(1, sizes.length));
    const card = element("div", "memory-reread-confirm");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Mettre à jour la mémoire");
    card.append(element("p", "memory-reread-title", "Mettre à jour la mémoire avec « " + engine!.name + " »"));
    const left = plan.tranches.length;
    if (!left) card.append(element("p", "memory-hint", "La mémoire couvre déjà tout."));
    else {
      card.append(element("p", "", (left > 1 ? left + " tranches d’environ " + each + " messages" : "Une tranche de " + each + (each > 1 ? " messages" : " message")) +
        ", ≈ " + tokenCount(plan.tokens) + " tokens envoyés en tout, la mémoire, les consignes et la vérification comprises."));
      card.append(element("p", "memory-hint", "Envoyé à une API, hors de cette machine : ces tokens peuvent être facturés. " +
        "Ce qui tient appuyé sur ses passages entre dans la mémoire ; chaque passe pourra être annulée."));
    }
    const actions = element("div", "memory-actions");
    const launch = button("Lancer", "memory-reread-go primary", () => { card.remove(); go(); });
    launch.disabled = !left;
    actions.append(launch, button("Annuler", "memory-reread-cancel", () => { confirming.delete(target.id); card.remove(); start.disabled = false; start.focus(); }));
    card.append(actions);
    if (!box.isConnected && !start.isConnected) return;
    box.append(card);
    launch.focus();
  }
  return box;
}

/** « Dernières passes »: each with what it changed, and « Annuler ». */
export function passesSection(memory: ConversationMemory | undefined, save: (change: (memory: ConversationMemory) => void) => Promise<unknown>, unit = "messages"): HTMLElement | undefined {
  const passes = livePasses(memory).slice(0, 12);
  if (!passes.length) return undefined;
  const fold = element("details", "memory-passes memory-fold");
  fold.append(element("summary", "", "Dernières passes · " + passes.length));
  fold.append(element("p", "memory-hint", "Chacune peut être annulée : ce qu’elle a changé revient comme avant, sauf ce que vous avez corrigé depuis."));
  const list = element("ul", "memory-list");
  for (const pass of passes) {
    const row = element("li", "memory-item memory-pass");
    if (pass.undone) row.dataset.state = "undone";
    const top = element("div", "memory-item-top");
    const when = new Date(pass.createdAt);
    top.append(element("span", "memory-kind", pass.kind === "consolidation" ? "Consolidation" : (pass.span[0] === pass.span[1] ? unit.replace(/s$/, "") + " " + pass.span[0] : unit[0]!.toUpperCase() + unit.slice(1) + " " + pass.span[0] + " à " + pass.span[1])),
      element("span", "memory-by", "« " + pass.engine + " », " + when.toLocaleDateString("fr-FR") + " " + when.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })));
    if (pass.undone) top.append(element("span", "memory-state", "Annulée"));
    row.append(top, element("p", "memory-text", passSummary(pass)));
    if (!pass.undone && pass.changes.length) {
      const actions = element("div", "memory-actions");
      actions.append(button("Annuler", "memory-pass-undo", () => void save(next => { undoPass(next, pass.id); }), "Ce que cette passe a changé revient comme avant"));
      row.append(actions);
    }
    list.append(row);
  }
  fold.append(list);
  return fold;
}
