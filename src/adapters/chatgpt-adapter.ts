import { ThreadCapture } from "./thread-capture";
import { buildMessage } from "../extraction/message-extractor";
import type { ArchivedMessage, ExtractionMode } from "../shared/schema";
import { BaseDomAdapter } from "./base-dom-adapter";
import { findThreadMessages, findTimelineScroller, sweepTimeline, threadMessageContents } from "./chatgpt-thread";
import type { AdapterSelectors, PreparationResult } from "./types";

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

  // Snapshots taken by a complete-mode sweep, consumed by the next extractMessages().
  private capture: ThreadCapture | undefined;

  canHandle(location: Location): boolean {
    return location.hostname === "chatgpt.com";
  }

  async preparePage(mode: ExtractionMode = "fast"): Promise<PreparationResult> {
    this.capture = undefined;
    const scroller = findTimelineScroller();
    if (mode === "fast" || !scroller || findThreadMessages().length === 0) return super.preparePage(mode);
    const capture = new ThreadCapture();
    const result = await sweepTimeline(scroller, () => capture.add(findThreadMessages()));
    this.capture = capture;
    return result;
  }

  async extractMessages(): Promise<ArchivedMessage[]> {
    const capture = this.capture ?? new ThreadCapture();
    this.capture = undefined;
    capture.add(findThreadMessages());
    const thread = capture.messages();
    if (thread.length === 0) return super.extractMessages();
    return thread.map(({ element, key, role }, index) =>
      buildMessage(this.provider, { wrapper: element, contents: threadMessageContents(element, role), role, id: key, index })
    );
  }
}
