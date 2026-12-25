import { sleep } from "@brinfolio/core/shared/clock";
import { extraRelayControls } from "./web-relay-controls";
import type { ArchivedMessage, Provider } from "@brinfolio/core/data/schema";
import { connectionRedirect, type ConnectionResult } from "@brinfolio/core/shared/provider-connection";
import type { RelayChoices, RelayModel } from "@brinfolio/core/plugins/contracts";
import { base64ToBytes, type MediaAttachment } from "@brinfolio/core/shared/media-attachments";

export type { RelayChoices, RelayModel };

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
  last?: { id?: string; role: ArchivedMessage["role"]; markdown: string; html: string };
}

export interface RelaySent {
  /** Messages in the page before this one. */
  before: number;
}

export interface SiteControls {
  composer: string[];
  send: string[];
  streaming: string[];
  /** The button that opens the site's model menu. */
  model: string[];
}

/** A model as the site's menu lists it (see @brinfolio/core/plugins/contracts). */

const controls: Partial<Record<Provider, SiteControls>> = {
  ...extraRelayControls,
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
      "button[aria-label='Select ChatGPT model']",
      "button[aria-haspopup='menu'][aria-label*='model' i]",
      "button[aria-haspopup='menu'][aria-label*='modèle' i]",
      "button[data-testid='model-switcher-dropdown-button']"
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
      // Its newer composer: « Interrompre la réponse », in place of the send button.
      "button[aria-label*='interrompre' i]",
      "button[aria-label*='stop response' i]",
      "model-response [aria-busy='true']"
    ],
    model: [
      "button[data-test-id='bard-mode-menu-button']",
      "gem-button.gds-mode-switch-button button",
      "button:has([data-test-id='logo-pill-label-container'])",
      "button[aria-label*='sélecteur de mode' i]",
      "button[aria-label*='mode selector' i]",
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
    let found: T | null = null;
    try {
      found = document.querySelector<T>(selector);
    } catch {
      continue; // a selector this browser does not know
    }
    if (found) return found;
  }
  return null;
}

export function isStreaming(site: SiteControls): boolean {
  return first(site.streaming) !== null;
}

