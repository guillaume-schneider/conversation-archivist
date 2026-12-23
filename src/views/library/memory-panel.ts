import type { Engine } from "../../engines/engine";
import { accompany, accompanying, listFils, type Fil } from "../../data/fils";
import { conversationLine } from "../../data/held-conversations";
import {
  changedMemory, covers, holderLabel, isPinned, kindLabel, liveItems, MEMORY_KINDS, newItem, openProposals, removeItem, touchItem,
  type ConversationMemory, type MemoryItem, type MemoryKind
} from "../../data/memory";
import type { StoredArchive } from "../../data/schema";
import { readArchive, updateArchive } from "../../data/store";
import { plannedSend, tokenCount } from "./memory-send";

/**
 * « Mémoire » beside a conversation (docs/memoire.md): what a machine understood of it, what a
 * moteur that keeps no dialogue receives, and the changes proposed, each with its reason, made only
 * once the person accepts them. Items written here by the person are theirs: no confirmation.
 * Beside it, apart, what the person retained of the conversation (brins, fils linked): knowledge,
 * which the memory neither holds nor changes, sent next to it under its own name.
 */

export interface MemoryPanelContext {
  key: string;
  /** The reader's shadow root: a source is shown by its message. */
  root: ShadowRoot;
  /** The moteur « Répondre » would send to. */
  engine: () => Engine | undefined;
  /** A change was saved: the backup and the other browsers are told. */
  changed: () => void;
  /** « Nouvelle conversation », by hand: from the memory. */
  split?: (archive: StoredArchive) => void;
  /** Extra parts of the panel (proposals), drawn before the items. */
  extras?: (archive: StoredArchive, line: { id: string }[], save: SaveMemory, redraw: () => void) => Promise<HTMLElement[]>;
  /** Proposals waiting, counted at each drawing: shown on the button that opens the panel. */
  waiting?: (count: number) => void;
}

export type SaveMemory = (change: (memory: ConversationMemory, archive: StoredArchive) => void) => Promise<StoredArchive | undefined>;
/** A change of either memory, the conversation's or the Analyste's, saved. */
export type SaveItems = (change: (memory: ConversationMemory) => void) => Promise<unknown>;

let open: { key: string; close: () => void } | undefined;

export function closeMemoryPanel() {
  open?.close();
}

