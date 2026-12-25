import type { ArchivedMessage, MessageRole, ConversationMetadata } from "../data/schema";
import { stableId, textOf, wait } from "../shared/utils";
import { webProviders, type Site } from "../shared/web-providers";
import { BaseDomAdapter } from "./base-dom-adapter";
import { buildMessage, messageIdFor } from "./message-extractor";
import { extractMetadata } from "./metadata-extractor";
import { findMessageWrapper, registerMessageWrapper } from "./message-wrapper";
import { ThreadCapture, type ThreadMessage } from "./thread-capture";
import type { AdapterSelectors, CaptureControl, PreparationResult } from "./types";

interface TurnSelectors {
  user: string;
  assistant: string;
  userContent: string;
  assistantContent: string;
  sources: string[];
}

const markedUser = '[data-message-author-role="user"], [data-role="user"], [data-testid="user-message"]';
const markedAssistant = '[data-message-author-role="assistant"], [data-role="assistant"], [data-testid="assistant-message"]';
const markedContent = '[data-testid="message-content"], .markdown, .prose';
const sources = ['a[href][data-citation-index]', 'a[href][class*="citation" i]', '[data-testid="citation"]', 'a[href][aria-label*="source" i]'];

/** Read message bodies in page order, retaining the original markup and source/attachment wrapper. */
abstract class WebDomAdapter extends BaseDomAdapter {
  abstract override provider: Site;
  protected abstract turns: TurnSelectors;

  get selectors(): AdapterSelectors {
    return {
      messageContainers: [this.turns.user + ", " + this.turns.assistant],
      assistantHints: [], userHints: [],
      contentContainers: [this.turns.userContent, this.turns.assistantContent],
      sourceCandidates: this.turns.sources,
      attachmentCandidates: ['img[src]', 'a[download]', 'a[href$=".pdf" i]', 'a[href$=".docx" i]'],
      artifactCandidates: []
    };
  }

  canHandle(location: Location): boolean {
    return location.origin === new URL(webProviders[this.provider].home).origin;
  }

  override async extractConversationMetadata(): Promise<ConversationMetadata> {
    const result = extractMetadata(document.querySelector('[data-testid="thread-title"], [data-testid="chat-title"], [data-testid="conversation-title"]'));
    return { ...result, title: result.title.replace(/\s*[-|·]\s*(?:DeepSeek|Perplexity|Mistral|Le Chat|Vibe)\s*$/i, "").trim() || "Nouvelle conversation" };
  }

  override async extractMessages(): Promise<ArchivedMessage[]> {
    const selectors = this.turns;
    const candidates = Array.from(document.querySelectorAll(selectors.user + ", " + selectors.assistant));
    const messages: ArchivedMessage[] = [];
    const seen = new Set<string>();
    for (const element of candidates) {
      if (element.closest('nav, aside, [hidden], [contenteditable="true"], [role="dialog"]')) continue;
      const role: MessageRole = element.matches(selectors.user) ? "user" : "assistant";
      if (candidates.some(parent => parent !== element && parent.contains(element))) continue;
      const body = role === "user" ? selectors.userContent : selectors.assistantContent;
      const contents = element.matches(body) ? [element] : Array.from(element.querySelectorAll(body)).filter(candidate => !candidate.parentElement?.closest(body) || !element.contains(candidate.parentElement.closest(body)));
      const blocks = contents.length ? contents : [element];
      if (!blocks.some(block => textOf(block).trim() || block.querySelector("img[src], a[download]"))) continue;
      const row = element.closest('[data-message-id], [data-item-key], [item-key]') ?? element;
      const wrapper = candidates.some(other => other !== element && !element.contains(other) && row.contains(other)) ? element : row;
      const nativeId = row.getAttribute("data-message-id") ?? row.getAttribute("data-item-key") ?? row.getAttribute("item-key");
      const id = nativeId ? role + "-" + nativeId : stableId(role, messages.length);
      if (seen.has(id)) continue;
      seen.add(id);
      const message = buildMessage(this.provider, { wrapper, contents: blocks, role, id, index: messages.length });
      if (message.text || message.html) messages.push(message);
    }
    return messages;
  }

