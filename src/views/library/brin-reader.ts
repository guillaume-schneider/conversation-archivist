import { htmlToMarkdown } from "../../render/markdown-converter";
import { renderMarkdown } from "../../shared/markdown-render";
import { findQuote, liveBrins, normalizeLabels, quoteOf, type BrinInput } from "../../data/brins";
import type { Brin, StoredArchive } from "../../data/schema";
import { deleteBrin, editBrin, keepBrin } from "./brins";
import { attachSource, createFil, filsOf, listFils, MAX_STATEMENT, statusLabels } from "../../data/fils";
import brinStyles from "./brins.css?raw";
import { listArchives, readArchive } from "../../data/store";

/**
 * Brins in the reader. Selecting text in a message shows « Retenir » next to it (or the R
 * key): the passage is kept at once, and a small panel offers a note and labels. Kept
 * passages are marked in the text; a marker in the message's header counts them and lists
 * them. A brin whose passage is no longer in the text (the reply was edited) is listed with
 * its copy.
 *
 * The passage is read and found again on the text the reader shows (the section's text),
 * whitespace aside: the marks change nothing of that text, so the reader's search and its
 * summary are not disturbed.
 */

interface Shown {
  root: ShadowRoot | HTMLElement;
  key: string;
  brins: Brin[];
}

/** A passage selected in a message, ready to be kept: read when kept, not at each move of the selection. */
interface Pick {
  article: HTMLElement;
  section: HTMLElement;
  range: Range;
}

let shown: Shown | undefined;
let pick: Pick | undefined;
let keepButton: HTMLButtonElement | undefined;
/** Above a selection: « Retenir », and, with the Analyste, « ✧ Joindre ». */
let bubble: HTMLElement | undefined;

/** A part of a message in a selection, for the Analyste or partial export: which message, and the words selected in it. */
export interface PassagePart {
  messageId: string;
  text: string;
}
export interface PassageActions {
  join?(parts: PassagePart[]): void;
  export?(parts: PassagePart[]): void;
}
let passageActions: PassageActions | undefined;
/** A selection dragged out of the reader carries its parts under this type, besides its plain text. */
export const PASSAGE_TYPE = "application/x-brinfolio-passage";
/** The selection's parts, while the bubble offers them to the Analyste or export. */
let span: PassagePart[] | undefined;

/** What the bubble offers besides « Retenir », in a conversation's reader. */
export function setPassageActions(actions?: PassageActions): void {
  passageActions = actions;
  hideKeep();
}
let panel: HTMLElement | undefined;
/** Where focus goes back when the panel closes. */
let panelReturn: HTMLElement | undefined;
const wired = new WeakSet<ShadowRoot | HTMLElement>();
// A comparison can contain identical message ids from different archives.
const sources = new WeakMap<HTMLElement, { key: string; messageId: string; brins: Brin[] }>();
function sourceKey(home: HTMLElement) {
  return sources.get(home)?.key ?? shown?.key;
}

export function startComparisonBrins(root: HTMLElement) {
  endBrins();
  shown = { root, key: "", brins: [] };
  mountBrinControls(root);
}

function mountBrinControls(root: ShadowRoot | HTMLElement) {
  wire(root);
  if (!root.querySelector("style.brins")) {
    const style = document.createElement("style");
    style.className = "brins";
    style.textContent = root instanceof HTMLElement ? "@scope (.consultation) {" + brinStyles + "}" : brinStyles;
    root.append(style);
  }
}

export function bindAnswerBrins(article: HTMLElement, archive: StoredArchive, messageId: string) {
  if (!shown?.root.contains(article)) return;
  sources.set(article, { key: archive.key, messageId, brins: liveBrins(archive).filter(b => b.messageId === messageId) });
  prepareReader(article);
  render(article);
}

/** The same DOM range and Markdown conversion for Retenir and adding to a folio. */
export function messagePassage(article: HTMLElement) {
  if (!sources.has(article) && !shown?.key) return;
  const found = selected();
  if (found?.article === article) return { input: inputOf(found), excerpt: true };
  const input = wholeMessage(article);
  if (input) return { input, excerpt: false };
}

let listening = false;

/** Shows the archive's brins in the reader just built in `root`, and lets the person keep more. */
export function showBrins(root: ShadowRoot, archive: StoredArchive): void {
  // The reader is rebuilt when the archive changes (a reply of the relay): an open panel
  // goes back into the new page, with what was typed in it.
  const kept = shown?.key === archive.key && panel ? { panel, article: panel.dataset.article } : undefined;
  if (!kept) closePanel(false);
  hideKeep();
  shown = { root, key: archive.key, brins: liveBrins(archive) };
  mountBrinControls(root);
  render();
  if (!shown.brins.length) showHint(root);
  if (kept) {
    const home = kept.article ? articleById(kept.article) : undefined;
    if (home) home.append(kept.panel);
    else closePanel(false);
  }
}

/** The reader is closed, or shows something else. */
export function endBrins(root?: HTMLElement): void {
  if (root && shown?.root !== root) return;
  closePanel(false);
  hideKeep();
  shown = undefined;
  passageActions = undefined;
}