export function memoryPanelOpen(key?: string) {
  return !!open && (key === undefined || open.key === key);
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

/** The messages an item comes from, each a link to its place in the reading. */
export function sourceLinks(ids: string[], line: { id: string }[], root: ShadowRoot): HTMLElement | undefined {
  const numbers = ids.map(id => ({ id, n: line.findIndex(message => message.id === id) + 1 })).filter(each => each.n > 0);
  if (!numbers.length) return undefined;
  const box = element("span", "memory-sources", numbers.length > 1 ? "messages " : "message ");
  numbers.forEach(({ id, n }, index) => {
    if (index) box.append(", ");
    box.append(button(String(n), "memory-source", () => {
      root.getElementById(id)?.scrollIntoView?.({ block: "start" });
    }, "Aller au message " + n));
  });
  return box;
}

export async function openMemoryPanel(panel: HTMLElement, context: MemoryPanelContext): Promise<void> {
  if (open?.key === context.key && !panel.hidden) {
    closeMemoryPanel();
    return;
  }
  closeMemoryPanel();
  const back = document.activeElement as HTMLElement | null;
  const bar = panel.parentElement?.querySelector<HTMLElement>(".reader-bar");
  const place = () => document.body.style.setProperty("--reader-bar-height", (bar?.offsetHeight ?? 0) + "px");
  place();
  const fit = () => { if (innerWidth > 780) panel.style.height = Math.max(240, innerHeight - panel.getBoundingClientRect().top) + "px"; };
  addEventListener("scroll", fit, { passive: true });
  addEventListener("resize", fit);
  open = {
    key: context.key,
    close: () => {
      removeEventListener("scroll", fit);
      removeEventListener("resize", fit);
      panel.hidden = true;
      panel.replaceChildren();
      panel.style.removeProperty("height");
      document.body.classList.remove("memory-open");
      document.body.style.removeProperty("--reader-bar-height");
      open = undefined;
      if (back?.isConnected) back.focus();
    }
  };
  document.body.classList.add("memory-open");
  panel.hidden = false;
  await drawMemory(panel, context);
  fit();
  panel.querySelector<HTMLElement>(".memory-close")?.focus();
}

/** Saves a change of the memory in the archive, in one transaction. */
export function memorySaver(key: string, changed: () => void): SaveMemory {
  return async change => {
    let saved: StoredArchive | undefined;
    await updateArchive(key, archive => {
      archive.memory = changedMemory(archive.memory, memory => change(memory, archive));
      saved = archive;
      return true;
    });
    if (saved) changed();
    return saved;
  };
}

/**
 * Fils an earlier version linked in the memory (`links`), moved onto the fils, where the person's
 * knowledge is kept: making the memory again would lose them. Done once, when the memory is opened.
 */
export async function moveMemoryLinks(key: string, changed: () => void): Promise<void> {
  const archive = await readArchive(key);
  const links = archive?.memory?.links ?? [];
  if (!links.length) return;
  const known = new Set((await listFils()).map(fil => fil.id));
  for (const id of links) if (known.has(id)) await accompany(id, key, true);
  await memorySaver(key, changed)(memory => { delete memory.links; });
}

/** Each drawing of the panel, numbered: one begun earlier and done later does not replace a newer one. */
let drawings = 0;

export async function drawMemory(panel: HTMLElement, context: MemoryPanelContext): Promise<void> {
  const drawing = ++drawings;
  await moveMemoryLinks(context.key, context.changed).catch(() => {});
  const archive = await readArchive(context.key);
  if (!archive || open?.key !== context.key) return;
  const origin = archive.conversation.continues ? await readArchive(archive.conversation.continues.key) : undefined;
  const line = conversationLine(archive, origin);
  const redraw = () => void drawMemory(panel, context);
  const save: SaveMemory = async change => {
    const saved = await memorySaver(context.key, context.changed)(change);
    redraw();
    return saved;
  };
  const memory = archive.memory;
  const items = liveItems(memory);
  const active = items.filter(item => item.state === "active");
  const others = items.filter(item => item.state !== "active");

  const head = element("header", "memory-head");
  head.append(element("strong", "panel-title", "Mémoire de la conversation"), button("×", "memory-close panel-close", closeMemoryPanel, "Fermer"));
  head.querySelector(".memory-close")!.setAttribute("aria-label", "Fermer");

  // Items: active first; the others folded; the form behind « + Ajouter ».
  const itemsBox = element("section", "memory-items");
  const add = addForm(save);
  const itemsHead = element("div", "memory-section-head");
  const adding = button("+ Ajouter", "memory-add-open", () => {
    add.hidden = !add.hidden;
    adding.setAttribute("aria-expanded", String(!add.hidden));
    if (!add.hidden) add.querySelector("textarea")?.focus();
  }, "Écrire ce qui doit rester su : une décision, une contrainte, une préférence…");
  adding.setAttribute("aria-expanded", "false");
  itemsHead.append(element("h3", "", "Éléments" + (active.length ? " · " + active.length : "")), adding);
  itemsBox.append(itemsHead);
  add.hidden = active.length > 0;
  if (!add.hidden) adding.setAttribute("aria-expanded", "true");
  if (!active.length) itemsBox.append(element("p", "memory-empty", "Rien encore. Notez ce qui doit rester su de cette conversation : une décision, une contrainte, une préférence. Ce que vous écrivez ici est à vous : rien à confirmer."));
  itemsBox.append(add);
  const list = element("ul", "memory-list");
  const from = (item: MemoryItem) => { const links = sourceLinks(item.sources, line, context.root); return links ? [links] : []; };
  for (const item of active) list.append(itemRow(item, from, save));
  if (active.length) itemsBox.append(list);
  const covered = covers(memory, line);
  if (covered) itemsBox.append(element("p", "memory-covered", (covered > 1 ? "Couvre les messages 1 à " + covered + " : ils peuvent" : "Couvre le message 1 : il peut") +
    " ne plus partir sans qu’on vous le demande."));
  if (others.length) {
    const fold = element("details", "memory-others");
    fold.append(element("summary", "", "Remplacés, mis de côté, clos · " + others.length));
    const rest = element("ul", "memory-list");
    for (const item of others) rest.append(itemRow(item, from, save));
    fold.append(rest);
    itemsBox.append(fold);
  }

  // What waits for the person first, then what the memory holds; apart, what the person retained.
  // Read before « À examiner » is built: its controls are put in place as soon as they are made.
  const fils = await listFils();
  const status = await sendSection(archive, origin, context.engine());
  const extras = context.extras ? await context.extras(archive, line, save, redraw) : [];
  const knowledge = knowledgeSection(archive, line, context.root, fils, async (fil, on) => {
    await accompany(fil.id, context.key, on);
    context.changed();
    redraw();
  });
  if (open?.key !== context.key || drawing !== drawings) return;
  const body = element("div", "memory-body");
  const conversation = element("div", "memory-conversation");
  const now = nowSection(memory, ids => sourceLinks(ids, line, context.root));
  conversation.append(status, ...extras, ...(now ? [now] : []), itemsBox, knowledge);
  if (context.split && (active.length || (archive.brins ?? []).some(brin => !brin.deleted))) {
    const foot = element("p", "memory-foot");
    foot.append("Un nouveau sujet ? ", button("Ouvrir une conversation avec cette mémoire", "memory-split", () => context.split!(archive),
      "Une nouvelle conversation dont le premier message reprend les éléments actifs et les brins"));
    conversation.append(foot);
  }
  // On the bar's « Mémoire »: what waits for the person.
  context.waiting?.(openProposals(memory).length);
  body.append(conversation);
  const scroll = panel.querySelector(".memory-body")?.scrollTop ?? 0;
  panel.replaceChildren(head, body);
  body.scrollTop = scroll;
}

/** « Où on en est »: the present state, as the last pass rewrote it, each line with its messages. None before a pass. */
export function nowSection(memory: ConversationMemory | undefined, from: (ids: string[]) => HTMLElement | undefined): HTMLElement | undefined {
  const lines = memory?.now?.lines ?? [];
  if (!lines.length) return undefined;
  const box = element("section", "memory-now");
  const head = element("div", "memory-section-head");
  head.append(element("h3", "", "Où on en est"));
  const list = element("ul", "memory-now-lines");
  for (const line of lines) {
    const row = element("li", "", line.text);
    const links = from(line.sources);
    if (links) row.append(" ", links);
    list.append(row);
  }
  box.append(head, list, element("p", "memory-hint", "Réécrit à chaque mise à jour, d’après les derniers messages lus."));
  return box;
}

const states: Record<string, string> = { replaced: "Remplacé", aside: "Mis de côté", closed: "Clos" };

/** An item, with what it comes from (`from`), and its gestures: no confirmation, they are the person's. */
export function itemRow(item: MemoryItem, from: (item: MemoryItem) => Node[], save: SaveItems): HTMLElement {
  const row = element("li", "memory-item");
  row.dataset.state = item.state;
  const top = element("div", "memory-item-top");
  top.append(element("span", "memory-kind", kindLabel(item.kind)));
  if (item.state !== "active") top.append(element("span", "memory-state", states[item.state] ?? ""));
  if (item.holder) top.append(element("span", "memory-holder", holderLabel(item.holder)));
  if (isPinned(item)) {
    const pin = element("span", "memory-by memory-pinned", "épinglé");
    pin.title = "Écrit ou corrigé par vous : une mise à jour ne le change pas";
    top.append(pin);
  }
  else if (item.by === "engine") top.append(element("span", "memory-by", "lu par la machine"));
  const text = element("p", "memory-text", item.text);
  const actions = element("div", "memory-actions");
  top.append(...from(item));
  actions.append(button("Modifier", "memory-edit", () => {
    const field = element("textarea", "memory-field");
    field.value = item.text;
    field.rows = Math.min(8, Math.max(2, Math.ceil(item.text.length / 50)));
    const kind = kindSelect(item.kind);
    const done = button("Enregistrer", "memory-save primary", () => void save(memory => {
      // Corrected by the person: no pass changes it any more.
      touchItem(memory, item.id, { text: field.value, kind: kind.value as MemoryKind, pinned: true });
    }));
    const cancel = button("Annuler", "memory-cancel", () => row.replaceWith(itemRow(item, from, save)));
    const editing = element("div", "memory-editing");
    const buttons = element("div", "memory-actions");
    buttons.append(done, cancel);
    editing.append(kind, field, buttons);
    text.replaceWith(editing);
    actions.remove();
    field.focus();
  }));
  if (item.state === "active") actions.append(button("Mettre de côté", "memory-aside", () => void save(memory => { touchItem(memory, item.id, { state: "aside" }); }),
    "Ne l’envoie plus ; il reste dans la mémoire"));
  else actions.append(button("Remettre", "memory-restore", () => void save(memory => { touchItem(memory, item.id, { state: "active", pinned: true }); }),
    "L’envoie de nouveau"));
  actions.append(button("Supprimer", "memory-remove", () => void save(memory => removeItem(memory, item.id))));
  row.append(top, text, actions);
  return row;
}

function kindSelect(selected: MemoryKind = "decision"): HTMLSelectElement {
  const select = element("select", "memory-kind-select");
  select.setAttribute("aria-label", "Nature");
  for (const { kind, label } of MEMORY_KINDS) {
    const option = element("option", "", label);
    option.value = kind;
    option.selected = kind === selected;
    select.append(option);
  }
  return select;
}

export function addForm(save: SaveItems): HTMLElement {
  const form = element("form", "memory-add");
  const kind = kindSelect();
  const field = element("textarea", "memory-field");
  field.rows = 2;
  field.placeholder = "Ce qui doit rester su, en une phrase";
  field.setAttribute("aria-label", "Nouvel élément");
  const add = element("button", "memory-add-button primary", "Ajouter");
  add.type = "submit";
  const row = element("div", "memory-add-row");
  row.append(kind, add);
  form.append(field, row);
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!field.value.trim()) return field.focus();
    const item = newItem({ kind: kind.value as MemoryKind, text: field.value });
    void save(memory => { memory.items.push(item); });
  });
  return form;
}

