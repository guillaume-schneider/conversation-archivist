import type { ArchivedMessage, Provider } from "../shared/schema";

/**
 * The site's half of « Répondre » in the archives page: types a message into the real
 * conversation and sends it, then tells how the reply is going. The archives page drives it
 * from a window of its own (see RelaySession), one message at a time, each one asked for by
 * the person. Each site has its own composer, send button and sign of a reply under way:
 * Claude's come from its page as read in December 2026; ChatGPT's and Gemini's are to be
 * checked on theirs.
 */

export interface RelayState {
  /** The composer is there: a message can be sent. */
  ready: boolean;
  /** The site is still writing a reply. */
  streaming: boolean;
  /** The page's address, and its conversation once the site has made one (a new one has none before its first message). */
  url: string;
  conversationKey?: string;
  /** The model the site's picker shows, when it has one. */
  model?: string;
  messageCount: number;
  /** The newest message: its Markdown, and its HTML as the archive keeps it (sanitized). */
  last?: { role: ArchivedMessage["role"]; markdown: string; html: string };
}

export interface RelaySent {
  /** Messages in the page before this one. */
  before: number;
}

interface SiteControls {
  composer: string[];
  send: string[];
  streaming: string[];
  /** The button that opens the site's model menu. */
  model: string[];
}

/** A model as the site's menu lists it. */
export interface RelayModel {
  label: string;
  /** The line under the name, when the menu has one (Gemini puts the model's name there). */
  detail?: string;
  selected: boolean;
}

const controls: Partial<Record<Provider, SiteControls>> = {
  claude: {
    composer: [
      "[data-testid='chat-input'][contenteditable='true']",
      "[data-testid='chat-input'] [contenteditable='true']",
      "div.ProseMirror[contenteditable='true']",
      "fieldset [contenteditable='true']",
      "[contenteditable='true'][role='textbox']"
    ],
    send: [
      "button[data-testid='chat-input-send']",
      "button[aria-label='Send message']",
      "button[aria-label='Envoyer le message']",
      "button[data-testid='send-button']",
      "fieldset button[aria-label*='send' i]",
      "fieldset button[aria-label*='envoyer' i]"
    ],
    streaming: [
      "[data-is-streaming='true']",
      "button[aria-label='Stop response']",
      "button[aria-label*='arrêter' i]",
      "fieldset button[aria-label*='stop' i]"
    ],
    model: [
      "button[data-testid='model-selector-dropdown']",
      "button[aria-label^='Model:']",
      "button[aria-label^='Modèle']"
    ]
  },
  chatgpt: {
    composer: [
      "#prompt-textarea[contenteditable='true']",
      "div.ProseMirror[contenteditable='true']",
      "form [contenteditable='true'][role='textbox']",
      "textarea#prompt-textarea"
    ],
    send: [
      "button[data-testid='send-button']",
      "#composer-submit-button",
      "button[aria-label='Send prompt']",
      "button[aria-label*='envoyer' i]"
    ],
    streaming: [
      "button[data-testid='stop-button']",
      "button[aria-label='Stop streaming']",
      "button[aria-label*='arrêter' i]",
      ".result-streaming",
      "[data-talvt-turn-state='streaming']",
      "[data-talvt-turn-state='in_progress']"
    ],
    model: [
      "button[data-testid='model-switcher-dropdown-button']",
      "button[aria-label='Select ChatGPT model']",
      "button[aria-haspopup='menu'][aria-label*='model' i]",
      "button[aria-haspopup='menu'][aria-label*='modèle' i]"
    ]
  },
  gemini: {
    composer: [
      "rich-textarea .ql-editor[contenteditable='true']",
      ".ql-editor[contenteditable='true']",
      "[contenteditable='true'][role='textbox']"
    ],
    send: [
      "button.send-button",
      "button[aria-label='Send message']",
      "button[aria-label='Envoyer le message']",
      "button[aria-label*='envoyer' i]"
    ],
    streaming: [
      "button.send-button.stop",
      "button[aria-label='Stop response']",
      "button[aria-label*='arrêter' i]",
      "model-response [aria-busy='true']"
    ],
    model: [
      "gem-button.gds-mode-switch-button button",
      "button[data-test-id='bard-mode-menu-button']",
      "bard-mode-switcher button",
      "button[aria-label*='sélecteur de mode' i]",
      "button[aria-label*='mode picker' i]",
      "button[aria-label*='mode switcher' i]"
    ]
  }
};

export class RelayError extends Error {}

export function relayControls(provider: Provider): SiteControls {
  const found = controls[provider];
  if (!found) throw new RelayError("« Répondre » ne marche pas encore avec ce site.");
  return found;
}

