import { BaseDomAdapter } from "./base-dom-adapter";
import { buildMessage } from "../extraction/message-extractor";
import { extractMetadata } from "../extraction/metadata-extractor";
import type { ArchivedMessage, ConversationMetadata } from "../shared/schema";
import { stableId } from "../shared/utils";
import type { AdapterSelectors } from "./types";

/** Claude's turns: each message is marked with its role, its actions (Copy, Retry…) beside its text. */
const TURNS = "[data-testid='user-message'], [data-testid='assistant-message']";
/** A reply's text: one block or several (around a tool, for example). */
const REPLY_BLOCKS = "[data-testid*='message-content'], .standard-markdown, .font-claude-response, .font-claude-message";

export class ClaudeAdapter extends BaseDomAdapter {
  provider = "claude" as const;

  selectors: AdapterSelectors = {
    // Used only where the page has none of TURNS: the broad ones last, never a bare test id,
    // which also matches the message toolbars and their icon buttons.
    messageContainers: [
      TURNS,
      "[data-is-streaming]",
      "main [class*='font-claude-response']",
      "main [class*='font-claude-message']",
      "main [role='article']"
    ],
    assistantHints: ["assistant", "claude"],
    userHints: ["user", "human"],
    contentContainers: [
      "[data-testid*='message-content']",
      ".standard-markdown",
      ".font-claude-response",
      ".font-claude-message",
      ".prose"
    ],
    sourceCandidates: [
      "a[href][aria-label*='source' i]",
      "button[aria-label*='source' i]",
      "[data-testid*='citation']",
      "[class*='citation' i]"
    ],
    attachmentCandidates: [
      "img[src]",
      "a[download]",
      "a[href$='.pdf' i]",
      "a[href$='.docx' i]",
      "a[href$='.csv' i]",
      "[data-testid*='attachment']"
    ],
    artifactCandidates: [
      "[data-testid*='artifact']",
      "[data-artifact-id]",
      "[class*='artifact' i]",
      "button[aria-label*='artifact' i]"
    ]
  };

  canHandle(location: Location): boolean {
    return location.hostname === "claude.ai";
  }

  /** The title shown above the conversation; the page's own h1 only says « Claude ». */
  override async extractConversationMetadata(): Promise<ConversationMetadata> {
    const metadata = extractMetadata();
    const header = document.querySelector("[data-testid='chat-header'] h2")?.textContent?.replace(/\s+/g, " ").trim();
    if (header) return { ...metadata, title: header };
    if (/^claude$/i.test(metadata.title)) {
      const title = document.title.replace(/\s*[-|·]\s*Claude\s*$/i, "").trim();
      return { ...metadata, title: title && !/^claude$/i.test(title) ? title : "Nouvelle conversation" };
    }
    return metadata;
  }

  /**
   * Each turn's text only: a question from its own element, a reply from its text blocks,
   * without the screen-reader heading, the timestamps and the toolbar each message carries.
   */
  override async extractMessages(): Promise<ArchivedMessage[]> {
    const turns = Array.from(document.querySelectorAll(TURNS));
    if (!turns.length) return super.extractMessages();
    const messages: ArchivedMessage[] = [];
    const seen = new Set<string>();
    for (const element of turns) {
      const reply = element.getAttribute("data-testid") === "assistant-message";
      const sourceId = element.getAttribute("data-message-id");
      if (sourceId && seen.has(sourceId)) continue;
      const blocks = reply ? outermost(Array.from(element.querySelectorAll(REPLY_BLOCKS))) : [];
      // A reply without text blocks is read whole, unless its toolbar is there: then it is one
      // just started, with no text yet but buttons whose icons would pass for some.
      const contents = !reply
        ? [element.querySelector("[data-testid*='message-content']") ?? element]
        : blocks.length ? blocks : element.querySelector("[role='toolbar'], button") ? [] : [element];
      if (!contents.length) continue;
      const role = reply ? "assistant" : "user";
      // A question's files and images sit in its bubble, around its text: the whole turn bounds it.
      const wrapper = reply ? element : element.closest("article, [data-testid='transcript-row']") ?? element;
      const message = buildMessage(this.provider, {
        wrapper,
        contents,
        role,
        id: sourceId || stableId(role, messages.length),
        index: messages.length
      });
      if (!message.text && !message.html) continue;
      if (sourceId) seen.add(sourceId);
      messages.push(message);
    }
    return messages;
  }
}

/** The elements not inside another one of them. */
function outermost(elements: Element[]): Element[] {
  return elements.filter(element => !elements.some(other => other !== element && other.contains(element)));
}
