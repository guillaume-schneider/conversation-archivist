import type { ArchivedArtifact, ArchivedMessage, ArchivedSource, ConversationArchive, Provider } from "../../data/schema";
import { renderMessage as rendered } from "../../render/render";

/**
 * « Format IA »: the conversation as an AI model reads it best, to paste in a chat or give as a
 * file. A short YAML header, then each message between <message> tags, so that the headings of
 * a reply never pass for a new turn; its sources and artifacts sit inside the message that has
 * them. Nothing a model cannot use: no HTML, no inner ids, no extraction warnings, and images
 * only by name (their addresses expire and their bytes would cost thousands of tokens).
 */

export const providerNames: Record<Provider, string> = { chatgpt: "ChatGPT", claude: "Claude", gemini: "Gemini", "claude-code": "Claude Code", brinfolio: "Brinfolio" };
const roleNames: Record<ArchivedMessage["role"], string> = {
  user: "utilisateur", assistant: "assistant", system: "système", tool: "outil", unknown: "inconnu"
};

/**
 * `range`: only messages `from` to `to` (counted from 1, both included), numbered as in the whole
 * conversation, so that « message 42 » stays the 42nd; a line says which part this is.
 */
export function exportForAi(archive: ConversationArchive, range?: { from: number; to: number }): string {
  const total = archive.messages.length;
  const part = range && (range.from > 1 || range.to < total)
    ? ["", "Extrait : messages " + range.from + " à " + range.to + " sur " + total + "."] : [];
  return [header(archive), ...part, "", "<conversation>", messagesForAi(archive, range), "</conversation>", ""].join("\n");
}

function messagesForAi(archive: ConversationArchive, range?: { from: number; to: number }): string {
  const sources = groupBy(archive.sources, source => source.messageId);
  const artifacts = groupBy(archive.artifacts, artifact => artifact.messageId ?? "");
  const files = groupBy(archive.attachments, attachment => attachment.messageId ?? "");
  return archive.messages.flatMap((message, index) => range && (index + 1 < range.from || index + 1 > range.to) ? [] : [renderMessage(
    message, index + 1, sources.get(message.id) ?? [], artifacts.get(message.id) ?? [],
    (files.get(message.id) ?? []).map(file => file.filename ?? file.mimeType ?? "fichier")
  )]).join("\n\n");
}

/**
 * Several conversations in one text (a folder, a tag): a short header naming what they are,
 * then each conversation between its own tags, its title and dates as attributes, so that a
 * model tells them apart and never takes one's messages for another's.
 */
export function exportManyForAi(scope: { kind: "dossier" | "tag" | "archives"; name: string }, archives: ConversationArchive[], now = new Date().toISOString()): string {
  const head = [
    "---",
    scope.kind + ": " + yamlString(scope.name),
    "conversations: " + archives.length,
    "exporté: " + day(now),
    "---"
  ].join("\n");
  const blocks = archives.map(archive => {
    const { conversation } = archive;
    const tags = (archive as { tags?: string[] }).tags ?? [];
    const attributes = [
      `titre="${attribute(conversation.title)}"`,
      `plateforme="${providerNames[archive.provider]}"`,
      `url="${attribute(conversation.url)}"`,
      conversation.createdAt ? `créée="${day(conversation.createdAt)}"` : "",
      `mise_à_jour="${day(conversation.updatedAt ?? (archive as { updatedAt?: string }).updatedAt ?? conversation.exportedAt)}"`,
      tags.length ? `tags="${attribute(tags.join(", "))}"` : ""
    ].filter(Boolean);
    return `<conversation ${attributes.join(" ")}>\n${messagesForAi(archive)}\n</conversation>`;
  });
  return [head, "", blocks.join("\n\n"), ""].join("\n");
}

/** A rough token count (about 3.5 characters a token for French and English text). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5);
}

function header(archive: ConversationArchive): string {
  const { conversation } = archive;
  const tags = (archive as { tags?: string[] }).tags ?? [];
  const lines = [
    "---",
    "titre: " + yamlString(conversation.title),
    "plateforme: " + providerNames[archive.provider],
    "url: " + conversation.url,
    conversation.createdAt ? "créée: " + day(conversation.createdAt) : "",
    "mise_à_jour: " + day(conversation.updatedAt ?? (archive as { updatedAt?: string }).updatedAt ?? conversation.exportedAt),
    "messages: " + archive.messages.length,
    tags.length ? "tags: [" + tags.map(yamlString).join(", ") + "]" : "",
    "---"
  ];
  return lines.filter(Boolean).join("\n");
}

function renderMessage(message: ArchivedMessage, n: number, sources: ArchivedSource[], artifacts: ArchivedArtifact[], files: string[]): string {
  const attributes = [`n="${n}"`, `role="${roleNames[message.role]}"`];
  if (message.engine) attributes.push(`moteur="${attribute(message.engine.name)}"`);
  if (message.model) attributes.push(`modèle="${attribute(message.model)}"`);
  if (message.createdAt) attributes.push(`date="${day(message.createdAt)}"`);
  const parts: string[] = [];
  const current = rendered(message);
  const text = plainImages(current.markdown || current.text).trim();
  if (text) parts.push(text);
  if (files.length) parts.push(files.map(name => `[pièce jointe : ${name}]`).join("\n"));
  for (const artifact of artifacts) parts.push(renderArtifact(artifact));
  if (sources.length) parts.push("<sources>\n" + sources.map(renderSource).join("\n") + "\n</sources>");
  return `<message ${attributes.join(" ")}>\n${parts.join("\n\n")}\n</message>`;
}

function renderArtifact(artifact: ArchivedArtifact): string {
  const attributes = [artifact.title ? `titre="${attribute(artifact.title)}"` : "", artifact.artifactType ? `type="${attribute(artifact.artifactType)}"` : ""].filter(Boolean);
  const open = "<artifact" + (attributes.length ? " " + attributes.join(" ") : "") + ">";
  const content = artifact.markdown || (artifact.text ? fence(artifact.text, artifact.language) : "");
  return content ? `${open}\n${content.trim()}\n</artifact>` : open.replace(/>$/, " />");
}

function renderSource(source: ArchivedSource, index: number): string {
  const number = source.citationIndex ?? index + 1;
  const url = source.resolvedUrl ?? source.url;
  const title = source.title ?? source.publisher ?? source.domain ?? url ?? "Source";
  const line = `[${number}] ${title}${url && url !== title ? " — " + url : ""}`;
  const quote = source.citedText ?? source.snippet;
  return quote ? `${line}\n    « ${quote.replace(/\s+/g, " ").trim()} »` : line;
}

/** Images by their description only: `![schéma](blob:…)` becomes `[image : schéma]`. */
export function plainImages(markdown: string): string {
  return markdown.replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt: string) => `[image${alt.trim() ? " : " + alt.trim() : ""}]`);
}

function fence(text: string, language = ""): string {
  const ticks = "`".repeat(Math.max(3, ...[...text.matchAll(/`{3,}/g)].map(match => match[0].length + 1)));
  return `${ticks}${language}\n${text.replace(/\n$/, "")}\n${ticks}`;
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    if (!name) continue;
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return groups;
}

export function day(iso: string): string {
  return iso.slice(0, 10);
}

export function yamlString(value: string): string {
  return JSON.stringify(value);
}

export function attribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}