function wire(root: ShadowRoot | HTMLElement): void {
  if (!listening) {
    listening = true;
    document.addEventListener("selectionchange", updateKeep);
    // Releasing the mouse outside the shadow root (e.g. in the margin) still ends a selection.
    document.addEventListener("pointerup", () => setTimeout(updateKeep, 0));
    document.addEventListener("keydown", event => {
      if (event.key.toLowerCase() !== "r" || event.ctrlKey || event.metaKey || event.altKey) return;
      if (!pick || keepButton?.hidden !== false || typing(event)) return;
      event.preventDefault();
      void keep();
    });
    document.addEventListener("pointerdown", event => {
      if (!panel || panel.dataset.dirty) return;
      const path = event.composedPath();
      if (!path.includes(panel) && !path.some(node => (node as Element).classList?.contains("brin-marker"))) closePanel(false);
    });
  }
  if (wired.has(root)) return;
  wired.add(root);
  root.addEventListener("click", event => {
    const mark = (event.target as Element).closest?.("mark.brin") as HTMLElement | null;
    // The end of a selection made over a kept passage is not a click on it.
    if (!mark || !shown || panel?.contains(mark) || selected()) return;
    const article = mark.closest("article") as HTMLElement | null;
    const brin = ((article && sources.get(article)) || shown).brins.find(each => each.id === mark.dataset.brin);
    if (brin && article) openEditor(brin, article, { below: mark });
  });
  // A selection dragged towards the Analyste: which messages it comes from goes with its text.
  root.addEventListener("dragstart", event => {
    const across = spanned();
    const data = (event as DragEvent).dataTransfer;
    if (!across || !data) return;
    data.setData(PASSAGE_TYPE, JSON.stringify(across.parts));
    if (!data.getData("text/plain")) data.setData("text/plain", across.parts.map(part => part.text).join("\n\n"));
    data.effectAllowed = "copy";
    if (bubble) bubble.hidden = true;
  });
  // Double-click selects a word after pointerup in some browsers.
  root.addEventListener("dblclick", updateKeep);
  // Selecting with the mouse ends with a pointerup, which may come before Chrome's selectionchange.
  root.addEventListener("pointerup", () => setTimeout(updateKeep, 0));
}

function typing(event: Event): boolean {
  const target = event.composedPath()[0] as HTMLElement | undefined;
  return Boolean(target && (target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName ?? "")));
}

function articleById(id: string): HTMLElement | undefined {
  const element = shown && "getElementById" in shown.root ? shown.root.getElementById(id) : undefined;
  return element?.tagName === "ARTICLE" ? element as HTMLElement : undefined;
}

function sectionOf(article: Element): HTMLElement | null {
  return article.querySelector<HTMLElement>(":scope > section");
}

// ——— Selecting and keeping ———

/** The selection, when it lies in one message's text. Chrome gives a shadow root's own selection. */
function selected(): { range: Range; section: HTMLElement; article: HTMLElement } | undefined {
  if (!shown) return undefined;
  const root = shown.root as ShadowRoot & { getSelection?: () => Selection | null };
  const selection = root.getSelection?.() ?? document.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return undefined;
  const range = selection.getRangeAt(0);
  const section = messageSection(range.startContainer);
  if (!section || section !== messageSection(range.endContainer) || !range.toString().trim()) return undefined;
  return { range, section, article: section.parentElement as HTMLElement };
}

function messageSection(node: Node): HTMLElement | undefined {
  const element = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
  const section = element?.closest("article > section") as HTMLElement | null;
  if (!section || !shown?.root.contains(section)) return;
  if (!shown.key && !sources.has(section.parentElement!)) return;
  return section;
}

/** What a brin keeps of the selection: its quote in the message's text, and a Markdown copy. */
function inputOf({ range, section, article }: Pick): BrinInput {
  const before = document.createRange();
  before.setStart(section, 0);
  before.setEnd(range.startContainer, range.startOffset);
  const start = before.toString().length;
  const end = start + range.toString().length;
  const copy = document.createElement("div");
  copy.append(range.cloneContents());
  return { messageId: sources.get(article)?.messageId ?? article.id, quote: quoteOf(section.textContent ?? "", start, end), markdown: htmlToMarkdown(copy.innerHTML) };
}

/**
 * The selection as parts of messages, for the Analyste or partial export: it may run over
 * several messages, even when the drag starts or ends on a message header or between messages.
 */