function first<T extends Element>(selectors: string[]): T | null {
  for (const selector of selectors) {
    const found = document.querySelector<T>(selector);
    if (found) return found;
  }
  return null;
}

export function isStreaming(site: SiteControls): boolean {
  return first(site.streaming) !== null;
}

export async function relayState(provider: Provider, messages: () => Promise<ArchivedMessage[]>, key: string | undefined): Promise<RelayState> {
  const site = relayControls(provider);
  const list = await messages();
  const last = list[list.length - 1];
  const model = currentModel(provider);
  return {
    ...(model ? { model } : {}),
    ready: first(site.composer) !== null,
    streaming: isStreaming(site),
    url: location.href,
    ...(key ? { conversationKey: key } : {}),
    messageCount: list.length,
    ...(last ? { last: { role: last.role, markdown: last.markdown || last.text, html: last.html } } : {})
  };
}

/**
 * Puts `text` in the composer and sends it. Pasted, as a person would: the editor then makes
 * paragraphs of its lines (and Claude a file of a very long text). Typed instead where the
 * paste left the composer empty.
 */
export async function relaySend(provider: Provider, text: string, count: () => Promise<number>): Promise<RelaySent> {
  const site = relayControls(provider);
  if (isStreaming(site)) throw new RelayError("Le site écrit encore sa réponse précédente.");
  const composer = first<HTMLElement>(site.composer);
  if (!composer) throw new RelayError("Zone de saisie introuvable sur la page (connexion requise, ou le site a changé).");
  const before = await count();
  composer.focus();
  if (composer.textContent?.trim()) selectAll(composer); // A draft left there: replaced.
  const data = new DataTransfer();
  data.setData("text/plain", text);
  composer.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  await settle();
  if (!composer.textContent?.trim() && !sendButton(site)) {
    document.execCommand("insertText", false, text);
    await settle();
  }
  const button = await waitFor(() => sendButton(site), 5000);
  if (button) button.click();
  else composer.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true, cancelable: true }));
  // Sent once the site has taken it: a reply under way, a new message, or the composer emptied.
  const taken = await waitFor(async () => isStreaming(site) || await count() > before || !composer.textContent?.trim(), 8000);
  if (!taken) throw new RelayError("Le message n’est pas parti : le bouton d’envoi est introuvable ou inactif.");
  return { before };
}

/** The model the site will answer with, as its picker shows it. */
export function currentModel(provider: Provider): string | undefined {
  const picker = first<HTMLElement>(relayControls(provider).model);
  if (!picker) return undefined;
  const label = picker.getAttribute("aria-label")?.match(/(?:^Model|^Modèle|current mode|actuellement|currently)\s*:?\s*(.+)$/i)?.[1];
  return clean(label ?? visibleText(picker)) || undefined;
}

/** An element's words, spaced as they show: icon ligatures and screen-reader text left out. */
function visibleText(element: Element): string {
  const words: string[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest("mat-icon, gem-icon, svg, .sr-only, [aria-hidden='true']")) continue;
    if (node.textContent?.trim()) words.push(node.textContent);
  }
  return words.join(" ");
}

/** The models the site offers: its menu opened, read, and closed again. */
export async function relayModels(provider: Provider): Promise<{ current?: string; models: RelayModel[] }> {
  const menu = await openModelMenu(provider);
  const models = menuItems(menu).map(model).filter(each => each.label);
  closeMenu(menu);
  await settle();
  // The menu's own name for the model first: the picker may word it otherwise (Gemini's « Gemini Neon »).
  const current = models.find(each => each.selected)?.label ?? currentModel(provider);
  return { ...(current ? { current } : {}), models };
}

/** Picks a model in the site's menu; returns the one the site then shows. */
export async function relayChooseModel(provider: Provider, label: string): Promise<string | undefined> {
  if (isStreaming(relayControls(provider))) throw new RelayError("Le site écrit encore sa réponse : le modèle se change après.");
  const menu = await openModelMenu(provider);
  const item = menuItems(menu).find(each => itemLabel(each) === label);
  if (!item) {
    closeMenu(menu);
    throw new RelayError("Le modèle « " + label + " » n’est plus proposé par le site.");
  }
  press(item);
  await waitFor(() => !menu.isConnected || menu.hidden || menu.getAttribute("data-state") === "closed", 2000);
  if (menu.isConnected && !menu.hidden && menu.getAttribute("data-state") !== "closed") closeMenu(menu);
  await settle();
  return label;
}

const MENU = "[role='menu'], [role='listbox']";
const MENU_ITEM = "[role='menuitemradio'], [role='menuitem'], [role='option']";

