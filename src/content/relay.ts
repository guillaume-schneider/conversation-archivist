import type { ArchivedMessage, Provider } from "../shared/schema";

/**
 * The site's half of « Répondre » in the archives page: types a message into the real
 * conversation and sends it, then tells how the reply is going. The archives page drives it
 * from a window of its own (see RelaySession), one message at a time, each one asked for by
 * the person. Only Claude for now: each site needs its own composer, send and stop buttons.
 */

export interface RelayState {
  /** The composer is there: a message can be sent. */
  ready: boolean;
  /** The site is still writing a reply. */
  streaming: boolean;
  /** The page's address, and its conversation once the site has made one (a new one has none before its first message). */
  url: string;
  conversationKey?: string;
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
  return {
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
  if (isStreaming(site)) throw new RelayError("Claude écrit encore sa réponse précédente.");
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

function sendButton(site: SiteControls): HTMLButtonElement | null {
  const button = first<HTMLButtonElement>(site.send);
  return button && !button.disabled && button.getAttribute("aria-disabled") !== "true" ? button : null;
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