function spanned(): { parts: PassagePart[]; range: Range; last: HTMLElement } | undefined {
  if (!shown?.key || (!passageActions?.join && !passageActions?.export)) return undefined;
  const root = shown.root as ShadowRoot & { getSelection?: () => Selection | null };
  const selection = root.getSelection?.() ?? document.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return undefined;
  const range = selection.getRangeAt(0);
  const thread = shown.root.querySelector(".thread");
  if (!thread || !thread.contains(range.startContainer) || !thread.contains(range.endContainer)) return undefined;
  const ignored = (node: Node) => {
    const el = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
    return Boolean(el?.closest(".brin-panel, .pick-bar, #relay"));
  };
  if (ignored(range.startContainer) || ignored(range.endContainer)) return undefined;
  const parts: PassagePart[] = [];
  let last: HTMLElement | undefined;
  for (const article of shown.root.querySelectorAll<HTMLElement>("article.message")) {
    const section = sectionOf(article);
    if (!section || !range.intersectsNode(section)) continue;
    const part = document.createRange();
    part.selectNodeContents(section);
    if (section.contains(range.startContainer)) part.setStart(range.startContainer, range.startOffset);
    if (section.contains(range.endContainer)) part.setEnd(range.endContainer, range.endOffset);
    const text = part.toString().trim();
    if (!text) continue;
    parts.push({ messageId: sources.get(article)?.messageId ?? article.id, text });
    last = article;
  }
  return parts.length && last ? { parts, range, last } : undefined;
}

function updateKeep(): void {
  const found = selected();
  const across = spanned();
  if (!found && !across) {
    // A click on the bubble itself must not lose what it is about to keep or join.
    const active = document.activeElement ?? null;
    const inner = (shown?.root as ShadowRoot | undefined)?.activeElement ?? null;
    if (!bubble || (!bubble.contains(active) && !bubble.contains(inner))) hideKeep();
    return;
  }
  pick = found ? { article: found.article, section: found.section, range: found.range.cloneRange() } : undefined;
  span = across?.parts;
  const holder = bubbleElement();
  const article = found?.article ?? across!.last;
  const range = found?.range ?? across!.range;
  article.append(holder);
  holder.hidden = false;
  keepButton!.hidden = !found;
  const joinButton = holder.querySelector<HTMLButtonElement>(".brin-join");
  if (joinButton) joinButton.hidden = !(across && passageActions?.join);
  const exportButton = holder.querySelector<HTMLButtonElement>(".brin-export");
  if (exportButton) exportButton.hidden = !(across && passageActions?.export);
  const box = typeof range.getBoundingClientRect === "function" ? range.getBoundingClientRect() : undefined;
  const host = article.getBoundingClientRect();
  if (box && host.width) {
    const half = across ? 130 : 60;
    const left = Math.min(Math.max(box.left - host.left + box.width / 2, half), Math.max(host.width - half, half));
    holder.style.left = left + "px";
    // Over several messages, below where the selection ends, in the last one.
    const bottom = found ? box.bottom : Math.min(box.bottom, host.bottom);
    holder.style.top = bottom - host.top + 8 + "px";
  }
}

function bubbleElement(): HTMLElement {
  if (bubble) return bubble;
  bubble = document.createElement("div");
  bubble.className = "brin-bubble";
  bubble.hidden = true;
  keepButton ??= keepButtonElement();
  bubble.append(keepButton);
  const actionButton = (className: string, text: string, title: string, run: (actions: PassageActions, parts: PassagePart[]) => void) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "brin-analyst " + className;
    button.textContent = text;
    button.title = title;
    button.addEventListener("pointerdown", event => event.preventDefault());
    button.addEventListener("click", () => {
      const parts = span;
      const actions = passageActions;
      if (!parts || !actions) return;
      const root = shown?.root as (ShadowRoot & { getSelection?: () => Selection | null }) | undefined;
      hideKeep();
      (root?.getSelection?.() ?? document.getSelection())?.removeAllRanges();
      run(actions, parts);
    });
    button.addEventListener("keydown", event => { if (event.key === "Escape") hideKeep(); });
    return button;
  };
  bubble.append(
    actionButton("brin-join", "✧ Joindre", "Joindre ce passage à l’Analyste, en bloc : rien ne part avant « Envoyer »", (actions, parts) => actions.join?.(parts)),
    actionButton("brin-export", "Exporter", "Exporter ou copier les messages de cette sélection", (actions, parts) => actions.export?.(parts))
  );
  return bubble;
}

function keepButtonElement(): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "brin-keep";
  button.title = "Retenir ce passage (touche R)";
  button.innerHTML = "Retenir<kbd>R</kbd>";
  // Pressed without taking the focus: the selection stays as it is.
  button.addEventListener("pointerdown", event => event.preventDefault());
  button.addEventListener("click", () => void keep());
  button.addEventListener("keydown", event => {
    if (event.key === "Escape") hideKeep();
  });
  return button;
}

function hideKeep(): void {
  if (bubble) {
    bubble.hidden = true;
    bubble.remove();
  }
  pick = undefined;
  span = undefined;
}

async function keep(): Promise<void> {
  const chosen = pick;
  if (!chosen || !shown) return;
  hideKeep();
  let input: BrinInput;
  try {
    input = inputOf(chosen);
  } catch (error) {
    return showError(chosen.article, error);
  }
  const root = shown.root as ShadowRoot & { getSelection?: () => Selection | null };
  (root.getSelection?.() ?? document.getSelection())?.removeAllRanges();
  await keepInput(chosen.article, input);
}

/** The whole text of a message, as a brin. */
function wholeMessage(article: HTMLElement): BrinInput | undefined {
  const section = sectionOf(article);
  const text = section?.textContent ?? "";
  if (!section || !text.trim()) return undefined;
  return { messageId: sources.get(article)?.messageId ?? article.id, quote: quoteOf(text, 0, text.length), markdown: htmlToMarkdown(section.innerHTML) };
}

