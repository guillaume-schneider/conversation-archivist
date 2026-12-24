import { liveBrins, locateBrin } from "../../data/brins";
import type { Brin, ConversationArchive, StoredArchive } from "../../data/schema";
import { escapeHtml } from "../../shared/utils";

/**
 * The brins of a conversation in its exports: a « Brins » section after the messages, in the
 * Markdown and in the HTML page. Each brin with its passage, its note, its labels, and the
 * message it is in (a link to it in the page). In the thread's order, then as kept.
 */

export interface ExportedBrin {
  brin: Brin;
  /** Its message: its id and number (from 1), when the passage is still in the thread. */
  message?: { id: string; number: number };
  /** Its passage is no longer in the thread: only its copy remains. */
  changed: boolean;
}

export function exportedBrins(archive: ConversationArchive, messageNumbers?: Map<string, number>): ExportedBrin[] {
  const brins = liveBrins(archive as { brins?: Brin[] });
  if (!brins.length) return [];
  const numbers = messageNumbers ?? new Map(archive.messages.map((message, index) => [message.id, index + 1]));
  const thread = { messages: archive.messages, revisions: (archive as Partial<StoredArchive>).revisions ?? [] };
  return brins.map((brin, order) => {
    const place = locateBrin(brin, thread);
    const number = "messageId" in place ? numbers.get(place.messageId) : undefined;
    return {
      brin,
      ...("messageId" in place && number ? { message: { id: place.messageId, number } } : {}),
      changed: !number,
      order,
      start: "start" in place ? place.start : 0
    };
  }).sort((a, b) => (a.message?.number ?? Infinity) - (b.message?.number ?? Infinity) || a.start - b.start || a.order - b.order)
    .map(({ brin, message, changed }) => ({ brin, changed, ...(message ? { message } : {}) }));
}

/** The « Brins » section of the Markdown export, as lines; none without brins. */
export function brinsMarkdown(archive: ConversationArchive, messageNumbers?: Map<string, number>): string[] {
  const brins = exportedBrins(archive, messageNumbers);
  if (!brins.length) return [];
  const lines = ["## Brins", ""];
  for (const { brin, message, changed } of brins) {
    const copy = (brin.markdown || brin.quote.exact).trim();
    lines.push(copy.split("\n").map(line => line ? "> " + line : ">").join("\n"), "");
    if (brin.note?.trim()) lines.push("**Note :** " + brin.note.trim(), "");
    lines.push("— " + [
      message ? "Message " + message.number : "",
      ...(brin.labels?.length ? [brin.labels.map(label => "#" + label).join(" ")] : []),
      "retenu le " + brin.createdAt.slice(0, 10),
      changed ? "le passage a changé depuis" : ""
    ].filter(Boolean).join(" · "), "");
  }
  return lines;
}

/** The « Brins » section of the HTML page; "" without brins. */
export function brinsHtml(archive: ConversationArchive, messageNumbers?: Map<string, number>): string {
  const brins = exportedBrins(archive, messageNumbers);
  if (!brins.length) return "";
  const items = brins.map(({ brin, message, changed }) => {
    const passage = escapeHtml(brin.quote.exact.trim()).replace(/\n/g, "<br>");
    const note = brin.note?.trim() ? `<p class="brin-note">${escapeHtml(brin.note.trim()).replace(/\n/g, "<br>")}</p>` : "";
    const date = new Date(brin.createdAt);
    const meta = [
      message ? `<a href="#${escapeHtml(message.id)}">Message ${message.number}</a>` : "",
      ...(brin.labels ?? []).map(label => `<span class="brin-label">${escapeHtml(label)}</span>`),
      "retenu le " + (Number.isNaN(date.getTime()) ? escapeHtml(brin.createdAt) : date.toLocaleDateString("fr-FR", { dateStyle: "long" })),
      changed ? "le passage a changé depuis" : ""
    ].filter(Boolean).join(" · ");
    return `<li><blockquote>${passage}</blockquote>${note}<p class="brin-meta">${meta}</p></li>`;
  }).join("");
  return `<details class="brins-export" open><summary>Brins (${brins.length})</summary><ol>${items}</ol></details>`;
}