/** Read only the controls of the page, without opening a menu or sending anything. */
export function relayConnection(provider: Provider): ConnectionResult {
  const visible = (element: Element) => {
    for (let node: Element | null = element; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (node.hasAttribute("hidden") || style.display === "none" || style.visibility === "hidden") return false;
    }
    return true;
  };
  const shown = (selector: string) => Array.from(document.querySelectorAll(selector)).some(visible);
  const inConversation = (node: Element) => node.closest('[data-message-author-role], [data-role="assistant"], [data-role="user"], [data-testid="answer"], [data-testid="query"], [data-testid="user-message"], [data-testid="assistant-message"], .ds-message, .ds-markdown, .prose, .user-message, .assistant-message');
  const shownControl = (selector: string) => Array.from(document.querySelectorAll(selector)).some(node => !inConversation(node) && visible(node));
  if (shown('#challenge-form, #cf-challenge, iframe[src*="challenges.cloudflare.com"], iframe[src*="hcaptcha.com/captcha"], iframe[src*="recaptcha"][title*="challenge" i]') ||
      /^(?:just a moment|un instant|checking your browser|verify you are human)/i.test(document.title)) {
    return { status: "verification", detail: "Le site affiche un contrôle de sécurité." };
  }
  const redirected = connectionRedirect(location.href);
  if (redirected) return redirected;
  if (shownControl('[data-testid="login-button"], [data-testid="signup-button"], form input[type="password"], a[href^="https://accounts.google.com/ServiceLogin"], a[href^="/login"], a[href^="/auth/login"], a[href^="/sign_in"]')) {
    return { status: "login", detail: "Le site affiche une invitation à se connecter." };
  }
  const extra = extraRelayControls[provider as keyof typeof extraRelayControls];
  const siteControls = "header button, header a, nav button, nav a, [role=navigation] button, [role=navigation] a, form button";
  // Those two sites use a sidebar made of divs and accessible buttons, rather than a nav.
  const clickable = provider === "deepseek" || provider === "perplexity"
    ? siteControls + ', button, a, [role="button"], [role="menuitem"]' : siteControls;
  const controls = Array.from(document.querySelectorAll(clickable)).filter(node =>
    !inConversation(node) && visible(node));
  const labelled = (pattern: RegExp) => controls.some(node => pattern.test((node.getAttribute("aria-label") || visibleText(node) || "").trim()));
  const signIn = /^(?:log in|login|sign in|sign up|se connecter|connexion|s’inscrire|s'inscrire|s’identifier|s'identifier)(?:\s+to\s+(?:deepseek|perplexity))?$/i;
  if (labelled(signIn)) {
    return { status: "login", detail: "Le site affiche une invitation à se connecter." };
  }
  const account = shownControl({
    claude: '[data-testid="user-menu"], [data-testid="user-menu-trigger"], [data-testid="user-menu-button"], [data-testid="profile-button"], button[data-testid="account-menu"], button[aria-label*="account menu" i], button[aria-label*="menu du compte" i], button[aria-label*="profile menu" i], nav a[href="/recents"], nav a[href="/settings/profile"]',
    chatgpt: '[data-testid="profile-button"], [data-testid="user-menu-button"], [data-testid="user-menu"], button[aria-label*="account menu" i], button[aria-label*="menu du compte" i], button[aria-label*="profile menu" i]',
    gemini: 'a[aria-label^="Google Account" i], a[aria-label^="Compte Google" i], button[aria-label^="Google Account" i], button[aria-label^="Compte Google" i], a[href^="https://accounts.google.com/SignOutOptions"]'
  }[provider as "claude" | "chatgpt" | "gemini"] ?? extra?.account ?? "never-match") ||
    !!extra && labelled(/^(?:my profile|mon profil|my account|mon compte|sign out|log out|se déconnecter|déconnexion)$/i);
  const site = relayControls(provider);
  const composer = site.composer.some(shown);
  if (composer && account) return { status: "connected", detail: "Compte reconnu et zone de saisie disponible.", ready: true, account: true };
  // Claude's signed-in conversation interface exposes both the prompt and the model picker.
  if (provider === "claude" && composer && site.model.some(shown)) {
    return { status: "connected", detail: "Interface de conversation Claude et sélecteur de modèle disponibles." };
  }
  // Perplexity's account details are restricted to a signed-in account. Detect only the
  // presence of its profile controls, never their values. This page is checked after the composer.
  if (provider === "perplexity" && /^\/account\/details\/?$/.test(location.pathname)) {
    const fields = Array.from(document.querySelectorAll('label, h1, h2, h3, [role="heading"]')).filter(visible);
    const field = (pattern: RegExp) => fields.some(node => pattern.test(visibleText(node).trim()));
    const details = field(/^(?:email(?: address)?|e-?mail|adresse e-?mail|adresse électronique)$/i) &&
      field(/^(?:username|user name|display name|nom d’utilisateur|nom d'utilisateur|nom affiché)$/i);
    if (account || details || labelled(/^(?:delete account|delete my account|supprimer (?:mon|le) compte)$/i)) {
      return { status: "unknown", detail: "Compte reconnu sur la page des paramètres.", ready: false, account: true };
    }
  }
  if (composer) return { status: "unknown", detail: "Zone de saisie disponible ; session du compte non confirmée.", ready: true };
  return { status: "unavailable", detail: "Zone de saisie introuvable sur la page.", ready: false };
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
    ...(last ? { last: { id: last.id, role: last.role, markdown: last.markdown || last.text, html: last.html } } : {})
  };
}

/**
 * Reconstructs browser File instances from serialized MediaAttachments and attaches them to the
 * site's composer via its `<input type="file">` when present, falling back to paste/drop events.
 */
export async function relayAttachFiles(
  composer: HTMLElement,
  attachments: readonly MediaAttachment[]
): Promise<boolean> {
  if (!attachments.length) return false;
  const transfer = new DataTransfer();
  for (const att of attachments) {
    const bytes = base64ToBytes(att.base64);
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    transfer.items.add(new File([buffer], att.name, { type: att.mimeType }));
  }
  const container = composer.closest("form, fieldset, [class*='composer' i], [class*='input' i], main") ?? document.body;
  const candidates = [
    ...Array.from(container.querySelectorAll<HTMLInputElement>("input[type='file']")),
    ...Array.from(document.querySelectorAll<HTMLInputElement>("input[type='file']"))
  ];
  const fileInput = candidates.find(input => !input.disabled);
  if (fileInput) {
    try {
      fileInput.files = transfer.files;
    } catch {
      Object.defineProperty(fileInput, "files", { value: transfer.files, configurable: true });
    }
    fileInput.dispatchEvent(new Event("input", { bubbles: true }));
    fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
    return true;
  }
  // Fallback: paste or drop onto the composer (works on ProseMirror/Quill editors when no file input is mounted).
  composer.focus();
  composer.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
  await settle();
  if (typeof DragEvent === "function") {
    composer.dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }));
    await settle();
  }
  return true;
}