/** `place`: where its panel opens, when not under its first mark (kept from a message's « Retenir »). */
async function keepInput(home: HTMLElement, input: BrinInput, place?: { below: HTMLElement; beside: HTMLElement }): Promise<void> {
  const key = sourceKey(home);
  if (!key) return;
  try {
    const kept = await keepBrin(key, input);
    if (!kept) throw new Error("Cette archive n’existe plus.");
    hintDone();
    await reloadMessageBrins(home);
    if (!shown?.root.contains(home)) return;
    const article = articleById(kept.brin.messageId) ?? home;
    const mark = article.querySelector<HTMLElement>(`mark.brin[data-brin="${kept.brin.id}"]`) ?? undefined;
    const near = place && article.contains(place.below) ? place : undefined;
    openEditor(kept.brin, article, { fresh: true, ...(near ? { below: near.below, beside: near.beside, returnTo: near.beside } : mark ? { below: mark } : {}) });
  } catch (error) {
    showError(home, error);
  }
}

// ——— Telling that brins exist ———

const HINT = "archivist.brins.hint";

function hintSeen(): boolean {
  try { return localStorage.getItem(HINT) === "done"; } catch { return false; }
}

/** The hint has served: kept for good once a brin is kept or the person says « Compris ». */
function hintDone(): void {
  try { localStorage.setItem(HINT, "done"); } catch { /* Private browsing: shown again next time. */ }
  shown?.root.querySelector(".brin-hint")?.remove();
}

/** Once, above the conversation: what a brin is and how to keep one. */
function showHint(root: ShadowRoot): void {
  root.querySelector(".brin-hint")?.remove();
  const first = root.querySelector("article");
  if (hintSeen() || !first) return;
  const hint = document.createElement("aside");
  hint.className = "brin-hint";
  hint.setAttribute("aria-label", "Astuce");
  const text = document.createElement("p");
  text.innerHTML = "<strong>Gardez ce qui compte.</strong> Sélectionnez un passage d’un message, puis « Retenir » : il devient un brin, avec votre note et vos étiquettes. Vous le retrouvez dans l’onglet « Brins » des archives, et l’insérez dans une autre conversation.";
  const ok = document.createElement("button");
  ok.type = "button";
  ok.textContent = "Compris";
  ok.addEventListener("click", hintDone);
  hint.append(text, ok);
  first.before(hint);
}

/**
 * The reader's hooks (reader.ts), set on its root before it is activated: « Retenir » of a
 * block's tools and of a message's, and the Markdown its « Copier en Markdown » gives.
 */
export function prepareReader(root: ShadowRoot | HTMLElement): void {
  const hooks = root as ShadowRoot & {
    bfKeepBlock?: (block: Element) => void;
    bfKeepMessage?: (article: HTMLElement, button: HTMLElement) => void;
    bfMarkdown?: (section: Element) => string;
  };
  // The whole paragraph, list, quote or table.
  hooks.bfKeepBlock = block => {
    const section = messageSection(block);
    if (!section || !shown) return;
    const range = document.createRange();
    range.selectNodeContents(block);
    pick = { article: section.parentElement as HTMLElement, section, range };
    void keep();
  };
  hooks.bfKeepMessage = keepMessage;
  hooks.bfMarkdown = section => htmlToMarkdown(section.innerHTML);
}

/**
 * « Retenir » under a message: keeps the selection made in it. Without one, the first time in a
 * conversation, a small note beside the button says how to keep a passage only, and offers the
 * whole message; after that, the whole message is kept at once (its panel can take it back).
 */
function keepMessage(article: HTMLElement, trigger: HTMLElement): void {
  const found = selected();
  if (found?.article === article) {
    pick = { article, section: found.section, range: found.range.cloneRange() };
    void keep();
    return;
  }
  const place = { below: trigger.parentElement ?? trigger, beside: trigger };
  const whole = () => {
    const input = wholeMessage(article);
    if (input) void keepInput(article, input, place);
  };
  const key = sourceKey(article);
  if (key && howSeen(key)) return whole();
  if (panel?.dataset.how === "true" && panel.parentElement === article) return closePanel(true);
  if (key) howDone(key);
  const element = openPanel(article, place.below, "Retenir un passage", trigger, place.beside);
  element.dataset.how = "true";
  element.classList.add("brin-pop");
  element.append(paragraph("Pour ne garder qu’un passage, sélectionnez-le : « Retenir » apparaît à côté (ou touche R).", "brin-how"));
  const actions = document.createElement("div");
  actions.className = "brin-actions";
  actions.append(
    button("Fermer", "", () => closePanel(true)),
    button("Retenir tout le message", "primary", () => {
      closePanel(false);
      whole();
    })
  );
  element.append(actions);
  actions.querySelector<HTMLButtonElement>(".primary")!.focus();
}

/** The conversations where « Retenir » has said how once: there, it keeps the whole message at once. */
const HOW = "archivist.brins.how";

