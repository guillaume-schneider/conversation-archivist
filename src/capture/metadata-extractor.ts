import type { ConversationMetadata } from "../data/schema";

export function extractMetadata(heading: Element | null = document.querySelector("main h1")): ConversationMetadata {
  const title =
    heading?.textContent?.trim() ||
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
