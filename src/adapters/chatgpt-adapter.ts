import { ThreadCapture } from "./thread-capture";
import { buildMessage, messageIdFor } from "../extraction/message-extractor";
import type { ArchivedMessage, ExtractionMode } from "../shared/schema";
import { BaseDomAdapter } from "./base-dom-adapter";
import { findThreadMessages, findTimelineScroller, sweepTimeline, threadMessageContents } from "./chatgpt-thread";
import type { AdapterSelectors, CaptureControl, PreparationResult } from "./types";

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

  async preparePage(mode: ExtractionMode, control: CaptureControl): Promise<PreparationResult> {
    const scroller = findTimelineScroller();
    if (mode === "fast" || findThreadMessages().length === 0) return super.preparePage(mode, control);
    if (!scroller) {
      // A thread short enough not to scroll is all in the page. The generic sweep would key its
      // messages by node, and ThreadCapture's copies are new nodes at each look: read it once.
      const messages = await this.extractMessages();
      control.progress(messages.length);
      control.reached?.(messages.map(message => message.id));
      return { completed: true, warnings: [], messages, reason: "La conversation tient entièrement dans la page." };
    }
    const capture = new ThreadCapture();
    const result = await sweepTimeline(scroller, () => {
      capture.add(findThreadMessages());
      control.progress(capture.size);
      return control.reached?.(capture.keys().map(key => messageIdFor(this.provider, key)));
    }, control.signal);
    return { ...result, messages: this.buildThread(capture) };
  }

  async extractMessages(): Promise<ArchivedMessage[]> {
    const capture = new ThreadCapture();
    capture.add(findThreadMessages());
    return capture.size ? this.buildThread(capture) : super.extractMessages();
  }

  private buildThread(capture: ThreadCapture): ArchivedMessage[] {
    return capture.messages().map(({ element, key, role }, index) =>
      buildMessage(this.provider, { wrapper: element, contents: threadMessageContents(element, role), role, id: key, index })
    );
  }
}
