import type { SiteControls } from "./relay";

/** The separate site controls are deliberately scoped to the chat editor and its controls. */
const send = ['button[aria-label="Send" i]', 'button[aria-label="Send message" i]', 'button[aria-label="Submit" i]', 'button[aria-label="Envoyer" i]', 'button[aria-label="Envoyer le message" i]', '[data-testid="send-button"]', 'button[data-testid="submit-button"]', '[role="button"][aria-label="Send message" i]'];
const stop = ['button[aria-label*="stop" i]', 'button[aria-label*="arrêter" i]', 'button[aria-label*="interrompre" i]', '[data-testid="stop-button"]', '[data-testid="stop-generating-button"]', '[data-is-streaming="true"]'];
const model = ['button[data-testid="model-selector"]', 'button[data-testid="model-selector-button"]', 'button[data-testid="model-selector-trigger"]', 'button[aria-label*="model" i][aria-haspopup]', 'button[aria-label*="modèle" i][aria-haspopup]'];
const account = '[data-testid="user-menu"], [data-testid="profile-button"], [data-testid="account-menu"], button[aria-label*="account menu" i], button[aria-label*="menu du compte" i]';

export const extraRelayControls = {
  deepseek: {
    composer: ['textarea#chat-input', 'textarea[data-testid="chat-input"]', 'textarea[placeholder*="message" i]'],
    send: [...send, '[role="button"][aria-label="Send" i]'], streaming: stop, model, account
  },
  perplexity: {
    composer: ['#ask-input[contenteditable="true"]', 'textarea#ask-input', '[data-testid="search-input"][contenteditable="true"]', '[data-testid="query-input"][contenteditable="true"]', 'textarea[data-testid="search-input"]', 'div[role="textbox"][contenteditable="true"]', 'textarea[placeholder*="ask" i]'],
    send: [...send, '[data-ask-input-container] button[aria-label="Search" i]', '[data-ask-input-container] button[type="submit"]'], streaming: stop, model, account
  },
  mistral: {
    composer: ['div.ProseMirror[contenteditable="true"]', 'textarea[data-testid="chat-input"]', 'textarea[placeholder*="message" i]'],
    send: [...send, 'form:has(.ProseMirror) button[type="submit"]'], streaming: stop, model, account
  }
} satisfies Record<string, SiteControls & { account: string }>;