/**
 * « Ce que vous en avez retenu »: the brins of the conversation and the fils linked to it. The
 * person's knowledge, not the memory: it goes beside the memory, under its own name, and making the
 * memory again changes none of it.
 */
function knowledgeSection(archive: StoredArchive, line: { id: string }[], root: ShadowRoot, fils: Fil[], link: (fil: Fil, on: boolean) => Promise<void>): HTMLElement {
  const box = element("section", "memory-knowledge");
  const head = element("div", "memory-section-head");
  head.append(element("h3", "", "Ce que vous en avez retenu"));
  box.append(head, element("p", "memory-hint", "Vos brins et les fils liés : ce que vous tenez pour établi. Ce n’est pas la mémoire : il part à côté d’elle, sous son nom, et la refaire n’en change rien."),
    brinsSection(archive, line, root), filsSection(archive, fils, link));
  return box;
}

function brinsSection(archive: StoredArchive, line: { id: string }[], root: ShadowRoot): HTMLElement {
  const brins = (archive.brins ?? []).filter(brin => !brin.deleted);
  const box = element("details", "memory-brins memory-fold");
  box.append(element("summary", "", "Brins retenus" + (brins.length ? " · " + brins.length : "")));
  box.append(element("p", "memory-hint", brins.length
    ? "Quand leur message ne part plus, ils partent mot pour mot."
    : "Les passages que vous retenez dans la conversation partiront mot pour mot quand leur message ne partira plus."));
  const list = element("ul", "memory-list");
  for (const brin of brins.slice(0, 40)) {
    const row = element("li", "memory-item memory-brin");
    const text = brin.markdown.trim();
    row.append(element("p", "memory-text", text.length > 280 ? text.slice(0, 280) + "…" : text));
    const sources = sourceLinks([brin.messageId], line, root);
    if (sources) row.append(sources);
    list.append(row);
  }
  if (brins.length) box.append(list);
  return box;
}

