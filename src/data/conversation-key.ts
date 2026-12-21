import type { Provider } from "./schema";

const patterns: Record<Provider, RegExp> = {
  gemini: /^\/(?:u\/\d+\/)?(?:app|gem\/[^/]+)\/([\w-]+)/,
  chatgpt: /^\/(?:g\/[^/]+\/)?c\/([\w-]+)/,
  claude: /^\/chat\/([\w-]+)/,
  // No address: a session is imported from its file, its key made from its id (capture/agents).
  "claude-code": /(?!)/,
  // No address either: held here, its key made when it starts (data/held-conversations.ts).
  brinfolio: /(?!)/
};

/**
 * Identifies a conversation across visits from its address: the id each site puts in the
 * path. Pages without one (a new, still empty chat) cannot be archived.
 */
export function conversationKey(provider: Provider, url: string): string | undefined {
  const id = new URL(url).pathname.match(patterns[provider])?.[1];
  return id ? provider + ":" + id : undefined;
}
