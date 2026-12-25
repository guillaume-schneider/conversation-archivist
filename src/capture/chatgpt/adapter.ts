import { ThreadCapture } from "../thread-capture";
import { buildMessage, extractMessagesFromDom, messageIdFor } from "../message-extractor";
import type { ArchivedMessage, ExtractionMode } from "../../data/schema";
import { BaseDomAdapter } from "../base-dom-adapter";
import { extractMetadata } from "../metadata-extractor";
import { conversationRoot, findThreadMessages, inConversation, isScrollableTimeline, sweepTimeline, threadMessageContents } from "./thread";
import type { AdapterSelectors, CaptureControl, PreparationResult } from "../types";

export class ChatGptAdapter extends BaseDomAdapter {
  provider = "chatgpt" as const;

  // Pre-2026-10 markup, still used when the page carries no thread markup (see chatgpt-thread.ts).
  selectors: AdapterSelectors = {
    messageContainers: [
      "[data-message-id]",
      "[data-testid^='conversation-turn']",
      "main article",
      "main [role='article']"
    ],
    assistantHints: ["assistant", "chatgpt", "markdown"],
    userHints: ["user", "human"],
    contentContainers: [
      "[data-message-author-role] .markdown",
      ".markdown",
      "[data-message-author-role]",
      "[data-testid='message-content']"
    ],
    sourceCandidates: [
      "a[data-testid*='citation']",
      "a[href][aria-label*='source' i]",
      "a[href][class*='citation' i]",
      "button[aria-label*='source' i]",
      "[data-testid*='citation']"
    ],
    attachmentCandidates: [
      "img[src]",
      "a[download]",
      "a[href$='.pdf' i]",
      "a[href$='.doc' i]",
      "a[href$='.docx' i]",
      "a[href$='.csv' i]",
      "a[href$='.txt' i]",
      "[data-testid*='attachment']"
    ],
    artifactCandidates: []
  };

  canHandle(location: Location): boolean {
    return location.hostname === "chatgpt.com";
  }

  async extractConversationMetadata() {
    const root = conversationRoot(this.selectors.messageContainers);
    const main = root?.closest("main, [role='main']") ?? root;
    const heading = Array.from(main?.querySelectorAll("h1") ?? []).find(inConversation);
    return extractMetadata(heading ?? null);
  }

  async preparePage(mode: ExtractionMode, control: CaptureControl): Promise<PreparationResult> {
    const root = conversationRoot(this.selectors.messageContainers);
    if (!root) throw new Error("Aucun fil ChatGPT visible à exporter.");
    const checkRoot = () => {
      if (conversationRoot(this.selectors.messageContainers) !== root) throw new Error("Le fil ChatGPT a changé pendant l’export.");
    };
    if (mode === "fast") return { completed: true, warnings: [], messages: await this.extractMessages() };
    if (findThreadMessages(root).length === 0) {
      return super.preparePage(mode, { ...control, progress(count) { checkRoot(); control.progress(count); } });
    }
    if (!isScrollableTimeline(root)) {
      // A thread short enough not to scroll is all in the page. The generic sweep would key its
      // messages by node, and ThreadCapture's copies are new nodes at each look: read it once.
      const messages = await this.extractMessages();
      control.progress(messages.length);
      control.reached?.(messages.map(message => message.id));
      return { completed: true, startReached: true, warnings: [], messages, reason: "La conversation tient entièrement dans la page." };
    }
    const capture = new ThreadCapture();
    const result = await sweepTimeline(root, () => {
      checkRoot();
      capture.add(findThreadMessages(root));
      control.progress(capture.size);
      return control.reached?.(capture.keys().map(key => messageIdFor(this.provider, key)));
    }, control.signal);
    return { ...result, messages: this.buildThread(capture) };
  }

  async extractMessages(): Promise<ArchivedMessage[]> {
    const root = conversationRoot(this.selectors.messageContainers);
    if (!root) return [];
    const capture = new ThreadCapture();
    capture.add(findThreadMessages(root));
    return capture.size ? this.buildThread(capture) : extractMessagesFromDom(this.provider, this.selectors, root, inConversation);
  }

  private buildThread(capture: ThreadCapture): ArchivedMessage[] {
    return capture.messages().map(({ element, key, role }, index) =>
      buildMessage(this.provider, { wrapper: element, contents: threadMessageContents(element, role), role, id: key, index })
    );
  }
}