/**
 * Puts `text` (and optional `attachments`) in the composer and sends it. Pasted, as a person would:
 * the editor then makes paragraphs of its lines (and Claude a file of a very long text). Typed
 * instead where the paste left the composer empty.
 */
export async function relaySend(
  provider: Provider,
  text: string,
  count: () => Promise<number>,
  attachments?: readonly MediaAttachment[]
): Promise<RelaySent> {
  const site = relayControls(provider);
  if (isStreaming(site)) throw new RelayError("Le site écrit encore sa réponse précédente.");
  const composer = first<HTMLElement>(site.composer);
  if (!composer) throw new RelayError("Zone de saisie introuvable sur la page (connexion requise, ou le site a changé).");
  const before = await count();
  const hasAttachments = Boolean(attachments?.length);
  const hasText = Boolean(text.trim());
  const value = () => composer instanceof HTMLTextAreaElement || composer instanceof HTMLInputElement ? composer.value.trim() : composer.textContent?.trim();
  composer.focus();
  if (value()) {
    if (composer instanceof HTMLTextAreaElement || composer instanceof HTMLInputElement) composer.select();
    else selectAll(composer);
  } // A draft left there: replaced.
  if (hasAttachments && attachments) {
    await relayAttachFiles(composer, attachments);
    await sleep(450);
  }
  const slow = Math.min(25_000, Math.round(text.length / 3)) + (hasAttachments ? 4_000 : 0);
  if (hasText) {
    // DeepSeek converts a large paste into an attachment. Insert into its controlled field once.
    const nativeDeepSeek = provider === "deepseek" && composer instanceof HTMLTextAreaElement;
    if (nativeDeepSeek) {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(composer, text);
      composer.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    } else {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      composer.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }
    await settle();
    // A long text takes the editor a while to lay out: typing it again then would send it twice.
    if (!value() && slow > 1000) await waitFor(() => value() || sendButton(site), slow);
    const extra = Object.hasOwn(extraRelayControls, provider);
    const field = composer instanceof HTMLTextAreaElement || composer instanceof HTMLInputElement;
    if ((!value() && (provider === "gemini" || field || extra || !sendButton(site))) || (extra && field && value() !== text.trim())) {
      if (composer instanceof HTMLTextAreaElement || composer instanceof HTMLInputElement) {
        const prototype = composer instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(composer, text);
        composer.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      } else document.execCommand("insertText", false, text);
      await settle();
    }
    if ((provider === "gemini" || extra) && !value()) {
      throw new RelayError("Le site n’a pas inséré la question dans la zone de saisie.");
    }
    if (extra && field && value() !== text.trim()) throw new RelayError("Le contenu saisi ne correspond pas à la question.");
  }
  const extra = Object.hasOwn(extraRelayControls, provider);
  const button = await waitFor(() => sendButton(site, extra ? composer : undefined), 5000 + slow);
  if (button) button.click();
  else composer.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true, cancelable: true }));
  // Sent once the site has taken it: a reply under way, a new message, or the composer emptied.
  const taken = await waitFor(async () => isStreaming(site) || await count() > before || (hasText && !value()), 8000 + slow);
  if (!taken && provider !== "deepseek") throw new RelayError("Le message n’est pas parti : le bouton d’envoi est introuvable ou inactif" +
    (text.length > 20_000 ? " (" + Math.round(text.length / 1000) + " 000 caractères : le site les refuse peut-être)." : "."));
  return { before };
}