/** Opens the model menu as a pointer would (some menus ignore a bare click), or by keyboard. */
async function openModelMenu(provider: Provider): Promise<HTMLElement> {
  const picker = first<HTMLElement>(relayControls(provider).model);
  if (!picker) throw new RelayError("Sélecteur de modèle introuvable sur la page.");
  const before = new Set(document.querySelectorAll(MENU));
  const opened = () => Array.from(document.querySelectorAll<HTMLElement>(MENU)).reverse()
    .find(menu => !before.has(menu) || menu.getAttribute("data-state") === "open") ?? null;
  // A pointer first, then a click alone: some pickers toggle on both, and would close again.
  pointer(picker);
  let menu = await waitFor(opened, 800);
  if (!menu) {
    picker.click();
    menu = await waitFor(opened, 1200);
  }
  if (!menu) {
    picker.focus();
    picker.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
    menu = await waitFor(opened, 1500);
  }
  if (!menu) throw new RelayError("Le menu des modèles ne s’est pas ouvert.");
  await settle();
  return menu;
}

/**
 * The menu's model entries: its choices if it has any, and not the ones opening another menu (« Niveau de réflexion », « Older models »),
 * nor links or offers to upgrade, nor disabled ones.
 */
function menuItems(menu: Element): HTMLElement[] {
  // Where the menu has choices, only they are models: ChatGPT's also holds a header and a « Power » slider.
  const radios = menu.querySelectorAll<HTMLElement>("[role='menuitemradio'], [role='option']");
  return Array.from(radios.length ? radios : menu.querySelectorAll<HTMLElement>(MENU_ITEM)).filter(item => {
    const popup = item.getAttribute("aria-haspopup");
    if (popup && popup !== "false") return false;
    if (item.hasAttribute("aria-expanded") || item.classList.contains("expandable")) return false;
    if (/upsell|upgrade/i.test((item.getAttribute("data-test-id") ?? "") + (item.getAttribute("data-testid") ?? ""))) return false;
    return !item.closest("a[href]") && item.getAttribute("aria-disabled") !== "true";
  });
}

const NAME = "[data-testid*='title'], .label, .title, [class*='title' i]:not([class*='container' i])";
const DETAIL = ".sublabel, .description, [class*='description' i], [class*='sublabel' i], [class*='subtitle' i]";

function model(item: HTMLElement): RelayModel {
  const label = itemLabel(item);
  const detail = clean(item.querySelector(DETAIL)?.textContent ?? "");
  return { label, ...(detail && detail !== label ? { detail } : {}), selected: isChecked(item) };
}

/** An entry's name: its title, else its first line, without the description under it. */
function itemLabel(item: HTMLElement): string {
  const named = item.querySelector(NAME);
  if (named) return clean(visibleText(named));
  const lines = typeof item.innerText === "string" ? item.innerText.split("\n").filter(line => line.trim()) : [];
  return clean(lines[0] ?? visibleText(item));
}

function isChecked(item: Element): boolean {
  return item.getAttribute("aria-checked") === "true" || item.getAttribute("aria-selected") === "true" || item.getAttribute("data-state") === "checked";
}

/** A mouse press without the click that follows it. */
function pointer(element: HTMLElement): void {
  const init = { bubbles: true, cancelable: true, button: 0, pointerType: "mouse", isPrimary: true, pointerId: 1 };
  const Pointer = typeof PointerEvent === "function" ? PointerEvent : MouseEvent;
  element.dispatchEvent(new Pointer("pointerdown", init));
  element.dispatchEvent(new MouseEvent("mousedown", init));
  element.dispatchEvent(new Pointer("pointerup", init));
  element.dispatchEvent(new MouseEvent("mouseup", init));
}

function press(element: HTMLElement): void {
  pointer(element);
  element.click();
}

function closeMenu(menu: Element): void {
  const escape = { key: "Escape", code: "Escape", bubbles: true, cancelable: true };
  menu.dispatchEvent(new KeyboardEvent("keydown", escape));
  if (menu.isConnected && menu.getAttribute("data-state") !== "closed") document.dispatchEvent(new KeyboardEvent("keydown", escape));
}

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 80);
}

/** The send button, ready: not disabled, and not the stop button it turns into on some sites. */
function sendButton(site: SiteControls): HTMLButtonElement | null {
  for (const selector of site.send) {
    for (const button of document.querySelectorAll<HTMLButtonElement>(selector)) {
      if (button.disabled || button.getAttribute("aria-disabled") === "true") continue;
      if (site.streaming.some(stop => button.matches(stop))) continue;
      return button;
    }
  }
  return null;
}

function selectAll(element: HTMLElement): void {
  const range = document.createRange();
  range.selectNodeContents(element);
  const selection = getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function settle(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 150));
}

async function waitFor<T>(check: () => T | Promise<T>, timeout: number): Promise<T | undefined> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) return undefined;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}