  override async preparePage(mode: "fast" | "complete", control: CaptureControl): Promise<PreparationResult> {
    if (mode === "fast") return { completed: true, warnings: [] };
    const first = document.querySelector(this.turns.user + ", " + this.turns.assistant);
    let panel = first?.parentElement;
    while (panel && panel !== document.body && !(panel.scrollHeight > panel.clientHeight && /auto|scroll/.test(getComputedStyle(panel).overflowY))) {
      panel = panel.parentElement;
    }
    const scroller = panel && panel !== document.body ? panel : document.scrollingElement ?? document.documentElement;
    const url = location.href;
    const distance = scroller.scrollHeight - scroller.scrollTop;
    const capture = new ThreadCapture();
    const messages = new Map<string, ArchivedMessage>();
    const keys = new WeakMap<Element, string>();
    let sequence = 0;
    let unconfirmed = false;
    let completed = false;
    let atTop = false;
    let topSince: number | undefined;
    const snapshot = async () => {
      if (location.href !== url || !scroller.isConnected) throw new Error("La conversation a changé pendant l’export.");
      const thread: ThreadMessage[] = [];
      for (const message of await this.extractMessages()) {
        const wrapper = findMessageWrapper(message);
        if (!wrapper) continue;
        const row = wrapper.closest('[data-message-id], [data-item-key], [item-key]');
        const native = row?.getAttribute("data-message-id") ?? row?.getAttribute("data-item-key") ?? row?.getAttribute("item-key");
        const key = native ? message.role + "-" + native : keys.get(wrapper) ?? "node-" + sequence++;
        keys.set(wrapper, key);
        if (!native && wrapper.closest('[class*="ds-virtual-list"]')) unconfirmed = true;
        const prior = messages.get(key);
        if (!prior || prior.text.length <= message.text.length) messages.set(key, message);
        thread.push({ element: wrapper, key, role: message.role });
      }
      capture.add(thread);
      control.progress(capture.size);
    };
    try {
      scroller.scrollTop = scroller.scrollHeight;
      await wait(180);
      await snapshot();
      const deadline = Date.now() + 120_000;
      while (!control.signal.aborted && Date.now() < deadline) {
        if (control.reached?.(capture.keys().filter(key => !key.startsWith("node-")).map(key => messageIdFor(this.provider, key)))) {
          completed = true;
          break;
        }
        const before = scroller.scrollTop;
        const height = scroller.scrollHeight;
        scroller.scrollTop = Math.max(0, before - Math.max(1, Math.floor(scroller.clientHeight * .8)));
        await wait(180);
        await snapshot();
        if (scroller.scrollTop <= 1 && before <= 1 && scroller.scrollHeight === height) {
          topSince ??= Date.now();
          // A virtualized or paginated history may load more turns after reaching its top.
          if (Date.now() - topSince >= (scroller.scrollHeight > scroller.clientHeight ? 2_000 : 0)) {
            completed = atTop = true;
            break;
          }
        } else topSince = undefined;
      }
    } finally {
      scroller.scrollTop = Math.max(0, scroller.scrollHeight - distance);
    }
    const ordered = capture.messages().map(({ key, element }, index) => {
      const message = messages.get(key)!;
      message.index = index;
      if (key.startsWith("node-")) message.id = messageIdFor(this.provider, stableId(message.role, index));
      registerMessageWrapper(message, element);
      return message;
    });
    const complete = completed && !unconfirmed;
    return { completed: complete, ...(atTop && !unconfirmed ? { startReached: true } : {}), warnings: complete ? [] : ["FULL_HISTORY_UNCONFIRMED"], messages: ordered };
  }
}

export class DeepSeekAdapter extends WebDomAdapter {
  provider = "deepseek" as const;
  protected turns: TurnSelectors = {
    user: markedUser + ', .fbb737a4 > .ds-collapsible-text, .user-message',
    assistant: markedAssistant + ', .ds-assistant-message-main-content, [item-key] .ds-markdown:not(.ds-think-content *, .ds-collapsible-text *, .user-message *, [data-message-author-role="user"] *)',
    userContent: '.ds-collapsible-text, [data-testid="message-content"]',
    assistantContent: '.ds-assistant-message-main-content, [data-testid="message-content"]',
    sources
  };
}

export class PerplexityAdapter extends WebDomAdapter {
  provider = "perplexity" as const;
  protected turns: TurnSelectors = {
    user: markedUser + ', [data-testid="query"], .whitespace-pre-line.text-pretty.break-words',
    assistant: markedAssistant + ', [data-testid="answer"], .prose.text-pretty[class*="prose-invert"]',
    userContent: '.whitespace-pre-line.text-pretty.break-words, [data-lexical-text="true"], [data-testid="message-content"]',
    assistantContent: '.prose[class*="prose-invert"], [data-testid="message-content"]',
    sources: [...sources, 'a[href][data-testid="citation-link"]', 'a[href][data-testid="source-link"]']
  };
}

export class MistralAdapter extends WebDomAdapter {
  provider = "mistral" as const;
  protected turns: TurnSelectors = {
    user: markedUser + ', .user-message',
    assistant: markedAssistant + ', .assistant-message',
    userContent: markedContent,
    assistantContent: markedContent,
    sources
  };
}
