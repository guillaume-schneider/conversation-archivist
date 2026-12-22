import type { Engine } from "../../engines/engine";
import { conversationLine } from "../../data/held-conversations";
import {
  changedMemory, covers, kindLabel, liveItems, MEMORY_KINDS, newItem, openProposals, removeItem, touchItem,
  type ConversationMemory, type MemoryItem, type MemoryKind
} from "../../data/memory";
import type { StoredArchive } from "../../data/schema";
import { readArchive, updateArchive } from "../../data/store";
import { plannedSend, tokenCount } from "./memory-send";
import { markTab } from "./reader-panels";

/**
 * « Mémoire » beside a conversation (docs/memoire.md): what Brinfolio knows of it, what a moteur
 * that keeps no dialogue receives, and the changes proposed, each with its reason, made only
 * once the person accepts them. Items written here by the person are theirs: no confirmation.
 */

export interface MemoryPanelContext {
  key: string;
  /** The reader's shadow root: a source is shown by its message. */
  root: ShadowRoot;
  /** The moteur « Répondre » would send to. */
  engine: () => Engine | undefined;
  /** A change was saved: the backup and the other browsers are told. */
  changed: () => void;
  /** « En faire un fil », by hand: the fil made, its id. */
  itemFil?: (item: MemoryItem, archive: StoredArchive) => Promise<string>;
  /** « Nouvelle conversation », by hand: from the memory. */
  split?: (archive: StoredArchive) => void;
  /** In place of the title: the reader's tabs (Analyste, Mémoire). */
  tabs?: () => HTMLElement;
  /** Extra parts of the panel (proposals, fils), drawn after the items. */
  extras?: (archive: StoredArchive, line: { id: string }[], save: SaveMemory, redraw: () => void) => Promise<HTMLElement[]>;
  /** The Analyste's own memory, its section beside the conversation's; none without a dialogue. */
  analyst?: (redraw: () => void) => Promise<{ node: HTMLElement; waiting: number } | undefined>;
}

type MemoryPart = "conversation" | "analyst";
/** The part shown, by conversation, while the page is open. */
const parts = new Map<string, MemoryPart>();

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

export async function drawMemory(panel: HTMLElement, context: MemoryPanelContext): Promise<void> {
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
  const tabs = context.tabs?.();
  head.append(tabs ?? element("strong", "panel-title", "Mémoire"), button("×", "memory-close panel-close", closeMemoryPanel, "Fermer"));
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
  const toFil = context.itemFil && (async (item: MemoryItem) => {
    const filId = await context.itemFil!(item, archive);
    await save(memory => { touchItem(memory, item.id, { filId }); });
  });
  const from = (item: MemoryItem) => { const links = sourceLinks(item.sources, line, context.root); return links ? [links] : []; };
  for (const item of active) list.append(itemRow(item, from, save, toFil));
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

  // What waits for the person first, then what the memory holds, then what goes with it.
  const extras = context.extras ? await context.extras(archive, line, save, redraw) : [];
  const status = await sendSection(archive, origin, context.engine());
  const analyst = context.analyst ? await context.analyst(redraw) : undefined;
  if (open?.key !== context.key) return;
  const body = element("div", "memory-body");
  const conversation = element("div", "memory-conversation");
  conversation.append(status, ...extras.filter(node => node.classList.contains("memory-review")), itemsBox, brinsSection(archive, line, context.root),
    ...extras.filter(node => !node.classList.contains("memory-review")));
  if (context.split && (active.length || (archive.brins ?? []).some(brin => !brin.deleted))) {
    const foot = element("p", "memory-foot");
    foot.append("Un nouveau sujet ? ", button("Ouvrir une conversation avec cette mémoire", "memory-split", () => context.split!(archive),
      "Une nouvelle conversation dont le premier message reprend les éléments actifs et les brins"));
    conversation.append(foot);
  }
  // Two memories, when the Analyste has a dialogue: the conversation's, and its own, one at a time.
  const waiting = openProposals(memory).length;
  markTab(tabs, "memory", waiting + (analyst?.waiting ?? 0));
  if (analyst) {
    // Opened on what waits; then it stays where the person is, an accepted proposal or not.
    const shown = parts.get(context.key) ?? (!waiting && analyst.waiting ? "analyst" : "conversation");
    parts.set(context.key, shown);
    const switcher = element("div", "memory-switch");
    switcher.setAttribute("role", "group");
    switcher.setAttribute("aria-label", "Mémoire de");
    const choice = (part: MemoryPart, label: string, count: number, title: string) => {
      const node = button(label, "memory-switch-" + part, () => {
        parts.set(context.key, part);
        redraw();
      }, title);
      node.setAttribute("aria-pressed", String(part === shown));
      if (count) node.append(element("span", "memory-switch-count", String(count)));
      return node;
    };
    switcher.append(
      choice("conversation", "Conversation", waiting, "Ce qui part avec la conversation, quel que soit le moteur"),
      choice("analyst", "Analyste", analyst.waiting, "Ce que l’analyse a établi, dans son propre dialogue"));
    body.append(switcher, shown === "analyst" ? analyst.node : conversation);
  } else body.append(conversation);
  const scroll = panel.querySelector(".memory-body")?.scrollTop ?? 0;
  panel.replaceChildren(head, body);
  body.scrollTop = scroll;
}