/** The model the site will answer with, as its picker shows it. */
export function currentModel(provider: Provider): string | undefined {
  const picker = provider === "deepseek" ? pickers(provider)?.[0] : first<HTMLElement>(relayControls(provider).model);
  if (!picker) return undefined;
  const label = picker.getAttribute("aria-label")?.match(/(?:^Model|^Modèle|current mode|actuellement|currently)\s*:?\s*(.+)$/i)?.[1];
  return clean(label ?? visibleText(picker)) || undefined;
}

/** An element's words, spaced as they show: icon ligatures and screen-reader text left out. */
export function visibleText(element: Element): string {
  const words: string[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    // Icons and screen-reader text inside it; not a folded list around it (ChatGPT hides its models so).
    const hidden = node.parentElement?.closest("mat-icon, gem-icon, svg, .sr-only, [aria-hidden='true']");
    if (hidden && (hidden === element || element.contains(hidden))) continue;
    if (node.textContent?.trim()) words.push(node.textContent);
  }
  return words.join(" ");
}

/** The models and power levels the site offers: its menu opened, read, and closed again. */
function deepSeekThinking(): { button: HTMLElement; label: string; on: boolean } | undefined {
  const button = Array.from(document.querySelectorAll<HTMLElement>('button, [role="button"], .ds-toggle-button'))
    .find(each => !each.closest('[item-key]') && /^deep\s*think\b/i.test(visibleText(each).trim()) &&
      (each.hasAttribute("aria-pressed") || each.hasAttribute("aria-checked") || each.classList.contains("ds-toggle-button")));
  return button ? { button, label: clean(visibleText(button)), on: button.getAttribute("aria-pressed") === "true" || isChecked(button) || button.classList.contains("ds-toggle-button--selected") || button.classList.contains("ds-toggle-button--active") } : undefined;
}

export async function relayModels(provider: Provider): Promise<RelayChoices> {
  const thinking = provider === "deepseek" ? deepSeekThinking() : undefined;
  if (thinking && !pickers(provider)) {
    return { models: [], power: { current: thinking.on ? thinking.label : "Standard",
      levels: [{ label: "Standard", selected: !thinking.on }, { label: thinking.label, selected: thinking.on }] } };
  }
  // The menu with the models first; a picker with only the power (ChatGPT's compact one) otherwise.
  const read = (needModels: boolean) => inModelMenus(provider, async (menu, found) => {
    if (found.defaultOnly) return { models: [], defaultOnly: true };
    const models = found.models.map(model).filter(each => each.label);
    if (needModels ? !models.length : !found.power) return undefined;
    const levels = await powerLevels(menu, found.power);
    // The menu's own name for the model first: the picker may word it otherwise (Gemini's « Gemini Neon »).
    // Without models in the menu, the picker's words are no model's name (ChatGPT's « Select effort »).
    const pickerLabel = currentModel(provider);
    const current = models.find(each => each.selected)?.label ?? (models.length && (provider !== "mistral" || models.some(each => each.label === pickerLabel)) ? pickerLabel : undefined);
    const level = levels.find(each => each.selected)?.label ?? levels.find(each => each.label === pickerLabel)?.label;
    return {
      ...(current ? { current } : {}),
      models,
      ...(levels.length ? { power: { ...(level ? { current: level } : {}), levels } } : {})
    };
  });
  const found = await read(true);
  if (found) return found;
  const seen: string[] = [];
  await inModelMenus(provider, async (menu, read) => {
    seen.push(describe(read, menu));
    return undefined;
  }, { onPicker: picker => seen.push("« " + clean(picker.getAttribute("aria-label") ?? visibleText(picker)) + " » (" + innerWidth + " px)") });
  return { ...(await read(false) ?? { models: [] }), seen };
}

/** Picks a model in the site's menu; returns the one the site then shows. */
export async function relayChooseModel(provider: Provider, label: string): Promise<string | undefined> {
  if (isStreaming(relayControls(provider))) throw new RelayError("Le site écrit encore sa réponse : le modèle se change après.");
  const chosen = await inModelMenus(provider, async (_menu, found) => {
    const item = found.models.find(each => itemLabel(each) === label);
    if (!item) return undefined;
    press(item);
    await settle();
    return label;
  });
  if (!chosen) throw new RelayError("Le modèle « " + label + " » n’est plus proposé par le site.");
  return chosen;
}

