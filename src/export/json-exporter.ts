import type { ConversationArchive } from "../shared/schema";

export function exportJson(archive: ConversationArchive): string {
  return `${JSON.stringify(archive, null, 2)}\n`;
}
