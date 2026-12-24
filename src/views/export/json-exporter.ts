import type { ConversationArchive } from "../../data/schema";
import type { PartialExcerpt } from "./partial-export";

export function exportJson(archive: ConversationArchive, excerpt?: PartialExcerpt): string {
  const payload = excerpt ? { ...archive, excerpt: { messages: excerpt.numbers, total: excerpt.total } } : archive;
  return `${JSON.stringify(payload, null, 2)}\n`;
}