/** Sets how hard the model thinks: Claude's « Effort », ChatGPT's « Power » slider, Gemini's « Niveau de réflexion ». */
export async function relayChoosePower(provider: Provider, label: string, index: number): Promise<string | undefined> {
  if (isStreaming(relayControls(provider))) throw new RelayError("Le site écrit encore sa réponse : la puissance se change après.");
  const thinking = provider === "deepseek" ? deepSeekThinking() : undefined;
  if (thinking && (label === "Standard" || label === thinking.label)) {
    const desired = label !== "Standard";
    if (thinking.on !== desired) {
      thinking.button.click();
      await settle();
    }
    const actual = deepSeekThinking();
    if (actual && actual.on === desired) return label;
    throw new RelayError("Le réglage DeepThink n’a pas été confirmé par le site.");
  }
  const chosen = await inModelMenus(provider, async (menu, { power }) => {
    if (!power) return undefined;
    return setPower(menu, power, label, index);
  }, { modelsFirst: true });
  if (!chosen) throw new RelayError("Le site ne propose plus de réglage de puissance.");
  return chosen;
}

async function setPower(menu: HTMLElement, power: PowerControl, label: string, index: number): Promise<string> {
  if (power.kind === "slider") {
    const min = Number(power.slider.getAttribute("aria-valuemin") ?? 0);
    if (!await setSlider(power.slider, min + index)) throw new RelayError("Le curseur de puissance du site n’a pas bougé.");
    await settle();
    return sliderName(menu, power.slider) ?? label;
  }
  const items = power.kind === "radios" ? power.items : (await openSubmenu(menu, power.trigger)).items;
  const item = items.find(each => itemLabel(each) === label);
  if (!item) throw new RelayError("Le niveau « " + label + " » n’est plus proposé par le site.");
  press(item);
  await settle();
  return label;
}

/**
 * Opens each of the site's pickers in turn and hands its menu over, until one gives a result; every
 * menu opened is closed again.
 */
async function inModelMenus<T>(
  provider: Provider,
  use: (menu: HTMLElement, found: MenuRead) => Promise<T | undefined>,
  { modelsFirst = false, onPicker = (_picker: HTMLElement) => {} } = {}
): Promise<T | undefined> {
  // The menu that also lists the models first: the one read for the chip, not a compact copy of its power.
  if (modelsFirst) {
    const result = await inModelMenus(provider, (menu, found) => found.models.some(item => itemLabel(item)) ? use(menu, found) : Promise.resolve(undefined));
    if (result !== undefined) return result;
  }
  // A new conversation's page may build its picker well after its composer (Gemini, in a window not drawn).
  const candidates = await waitFor(() => pickers(provider), 20_000);
  if (!candidates) throw new RelayError("Sélecteur de modèle introuvable sur la page.");
  let opened = false;
  for (const picker of candidates.slice(0, 4)) {
    onPicker(picker);
    const menu = await openModelMenu(picker);
    if (!menu) continue;
    opened = true;
    try {
      const result = await use(menu, readMenu(menu, provider));
      if (result !== undefined) return result;
    } finally {
      await closeMenus();
    }
  }
  if (!opened) throw new RelayError("Le menu des modèles ne s’est pas ouvert.");
  return undefined;
}

/** A menu, said in a few words: its entries by role and name. */
function describe(read: MenuRead, menu: HTMLElement): string {
  const entries = Array.from(menu.querySelectorAll<HTMLElement>(MENU_ITEM)).slice(0, 12)
    .map(item => (item.getAttribute("role") ?? "").replace("menuitem", "") + ":" + (itemLabel(item) || item.getAttribute("aria-label") || "?"));
  return "  → " + (entries.join(", ") || "vide") + (read.power ? " [puissance : " + read.power.kind + "]" : "");
}