const states: Record<string, string> = { replaced: "Remplacé", aside: "Mis de côté", closed: "Clos" };

/** An item, with what it comes from (`from`), and its gestures: no confirmation, they are the person's. */
export function itemRow(item: MemoryItem, from: (item: MemoryItem) => Node[], save: SaveItems, toFil?: (item: MemoryItem) => Promise<void>): HTMLElement {
  const row = element("li", "memory-item");
  row.dataset.state = item.state;
  const top = element("div", "memory-item-top");
  top.append(element("span", "memory-kind", kindLabel(item.kind)));
  if (item.state !== "active") top.append(element("span", "memory-state", states[item.state] ?? ""));
  if (item.by === "engine") top.append(element("span", "memory-by", "proposé, accepté"));
  if (item.filId) top.append(element("span", "memory-by", "devenu un fil"));
  const text = element("p", "memory-text", item.text);
  const actions = element("div", "memory-actions");
  top.append(...from(item));
  actions.append(button("Modifier", "memory-edit", () => {
    const field = element("textarea", "memory-field");
    field.value = item.text;
    field.rows = Math.min(8, Math.max(2, Math.ceil(item.text.length / 50)));
    const kind = kindSelect(item.kind);
    const done = button("Enregistrer", "memory-save primary", () => void save(memory => {
      touchItem(memory, item.id, { text: field.value, kind: kind.value as MemoryKind });
    }));
    const cancel = button("Annuler", "memory-cancel", () => row.replaceWith(itemRow(item, from, save, toFil)));
    const editing = element("div", "memory-editing");
    const buttons = element("div", "memory-actions");
    buttons.append(done, cancel);
    editing.append(kind, field, buttons);
    text.replaceWith(editing);
    actions.remove();
    field.focus();
  }));
  if (toFil && item.state === "active" && !item.filId) actions.append(button("En faire un fil", "memory-to-fil", () => void toFil(item),
    "Le garder comme savoir établi du dossier, validé : il sert alors dans toutes ses conversations"));
  if (item.state === "active") actions.append(button("Mettre de côté", "memory-aside", () => void save(memory => { touchItem(memory, item.id, { state: "aside" }); }),
    "Ne l’envoie plus ; il reste dans la mémoire"));
  else actions.append(button("Remettre", "memory-restore", () => void save(memory => { touchItem(memory, item.id, { state: "active" }); }),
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

function brinsSection(archive: StoredArchive, line: { id: string }[], root: ShadowRoot): HTMLElement {
  const brins = (archive.brins ?? []).filter(brin => !brin.deleted);
  const box = element("details", "memory-brins memory-fold");
  box.append(element("summary", "", "Brins retenus" + (brins.length ? " · " + brins.length : "")));
  box.append(element("p", "memory-hint", brins.length
    ? "Ils en font partie d’office : quand leur message ne part plus, ils partent mot pour mot."
    : "Les passages que vous retenez dans la conversation en feront partie d’office."));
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
  if (plan.memoryText) {
    const fold = element("details", "memory-preview");
    fold.append(element("summary", "", "Voir la mémoire telle qu’elle part"), element("pre", "", plan.memoryText));
    box.append(fold);
  }
  return box;
}