/** « Fils liés »: those the person set beside the conversation; validated ones go, those to check said so. */
function filsSection(archive: StoredArchive, fils: Fil[], link: (fil: Fil, on: boolean) => Promise<void>): HTMLElement {
  const linked = accompanying(fils, archive.key);
  const ids = new Set(linked.map(fil => fil.id));
  const box = element("details", "memory-fils memory-fold");
  box.open = linked.length > 0;
  box.append(element("summary", "", "Fils liés" + (linked.length ? " · " + linked.length : "")));
  box.append(element("p", "memory-hint", "Leur énoncé part avec ce qu’un moteur reçoit de cette conversation : validé, ou signalé « à vérifier »."));
  const list = element("ul", "memory-list");
  for (const fil of linked) {
    const row = element("li", "memory-item memory-fil");
    row.append(element("p", "memory-text", fil.statement));
    const actions = element("div", "memory-actions");
    actions.append(button("Délier", "memory-unlink", () => void link(fil, false)));
    row.append(actions);
    list.append(row);
  }
  if (linked.length) box.append(list);
  const candidates = fils.filter(fil => !ids.has(fil.id) && fil.status !== "dropped" && fil.status !== "replaced")
    .sort((a, b) => Number((b.folderId ?? "") === (archive.folderId ?? "")) - Number((a.folderId ?? "") === (archive.folderId ?? "")));
  if (candidates.length) {
    const pick = element("select", "memory-link-select");
    pick.setAttribute("aria-label", "Fil à relier");
    pick.append(Object.assign(element("option", "", "Relier un fil…"), { value: "" }));
    for (const fil of candidates.slice(0, 80)) pick.append(Object.assign(element("option", "", fil.statement.slice(0, 90)), { value: fil.id }));
    pick.addEventListener("change", () => {
      const fil = candidates.find(each => each.id === pick.value);
      if (fil) void link(fil, true);
    });
    box.append(pick);
  }
  return box;
}