/** The buttons that may open the model menu, in the order of the site's selectors. */
export function pickers(provider: Provider): HTMLElement[] | undefined {
  const found: HTMLElement[] = [];
  for (const selector of relayControls(provider).model) {
    try {
      for (const each of document.querySelectorAll<HTMLElement>(selector)) if (!found.includes(each)) found.push(each);
    } catch {
      // a selector this browser does not know
    }
  }
  if (provider === "deepseek") {
    for (const button of document.querySelectorAll<HTMLElement>('button, [role="button"], [role="combobox"], .ds-dropdown-trigger')) {
      if (button.closest('[item-key], nav, aside, [role="menu"], [role="listbox"], .ds-dropdown-menu') || found.includes(button)) continue;
      if (/^(instant|expert|flash|pro)$/i.test(visibleText(button).trim()) &&
          !button.matches('[aria-haspopup], [role="combobox"], .ds-dropdown-trigger')) continue;
      const name = clean(button.getAttribute("aria-label") || visibleText(button));
      if (/^(?:(?:select|choose|changer de) (?:model|modèle)|deepseek[- ](?:v\d|r\d)|instant$|expert$|flash$|pro$)/i.test(name)) found.push(button);
    }
  }
  return found.length ? found : undefined;
}

type PowerControl =
  | { kind: "radios"; items: HTMLElement[] }
  | { kind: "slider"; slider: HTMLElement }
  | { kind: "submenu"; trigger: HTMLElement };

/** What sets the power, named so in the menu. */
const POWER = /^(effort|power|puissance|niveau de réflexion|niveau d.effort|réflexion|thinking|reasoning)/i;

/** The menu's models, and its power control: a group of levels, a slider, or a submenu. */
interface MenuRead {
  defaultOnly?: boolean;
  models: HTMLElement[];
  power?: PowerControl;
}

export function readMenu(menu: Element, provider?: Provider): MenuRead {
  const radios = Array.from(menu.querySelectorAll<HTMLElement>("[role='menuitemradio'], [role='option']"));
  const entries = menuItems(menu, provider === "mistral");
  const offer = /^(?:upgrade\b|access (?:the )?(?:top|best) ai models\b|accéde[rz] aux meilleurs modèles\b|passer à (?:pro|l.offre)\b)/i;
  const available = provider === "perplexity" || provider === "mistral" ? entries.filter(item => !offer.test(itemLabel(item))) : entries;
  const levels = provider === "mistral" ? available.filter(item => /^(fast|think|rapide|réflexion)$/i.test(itemLabel(item))) : radios.filter(item => POWER.test(groupName(item)));
  // Not a level, nor the entry holding a slider (ChatGPT's « Power »).
  const models = available.filter(item => !levels.includes(item) && !item.querySelector("[role='slider']"));
  if (levels.length) return { models, power: { kind: "radios", items: levels } };
  const slider = menu.querySelector<HTMLElement>("[role='slider']");
  if (slider) return { models, power: { kind: "slider", slider } };
  const trigger = Array.from(menu.querySelectorAll<HTMLElement>("[role='menuitem']")).find(item => isSubmenu(item) && POWER.test(itemLabel(item)));
  if (provider === "perplexity" && !models.length && entries.some(item => offer.test(itemLabel(item)))) return { models, defaultOnly: true };
  return { models, ...(trigger ? { power: { kind: "submenu" as const, trigger } } : {}) };
}

/** The heading of the group an entry is in, like Claude's « Effort » above its levels. */
function groupName(item: Element): string {
  const group = item.closest("[role='group']");
  if (!group) return "";
  const heading = Array.from(group.children).find(child => !child.hasAttribute("role") && !child.querySelector("[role]") && child.textContent?.trim());
  return clean(heading?.textContent ?? group.getAttribute("aria-label") ?? "");
}

/** The levels by name; `trace`, for a diagnosis, gets what a slider said at each notch. */
export async function powerLevels(menu: Element, power: PowerControl | undefined, trace?: string[]): Promise<RelayModel[]> {
  if (!power) return [];
  if (power.kind === "radios") return power.items.map(model).filter(each => each.label);
  if (power.kind === "submenu") return (await openSubmenu(menu, power.trigger)).items.map(model).filter(each => each.label);
  return sliderLevels(menu, power.slider, trace);
}

/**
 * A slider's levels by name: the site only names the one it is on (« High, 3 of 5. »), so each is
 * visited in turn and the slider put back where it was.
 */