function howSeen(key: string): boolean {
  try { return (JSON.parse(localStorage.getItem(HOW) ?? "[]") as string[]).includes(key); } catch { return false; }
}

function howDone(key: string): void {
  try {
    const seen = (JSON.parse(localStorage.getItem(HOW) ?? "[]") as string[]).filter(each => each !== key);
    localStorage.setItem(HOW, JSON.stringify([...seen, key].slice(-500)));
  } catch { /* Private browsing: said again next time. */ }
}

/** Reads the archive's brins again and marks them. */
export async function reloadMessageBrins(home: HTMLElement): Promise<void> {
  const key = sourceKey(home);
  if (!key) return;
  const archive = await readArchive(key);
  if (!shown?.root.contains(home)) return;
  const source = sources.get(home);
  if (source) {
    source.brins = archive ? liveBrins(archive).filter(b => b.messageId === source.messageId) : [];
    render(home);
    home.dispatchEvent(new CustomEvent("consultation-brin", { bubbles: true }));
    return;
  }
  if (shown.key !== key) return;
  shown.brins = archive ? liveBrins(archive) : [];
  render();
}

// ——— Marks and markers ———

interface Entry {
  brin: Brin;
  /** Its passage is not in the text any more: shown by its copy. */
  changed: boolean;
}

function render(single?: HTMLElement): void {
  if (!shown) return;
  const root = single ?? shown.root;
  const brins = single ? sources.get(single)!.brins : shown.brins;
  for (const mark of [...root.querySelectorAll("mark.brin")]) {
    const parent = mark.parentNode!;
    mark.replaceWith(...mark.childNodes);
    parent.normalize();
  }
  root.querySelectorAll(".brin-head, .brins-elsewhere").forEach(element => element.remove());

  const entries = new Map<HTMLElement, Entry[]>();
  const elsewhere: Entry[] = [];
  const articles = single ? [single] : [...root.querySelectorAll<HTMLElement>("article")];
  const add = (article: HTMLElement, entry: Entry) => entries.set(article, [...(entries.get(article) ?? []), entry]);
  for (const brin of brins) {
    const own = single ?? articleById(brin.messageId);
    // In its message, or in another one when its message's id changed.
    const home = [own, ...articles.filter(article => article !== own)].find(article => article && mark(article, brin));
    if (home) add(home, { brin, changed: false });
    else if (own) add(own, { brin, changed: true });
    else elsewhere.push({ brin, changed: true });
  }
  // Each message's header: how many brins it holds (« Retenir » is under the message, reader.ts).
  for (const article of articles) {
    const header = article.querySelector(":scope > header, :scope > .compare-bar:first-child, :scope > small:first-child");
    const list = entries.get(article);
    if (!header || !list) continue;
    const head = document.createElement("span");
    head.className = "brin-head";
    head.append(marker(article, list));
    header.append(head);
  }
  if (elsewhere.length) {
    const box = document.createElement("div");
    box.className = "brins-elsewhere";
    box.dataset.article = "";
    const button = marker(box, elsewhere);
    button.textContent = elsewhere.length + (elsewhere.length > 1 ? " brins dont le message n’est plus dans la conversation" : " brin dont le message n’est plus dans la conversation");
    box.append(button);
    (articles.at(-1) ?? root.querySelector(".thread"))?.after(box);
  }
}

/** Marks the brin's passage in the article's text; false when it is not there. */
function mark(article: HTMLElement, brin: Brin): boolean {
  const section = sectionOf(article);
  const place = section ? findQuote(section.textContent ?? "", brin.quote) : undefined;
  if (!section || !place) return false;
  const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
  const parts: { node: Text; from: number; to: number }[] = [];
  let offset = 0;
  for (let node = walker.nextNode() as Text | null; node && offset < place.end; node = walker.nextNode() as Text | null) {
    const from = Math.max(place.start, offset) - offset;
    const to = Math.min(place.end, offset + node.data.length) - offset;
    // Whitespace between blocks is left alone: a mark there would sit between list items.
    if (from < to && node.data.slice(from, to).trim()) parts.push({ node, from, to });
    offset += node.data.length;
  }
  for (const { node, from, to } of parts) {
    let target = node;
    if (from > 0) target = target.splitText(from);
    if (to - from < target.data.length) target.splitText(to - from);
    const element = document.createElement("mark");
    element.className = "brin";
    element.dataset.brin = brin.id;
    target.replaceWith(element);
    element.append(target);
  }
  return true;
}

function count(n: number): string {
  return n + (n > 1 ? " brins" : " brin");
}

function marker(home: HTMLElement, list: Entry[]): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "brin-marker" + (list.some(entry => entry.changed) ? " changed" : "");
  button.textContent = String(list.length);
  button.title = count(list.length) + " retenu" + (list.length > 1 ? "s" : "") + " dans ce message";
  button.setAttribute("aria-label", button.title);
  button.setAttribute("aria-haspopup", "dialog");
  button.addEventListener("click", () => {
    if (panel?.dataset.list === "true" && panel.parentElement === home) return closePanel(true);
    openList(home, list, button);
  });
  return button;
}