/** « Ce qui part »: for the moteur chosen, what it would receive now, and how full it is. */
async function sendSection(archive: StoredArchive, origin: StoredArchive | undefined, engine: Engine | undefined): Promise<HTMLElement> {
  const box = element("section", "memory-status");
  const title = element("p", "memory-status-title");
  box.append(title);
  if (!engine) {
    title.textContent = "Ce qui part";
    box.append(element("p", "memory-hint", "Choisissez qui répond sous la conversation pour voir ce qu’il recevrait."));
    return box;
  }
  if (engine.kind === "relay") {
    title.textContent = "Pour « " + engine.name + " »";
    box.append(element("p", "memory-hint", "Un site garde sa propre conversation : il reçoit en un message ce qu’il n’en a pas vu."));
    return box;
  }
  const plan = await plannedSend(engine, archive, origin, "");
  title.textContent = "Pour « " + engine.name + " » : " + (!plan.cut ? "toute la conversation part" : "les " + plan.kept + " derniers messages et la mémoire");
  box.dataset.state = !plan.cut ? "whole" : plan.uncovered ? "ask" : "covered";
  const meter = element("div", "memory-meter");
  const fill = element("span");
  const share = Math.min(1, plan.tokens / plan.budget);
  fill.style.width = Math.max(2, Math.round(share * 100)) + "%";
  meter.append(fill);
  meter.setAttribute("role", "meter");
  meter.setAttribute("aria-valuemin", "0");
  meter.setAttribute("aria-valuemax", String(plan.budget));
  meter.setAttribute("aria-valuenow", String(plan.tokens));
  meter.setAttribute("aria-label", "Place prise dans ce que le moteur lit");
  box.append(meter, element("p", "memory-plan", "≈ " + tokenCount(plan.tokens) + " tokens sur " + tokenCount(plan.budget) +
    (!plan.cut ? "." : ". Les " + plan.cut + " premiers messages ne partent pas" +
      (plan.uncovered ? " ; la mémoire n’en couvre pas " + plan.uncovered + " : on vous le demandera à l’envoi." : " : la mémoire les couvre."))));
  const before = [plan.memoryText, plan.knowledgeText, plan.recalledText].filter(Boolean).join("\n\n");
  if (before) {
    const fold = element("details", "memory-preview");
    fold.append(element("summary", "", "Voir ce qui part avant les messages"), element("pre", "", before));
    box.append(fold);
  }
  return box;
}