async function sliderLevels(menu: Element, slider: HTMLElement, trace?: string[]): Promise<RelayModel[]> {
  const min = Number(slider.getAttribute("aria-valuemin") ?? 0);
  const max = Number(slider.getAttribute("aria-valuemax"));
  const start = sliderValue(slider);
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(start) || max < min || max - min > 10) return [];
  const names: string[] = [];
  for (let value = min; value <= max; value++) {
    const reached = await setSlider(slider, value);
    // The announcement follows the slider late: only one that says this position names it (« High, 3 of 5. »).
    const name = reached ? await waitFor(() => sliderNameAt(menu, slider, value - min + 1), 900) : undefined;
    names.push(name ?? "Niveau " + (value - min + 1));
    trace?.push("cran " + (value - min + 1) + " : " + (reached ? "atteint" : "non atteint") + ", valeur " + slider.getAttribute("aria-valuenow") +
      ", texte « " + (slider.getAttribute("aria-valuetext") ?? "") + " », annonce « " + clean(menu.querySelector("[role='status']")?.textContent ?? "") + " » → " + names.at(-1));
  }
  await setSlider(slider, start);
  return names.map((label, at) => ({ label, selected: at + min === start }));
}

function sliderValue(slider: Element): number {
  return Number(slider.getAttribute("aria-valuenow"));
}

/** Moves a slider by its arrow keys, one step at a time, until it shows the value. */
async function setSlider(slider: HTMLElement, target: number): Promise<boolean> {
  for (let step = 0; step < 12 && sliderValue(slider) !== target; step++) {
    const from = sliderValue(slider);
    key(slider, from < target ? "ArrowRight" : "ArrowLeft");
    if (await waitFor(() => sliderValue(slider) !== from, 600) === undefined) return false;
  }
  await sleep(60);
  return sliderValue(slider) === target;
}

/**
 * The slider's level at this position (from 1): its value text, or an announcement that says the
 * position (« High, 3 of 5. »); one that says no position is taken as it is.
 */
export function sliderNameAt(menu: Element, slider: Element, position: number): string | undefined {
  const text = slider.getAttribute("aria-valuetext") ?? menu.querySelector("[role='status']")?.textContent ?? "";
  const at = /,\s*(\d+)\s+(?:of|sur|de)\s+\d+/i.exec(text);
  if (at && Number(at[1]) !== position) return undefined;
  return sliderName(menu, slider);
}

/** The slider's level, as the site names it: its value text, or its announcement (« High, 3 of 5. »). */
function sliderName(menu: Element, slider: Element): string | undefined {
  const text = slider.getAttribute("aria-valuetext") ?? menu.querySelector("[role='status']")?.textContent ?? "";
  const name = clean(text.split(",")[0] ?? "");
  return name && !/^\d+$/.test(name) ? name : undefined;
}

/** Opens a submenu, or unfolds it in place: hovered, then by keyboard, then pressed. Its entries. */
export async function openSubmenu(menu: Element, trigger: HTMLElement): Promise<{ items: HTMLElement[] }> {
  const menus = new Set(document.querySelectorAll(MENU));
  const items = new Set(menu.querySelectorAll(MENU_ITEM));
  const found = () => {
    const sub = Array.from(document.querySelectorAll<HTMLElement>(MENU)).find(each => !menus.has(each));
    if (sub) return menuItems(sub);
    const added = Array.from(menu.querySelectorAll<HTMLElement>(MENU_ITEM)).filter(item => !items.has(item) && !isSubmenu(item));
    return added.length ? added : undefined;
  };
  const attempts = [() => hover(trigger), () => { trigger.focus(); key(trigger, "ArrowRight"); }, () => press(trigger)];
  for (const attempt of attempts) {
    attempt();
    if (await waitFor(found, 700)) {
      await settle();
      return { items: found() ?? [] };
    }
  }
  return { items: [] };
}

export const MENU = "[role='menu'], [role='listbox'], .ds-dropdown-menu";
export const MENU_ITEM = "[role='menuitemradio'], [role='menuitem'], [role='option'], .ds-dropdown-menu-option";

/** Opens the model menu as a pointer would (some menus ignore a bare click), or by keyboard. */
export async function openModelMenu(picker: HTMLElement): Promise<HTMLElement | undefined> {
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
  if (menu) await settle();
  return menu ?? undefined;
}

/**
 * The menu's model entries: its choices if it has any, and not the ones opening another menu (« Niveau de réflexion », « Older models »),
 * nor links or offers to upgrade, nor disabled ones.
 */
