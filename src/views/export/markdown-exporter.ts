import type { ConversationArchive, ArchivedMessage } from "../../data/schema";
import { brinsMarkdown } from "./brins-export";
import { excerptLabel, originalNumbersMap, type PartialExcerpt } from "./partial-export";
import { renderMessage as rendered } from "../../render/render";

/** The tags of a library archive, as a line of the header. */
function tagLine(archive: ConversationArchive): string[] {
  const tags = (archive as { tags?: string[] }).tags;
  return tags?.length ? [`- Tags : ${tags.map(tag => "#" + tag).join(", ")}`] : [];
}

export function exportMarkdown(archive: ConversationArchive, excerpt?: PartialExcerpt): string {
  const numbers = originalNumbersMap(archive, excerpt);
  const lines = [
    `# ${archive.conversation.title}`,
    "",
    `- Plateforme : ${archive.provider}`,
    `- URL : ${archive.conversation.url}`,
    `- Export : ${archive.conversation.exportedAt}`,
    ...tagLine(archive),
    ...(excerpt ? [`- ${excerptLabel(excerpt)}`] : []),
    "",
    "## Messages",
    "",
    ...archive.messages.flatMap((message, index) => renderMessage(message, excerpt?.numbers[index] ?? message.index + 1)),
    ...brinsMarkdown(archive, numbers)
  ];
  if (archive.sources.length > 0) {
    lines.push("## Sources", "");
    archive.sources.forEach((source, index) => {
      const title = source.title ?? source.url ?? `Source ${index + 1}`;
      lines.push(`${index + 1}. ${source.url ? `[${title}](${source.url})` : title}`);
      if (source.domain) lines.push(`   - Domaine : ${source.domain}`);
      lines.push(`   - Message : ${source.messageId}`);
      if (source.snippet) lines.push(`   - Extrait : ${source.snippet}`);
      if (source.warnings.length > 0) lines.push(`   - Avertissements : ${source.warnings.join(", ")}`);
    });
    lines.push("");
  }
  if (archive.attachments.length > 0) {
    lines.push("## Fichiers et images", "");
    archive.attachments.forEach((item) => {
      lines.push(`- ${item.filename ?? item.id} (${item.status})${item.originalUrl ? ` : ${item.originalUrl}` : ""}`);
    });
    lines.push("");
  }
  if (archive.artifacts.length > 0) {
    lines.push("## Artifacts", "");
    archive.artifacts.forEach((item) => {
      lines.push(`- ${item.title ?? item.id}${item.localPath ? ` : ${item.localPath}` : ""}`);
    });
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

function renderMessage(message: ArchivedMessage, number: number): string[] {
  return [
    `### ${number}. ${message.role}${message.engine ? " (" + message.engine.name + ")" : ""}`,
    "",
    rendered(message).markdown || message.text || "_Message vide ou non converti._",
    "",
    ...(message.warnings.length > 0 ? [`> Avertissements : ${message.warnings.join(", ")}`, ""] : [])
  ];
}
