import type { ConversationMetadata } from "../shared/schema";

export function extractMetadata(): ConversationMetadata {
  const title =
    document.querySelector("main h1")?.textContent?.trim() ||
    document.title.replace(/\s*[-|]\s*(ChatGPT|Claude|(?:Google )?Gemini).*$/i, "").trim() ||
    "conversation";
  const language = document.documentElement.lang || undefined;
  return {
    title,
    url: location.href,
    exportedAt: new Date().toISOString(),
    ...(language ? { language } : {})
  };
}