function menuItems(menu: Element, mixedRoles = false): HTMLElement[] {
  // Where the menu has choices, only they are models: ChatGPT's also holds a header and a « Power » slider.
  const radios = menu.querySelectorAll<HTMLElement>("[role='menuitemradio'], [role='option']");
  return Array.from(radios.length && !mixedRoles ? radios : menu.querySelectorAll<HTMLElement>(MENU_ITEM)).filter(item => {
    if (isSubmenu(item)) return false;
    if (/upsell|upgrade/i.test((item.getAttribute("data-test-id") ?? "") + (item.getAttribute("data-testid") ?? ""))) return false;
    return !item.matches(":disabled, [data-disabled]") && !item.closest("a[href]") && item.getAttribute("aria-disabled") !== "true";
  });
}

/** An entry that opens another menu (« Older models ») or unfolds one (« Niveau de réflexion »). */
export function isSubmenu(item: Element): boolean {
  const popup = item.getAttribute("aria-haspopup");
  return Boolean(popup && popup !== "false") || item.hasAttribute("aria-expanded") || item.classList.contains("expandable");
}

const NAME = "[data-testid*='title'], .label, .title, [class*='title' i]:not([class*='container' i])";
const DETAIL = ".sublabel, .description, [class*='description' i], [class*='sublabel' i], [class*='subtitle' i], .cds-badge, [class*='footnote' i], .text-tertiary";

function model(item: HTMLElement): RelayModel {
  const label = itemLabel(item);
  const detail = clean(item.querySelector(DETAIL)?.textContent ?? "");
  return { label, ...(detail && detail !== label ? { detail } : {}), selected: isChecked(item) };
}

/** An entry's name: its title, else its first line, without the description under it. */
export function itemLabel(item: HTMLElement): string {
  // Its title, or the innermost of its truncated lines: Claude's « Medium » without its « Recommended » badge.
  const named = item.querySelector(NAME) ?? Array.from(item.querySelectorAll(".truncate")).find(each => !each.querySelector(".truncate"));
  if (named) return clean(visibleText(named));
  const lines = typeof item.innerText === "string" ? item.innerText.split("\n").filter(line => line.trim()) : [];
  return clean(lines[0] ?? visibleText(item));
}

export function isChecked(item: Element): boolean {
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

function hover(element: HTMLElement): void {
  const init = { bubbles: true, cancelable: true, pointerType: "mouse", isPrimary: true, pointerId: 1 };
  const Pointer = typeof PointerEvent === "function" ? PointerEvent : MouseEvent;
  for (const type of ["pointerover", "pointerenter", "pointermove"]) element.dispatchEvent(new Pointer(type, init));
  for (const type of ["mouseover", "mouseenter", "mousemove"]) element.dispatchEvent(new MouseEvent(type, init));
}

function key(element: HTMLElement, name: string): void {
  element.dispatchEvent(new KeyboardEvent("keydown", { key: name, code: name, bubbles: true, cancelable: true }));
}

function isOpen(menu: Element): boolean {
  return menu.isConnected && !(menu as HTMLElement).hidden && menu.getAttribute("data-state") !== "closed";
}

/** Closes the menus still open, submenus first, one Escape at a time. */
export async function closeMenus(): Promise<void> {
  for (let tries = 0; tries < 3; tries++) {
    const open = Array.from(document.querySelectorAll(MENU)).filter(isOpen);
    const last = open[open.length - 1];
    if (!last) return;
    closeMenu(last);
    await settle();
  }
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
function sendButton(site: SiteControls, composer?: HTMLElement): HTMLButtonElement | null {
  const fieldForm = composer?.closest("form, [data-ask-input-container]");
  const root = composer?.closest("main") ?? document;
  for (const selector of site.send) {
    for (const button of (fieldForm ?? root).querySelectorAll<HTMLButtonElement>(selector)) {
      if (button.disabled || button.getAttribute("aria-disabled") === "true" ||
          button.closest("[hidden], [inert], [aria-hidden=true]")) continue;
      const style = getComputedStyle(button);
      if (style.display === "none" || style.visibility === "hidden") continue;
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
  return sleep(150);
}

async function waitFor<T>(check: () => T | Promise<T>, timeout: number): Promise<T | undefined> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) return undefined;
    await sleep(100);
  }
}
