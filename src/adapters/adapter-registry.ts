import { GeminiAdapter } from "./gemini-adapter";
import { ClaudeAdapter } from "./claude-adapter";
import { ChatGptAdapter } from "./chatgpt-adapter";
import type { ConversationAdapter } from "./types";

const adapters: ConversationAdapter[] = [new ChatGptAdapter(), new ClaudeAdapter(), new GeminiAdapter()];

export function getAdapter(location: Location = window.location, document: Document = window.document): ConversationAdapter | undefined {
  return adapters.find((adapter) => adapter.canHandle(location, document));
}