// ——— Panels ———

/** `beside`: the button it opens from, its left edge lined up with it rather than on the right. */
function openPanel(home: HTMLElement, below: HTMLElement | undefined, label: string, returnTo?: HTMLElement, beside?: HTMLElement): HTMLElement {
  closePanel(false);
  const element = document.createElement("div");
  element.className = "brin-panel";
  element.setAttribute("role", "dialog");
  element.setAttribute("aria-label", label);
  element.dataset.article = home.tagName === "ARTICLE" ? home.id : "";
  element.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.stopPropagation();
      closePanel(true);
    }
  });
  const anchor = below ?? home.querySelector<HTMLElement>(":scope > header, :scope > .compare-bar:first-child, :scope > small:first-child") ?? home;
  const top = typeof anchor.getBoundingClientRect === "function" && home.getBoundingClientRect().height
    ? anchor.getBoundingClientRect().bottom - home.getBoundingClientRect().top + 6 : 0;
  element.style.top = Math.max(top, 0) + "px";
  if (beside && typeof beside.getBoundingClientRect === "function") {
    element.classList.add("brin-panel-beside");
    if (home.classList.contains("user")) element.style.right = "0";
    else element.style.left = Math.max(0, beside.getBoundingClientRect().left - home.getBoundingClientRect().left) + "px";
  }
  home.append(element);
  panel = element;
  panelReturn = returnTo ?? (home.querySelector<HTMLElement>(".brin-marker") ?? undefined);
  return element;
}

function closePanel(restoreFocus: boolean): void {
  if (!panel) return;
  panel.remove();
  panel = undefined;
  if (restoreFocus) {
    // The marker may have been rebuilt since: the one in the same place.
    const target = panelReturn?.isConnected ? panelReturn : undefined;
    target?.focus();
  }
  panelReturn = undefined;
}

function button(text: string, className: string, action: () => void): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = text;
  if (className) element.className = className;
  element.addEventListener("click", action);
  return element;
}

/** The brin's copy, formatted as it was in the message. Long ones scroll inside the panel. */
function quoteBlock(brin: Brin): HTMLElement {
  const block = document.createElement("blockquote");
  block.className = "brin-copy";
  block.append(renderMarkdown(brin.markdown));
  return block;
}

const CHANGED = "Le passage a changé depuis : voici la copie retenue.";

function openList(home: HTMLElement, list: Entry[], returnTo: HTMLElement): void {
  const element = openPanel(home, undefined, count(list.length), returnTo);
  element.dataset.list = "true";
  const title = document.createElement("h2");
  title.textContent = count(list.length) + (home.tagName === "ARTICLE" ? " dans ce message" : "");
  element.append(title);
  for (const { brin, changed } of list) {
    const item = document.createElement("div");
    item.className = "brin-item";
    if (changed) item.append(paragraph(CHANGED, "brin-changed"));
    item.append(quoteBlock(brin));
    if (brin.note) item.append(paragraph(brin.note, "brin-note"));
    if (brin.labels?.length) item.append(labelList(brin.labels));
    const actions = document.createElement("div");
    actions.className = "brin-actions";
    if (!changed) actions.append(button("Voir", "", () => {
      closePanel(false);
      flashBrin(brin.id);
    }));
    actions.append(button("Modifier", "", () => openEditor(brin, home, { changed, returnTo })));
    item.append(actions);
    element.append(item);
  }
  element.querySelector<HTMLButtonElement>("button")?.focus();
}

function paragraph(text: string, className: string): HTMLParagraphElement {
  const element = document.createElement("p");
  element.className = className;
  element.textContent = text;
  return element;
}

function labelList(labels: string[]): HTMLUListElement {
  const list = document.createElement("ul");
  list.className = "brin-labels";
  list.setAttribute("aria-label", "Étiquettes");
  for (const label of labels) {
    const item = document.createElement("li");
    item.textContent = label;
    list.append(item);
  }
  return list;
}

/** Labels as typed: separated by commas or semicolons. */
export function splitLabels(text: string): string[] {
  return normalizeLabels(text.split(/[,;]/));
}

