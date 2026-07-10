import { BaseDomAdapter } from "./base-dom-adapter";
import type { AdapterSelectors } from "./types";

export class ChatGptAdapter extends BaseDomAdapter {
  provider = "chatgpt" as const;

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
}
