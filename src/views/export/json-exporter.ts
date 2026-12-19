import type { ConversationArchive } from "../../data/schema";

export function exportJson(archive: ConversationArchive): string {
  return `${JSON.stringify(archive, null, 2)}\n`;
}