function openEditor(brin: Brin, home: HTMLElement, { fresh = false, changed = false, below, beside, returnTo }: { fresh?: boolean; changed?: boolean; below?: HTMLElement; beside?: HTMLElement; returnTo?: HTMLElement } = {}): void {
  const key = sourceKey(home);
  if (!key) return;
  const element = openPanel(home, below, fresh ? "Brin retenu" : "Brin", returnTo, beside);
  const title = document.createElement("h2");
  title.textContent = fresh ? "Brin retenu" : "Brin";
  element.append(title);
  if (changed) element.append(paragraph(CHANGED, "brin-changed"));
  element.append(quoteBlock(brin));

  const noteId = "brin-note-" + brin.id;
  const labelsId = "brin-labels-" + brin.id;
  const noteLabel = document.createElement("label");
  noteLabel.htmlFor = noteId;
  noteLabel.textContent = "Note : pourquoi ce passage compte";
  const note = document.createElement("textarea");
  note.id = noteId;
  note.value = brin.note ?? "";
  const labelsLabel = document.createElement("label");
  labelsLabel.htmlFor = labelsId;
  labelsLabel.textContent = "Étiquettes, séparées par des virgules";
  const labels = document.createElement("input");
  labels.id = labelsId;
  labels.value = (brin.labels ?? []).join(", ");
  labels.placeholder = "contrainte, à revoir…";
  labels.autocomplete = "off";
  const suggestions = document.createElement("datalist");
  suggestions.id = labelsId + "-known";
  labels.setAttribute("list", suggestions.id);
  // The labels in use, offered for the one being typed: the field holds a list, and a
  // suggestion completes its last item.
  let known: string[] = [];
  const suggest = () => {
    const typed = labels.value.split(/[,;]/).slice(0, -1).map(each => each.trim()).filter(Boolean);
    const head = typed.length ? typed.join(", ") + ", " : "";
    const unused = known.filter(label => !typed.some(each => each.localeCompare(label, "fr", { sensitivity: "base" }) === 0));
    suggestions.replaceChildren(...unused.map(label => Object.assign(document.createElement("option"), { value: head + label })));
  };
  void knownLabels().then(list => {
    known = list;
    suggest();
  });
  labels.addEventListener("input", suggest);
  const error = paragraph("", "brin-error");
  error.hidden = true;
  element.append(noteLabel, note, labelsLabel, labels, suggestions, error);
  const dirty = () => { element.dataset.dirty = "true"; };
  note.addEventListener("input", dirty);
  labels.addEventListener("input", dirty);

  const save = async () => {
    try {
      await editBrin(key, brin.id, { note: note.value, labels: splitLabels(labels.value) });
      closePanel(false);
      await reloadMessageBrins(home);
      focusMarker(brin.messageId, returnTo);
    } catch (failure) {
      error.textContent = failure instanceof Error ? failure.message : String(failure);
      error.hidden = false;
    }
  };
  const remove = async () => {
    try {
      await deleteBrin(key, brin.id);
      closePanel(false);
      await reloadMessageBrins(home);
      focusMarker(brin.messageId, returnTo);
    } catch (failure) {
      error.textContent = failure instanceof Error ? failure.message : String(failure);
      error.hidden = false;
    }
  };
  note.addEventListener("keydown", event => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void save();
    }
  });
  labels.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      void save();
    }
  });
  const actions = document.createElement("div");
  actions.className = "brin-actions";
  if (fresh) actions.append(button("Annuler", "", () => void remove()));
  else actions.append(button("Supprimer", "danger", () => void remove()), button("Fermer", "", () => closePanel(true)));
  actions.append(button("Enregistrer", "primary", () => void save()));
  // The brin first, then what it supports.
  element.append(actions, filSection(key, brin, () => ({ note: note.value, labels: splitLabels(labels.value) })));
  note.focus();
}

/** Focus back on the message's marker, rebuilt by the change; or where it was. */
/**
 * The fils a brin supports, in its window: each opens in the « Fils » tab. The brin can be
 * attached to a fil of its conversation's folder, or become one: the statement offered is its
 * note, or else its passage, to be put in the person's words before creating it.
 */
