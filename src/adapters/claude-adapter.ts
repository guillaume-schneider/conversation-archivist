import { BaseDomAdapter } from "./base-dom-adapter";
import type { AdapterSelectors } from "./types";

export class ClaudeAdapter extends BaseDomAdapter {
  provider = "claude" as const;

  selectors: AdapterSelectors = {
    messageContainers: [
      "[data-testid*='message']",
      "[data-is-streaming]",
      "main article",
      "main [role='article']",
      "main [class*='font-claude-message']",
      "main [data-testid]"
    ],
    assistantHints: ["assistant", "claude", "font-claude-message"],
    userHints: ["user", "human"],
    contentContainers: [
      "[data-testid*='message-content']",
      ".font-claude-message",
      ".prose",
      "[class*='message']"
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
}