function filSection(key: string, brin: Brin, typed: () => { note: string; labels: string[] }): HTMLElement {
  const box = document.createElement("section");
  box.className = "brin-fils-box";
  box.setAttribute("aria-label", "Fils");
  const heading = document.createElement("h3");
  heading.textContent = "Fils";
  const linked = document.createElement("ul");
  linked.className = "brin-fil-list";
  const attachRow = document.createElement("div");
  attachRow.className = "brin-fil-attach";
  attachRow.hidden = linked.hidden = true; // Until the fils are read.
  const choose = document.createElement("select");
  choose.setAttribute("aria-label", "Rattacher à un fil du dossier");
  const attach = button("Rattacher", "", () => {
    if (!choose.value || !shown) return;
    void attachSource(choose.value, { archiveKey: key, brinId: brin.id }).then(() => {
      said.textContent = "Brin rattaché au fil.";
      return refresh();
    }, failure);
  });
  attachRow.append(choose, attach);
  const start = button("En faire un fil", "", () => {
    form.hidden = false;
    start.hidden = true;
    const { note } = typed();
    statement.value = (note.trim() || brin.quote.exact.trim()).slice(0, MAX_STATEMENT);
    statement.focus();
    statement.select();
  });
  start.title = "Écrire ce que ce passage établit, dans vos mots : la connaissance, avec ce brin pour preuve";
  const form = document.createElement("div");
  form.className = "brin-fil-form";
  form.hidden = true;
  const statement = document.createElement("textarea");
  statement.setAttribute("aria-label", "Énoncé du fil : ce que vous tenez pour établi");
  statement.rows = 3;
  const create = button("Créer le fil", "primary", () => {
    if (!shown) return;
    void readArchive(key).then(archive => createFil({
      statement: statement.value,
      folderId: archive?.folderId,
      labels: typed().labels,
      sources: [{ archiveKey: key, brinId: brin.id }]
    })).then(() => {
      form.hidden = true;
      start.hidden = false;
      said.textContent = "Fil créé.";
      return refresh();
    }, failure);
  });
  const cancel = button("Annuler", "", () => { form.hidden = true; start.hidden = false; });
  const formActions = document.createElement("div");
  formActions.className = "brin-actions";
  formActions.append(cancel, create);
  form.append(statement, formActions);
  statement.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); create.click(); }
  });
  const said = paragraph("", "brin-fil-said");
  said.setAttribute("role", "status");
  function failure(problem: unknown): void {
    said.textContent = problem instanceof Error ? problem.message : String(problem);
  }
  async function refresh(): Promise<void> {
    if (!shown) return;
    const [fils, archive] = await Promise.all([listFils(), readArchive(key)]);
    const source = { archiveKey: key, brinId: brin.id };
    const mine = filsOf(fils, source);
    linked.replaceChildren(...mine.map(fil => {
      const item = document.createElement("li");
      const open = document.createElement("button");
      open.type = "button";
      open.className = "brin-fil-open";
      const flat = fil.statement.replace(/\s+/g, " ").trim();
      open.textContent = (flat.length > 110 ? flat.slice(0, 109).trimEnd() + "…" : flat);
      open.title = "Ouvrir ce fil dans l’onglet « Fils »";
      open.addEventListener("click", () => {
        const params = new URLSearchParams({ folder: fil.folderId ?? "none", view: "fils", status: fil.status, fil: fil.id });
        history.pushState(null, "", "?" + params.toString());
        dispatchEvent(new PopStateEvent("popstate"));
      });
      const state = document.createElement("span");
      state.className = "brin-fil-status";
      state.textContent = statusLabels[fil.status];
      item.append(open, state);
      return item;
    }));
    linked.hidden = mine.length === 0;
    const others = fils.filter(fil => (fil.folderId ?? "") === (archive?.folderId ?? "") && !mine.includes(fil)
      && fil.status !== "replaced" && fil.status !== "dropped");
    choose.replaceChildren(Object.assign(document.createElement("option"), { value: "", textContent: "Rattacher à un fil du dossier…" }),
      ...others.map(fil => Object.assign(document.createElement("option"), { value: fil.id, textContent: fil.statement.replace(/\s+/g, " ").slice(0, 80) })));
    attachRow.hidden = others.length === 0;
  }
  box.append(heading, linked, attachRow, start, form, said);
  void refresh();
  return box;
}

function focusMarker(messageId: string, fallback: HTMLElement | undefined): void {
  const target = articleById(messageId)?.querySelector<HTMLElement>(".brin-marker") ?? (fallback?.isConnected ? fallback : undefined);
  target?.focus();
}

async function knownLabels(): Promise<string[]> {
  const summaries = await listArchives().catch(() => []);
  return normalizeLabels(summaries.flatMap(summary => summary.brinLabels ?? []), Infinity)
    .sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" }));
}

function showError(home: HTMLElement, error: unknown): void {
  const element = openPanel(home, undefined, "Brin non retenu");
  element.append(paragraph(error instanceof Error ? error.message : String(error), "brin-error"));
  const actions = document.createElement("div");
  actions.className = "brin-actions";
  actions.append(button("Fermer", "", () => closePanel(true)));
  element.append(actions);
  actions.querySelector("button")!.focus();
}

/**
 * Shows a brin on arriving at it: its passage centered, pulsing, with a label saying « Votre
 * brin » and its note. A brin whose passage changed has its message's list opened, with its copy.
 */
export function flashBrin(id: string): boolean {
  if (!shown) return false;
  const marks = [...shown.root.querySelectorAll<HTMLElement>(`mark.brin[data-brin="${id}"]`)];
  const owner = marks[0]?.closest("article");
  const brin = ((owner && sources.get(owner)) || shown).brins.find(each => each.id === id);
  if (!marks.length) {
    // Not in the text: the list that shows it by its copy.
    const home = (brin && articleById(brin.messageId)) || shown.root.querySelector<HTMLElement>(".brins-elsewhere");
    const marker = home?.querySelector<HTMLButtonElement>(".brin-marker");
    if (!marker) return false;
    home!.scrollIntoView?.({ block: "start" });
    marker.click();
    return true;
  }
  const first = marks[0]!;
  first.scrollIntoView?.({ block: "center" });
  marks.forEach(element => element.classList.add("flash"));
  const article = first.closest("article") as HTMLElement | null;
  article?.querySelector(".brin-arrival")?.remove();
  if (article) {
    const label = document.createElement("div");
    label.className = "brin-arrival";
    label.setAttribute("role", "status");
    label.textContent = "Votre brin" + (brin?.note ? " · " + brin.note : "");
    const box = first.getBoundingClientRect?.();
    const host = article.getBoundingClientRect();
    if (box && host.height) {
      label.style.left = Math.max(box.left - host.left, 0) + "px";
      label.style.top = Math.max(box.top - host.top - 30, 0) + "px";
    }
    article.append(label);
    setTimeout(() => label.remove(), 3300);
  }
  setTimeout(() => marks.forEach(element => element.classList.remove("flash")), 2500);
  return true;
}
