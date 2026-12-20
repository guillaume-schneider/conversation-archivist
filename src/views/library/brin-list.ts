import { liveBrins, locateBrin, normalizeLabels, type BrinPlace } from "../../data/brins";
import { formatDate, plural } from "../../shared/format";
import { renderMarkdown } from "../../shared/markdown-render";
import { providerIcon } from "../../shared/provider-icons";
import { providerNames } from "../export/ai-exporter";
import type { ArchiveSummary, Brin } from "../../data/schema";
import { readArchive } from "../../data/store";

/**
 * The « Brins » view of the archives page: the brins of the archives shown (a folder, a tag),
 * newest first, filtered by a label and by the search. Each one shows its copy, its note, its
 * labels and where it comes from, and opens the reader on its passage.
 */

export interface BrinRow {
  summary: ArchiveSummary;
  brin: Brin;
  place: BrinPlace["status"];
  /** The number of the message its passage is in (from 1), when it is still in the thread. */
  messageNumber?: number;
}

const providers = providerNames;

/** The live brins of these archives; only those whose summary counts some are read. */
export async function collectBrins(summaries: ArchiveSummary[]): Promise<BrinRow[]> {
  const rows: BrinRow[] = [];
  for (const summary of summaries) {
    if (!summary.brinCount) continue;
    const archive = await readArchive(summary.key);
    if (!archive) continue;
    const numbers = new Map(archive.messages.map((message, index) => [message.id, index + 1]));
    for (const brin of liveBrins(archive)) {
      const place = locateBrin(brin, archive);
      const number = "messageId" in place ? numbers.get(place.messageId) : undefined;
      rows.push({ summary, brin, place: place.status, ...(number ? { messageNumber: number } : {}) });
    }
  }
  return rows.sort((a, b) => b.brin.createdAt.localeCompare(a.brin.createdAt));
}

/** The labels these brins carry, with how many carry each, by name; each in its first spelling, as tags are. */
export function labelCounts(rows: BrinRow[]): { name: string; count: number }[] {
  const counts: { name: string; count: number }[] = [];
  const oldestFirst = [...rows].sort((a, b) => a.brin.createdAt.localeCompare(b.brin.createdAt));
  for (const { brin } of oldestFirst) {
    for (const label of brin.labels ?? []) {
      const known = counts.find(item => sameLabel(item.name, label));
      if (known) known.count++;
      else counts.push({ name: label, count: 1 });
    }
  }
  return counts.sort((a, b) => a.name.localeCompare(b.name, "fr", { numeric: true, sensitivity: "base" }));
}

export function sameLabel(a: string, b: string): boolean {
  return a.localeCompare(b, "fr", { sensitivity: "base" }) === 0;
}

/** Lower case and no accents, as the search's terms are. */
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** The brins carrying `label` ("" for any) and holding every term, in their copy, note, labels or source title. */
export function filterBrins(rows: BrinRow[], label: string, terms: string[]): BrinRow[] {
  return rows.filter(({ summary, brin }) => {
    if (label && !brin.labels?.some(each => sameLabel(each, label))) return false;
    if (!terms.length) return true;
    const labels = brin.labels ?? [];
    const text = fold([brin.markdown, brin.note ?? "", ...labels, ...labels.map(each => "#" + each), summary.title].join("\n"));
    return terms.every(term => text.includes(term));
  });
}

export interface BrinRowActions {
  /** Opens the reader on the brin's passage. */
  open(row: BrinRow): void;
  /** Filters the view by a label. */
  filter(label: string): void;
  /** The fils the brin supports, to show and open: the evidence says what it is evidence of. */
  fils?: { id: string; statement: string }[];
  openFil?(id: string): void;
}

export function brinItem(row: BrinRow, actions: BrinRowActions): HTMLLIElement {
  const { summary, brin, place } = row;
  const item = document.createElement("li");
  item.className = "brin-row";
  item.dataset.brin = brin.id;
  const copy = document.createElement("blockquote");
  copy.className = "brin-copy";
  copy.append(renderMarkdown(brin.markdown));
  item.append(copy);
  if (brin.note) {
    const note = document.createElement("p");
    note.className = "brin-note";
    note.textContent = brin.note;
    item.append(note);
  }
  if (brin.labels?.length) {
    const labels = document.createElement("ul");
    labels.className = "brin-labels";
    labels.setAttribute("aria-label", "Étiquettes");
    for (const label of brin.labels) {
      const entry = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.title = "Voir les brins « " + label + " »";
      button.addEventListener("click", () => actions.filter(label));
      entry.append(button);
      labels.append(entry);
    }
    item.append(labels);
  }
  const source = document.createElement("p");
  source.className = "brin-source";
  const provider = document.createElement("span");
  provider.className = "provider";
  provider.dataset.provider = summary.provider;
  provider.innerHTML = providerIcon(summary.provider);
  provider.append(providers[summary.provider]);
  const title = document.createElement("span");
  title.className = "brin-title";
  title.textContent = summary.title;
  const date = document.createElement("span");
  date.className = "brin-date";
  date.textContent = "retenu le " + formatDate(brin.createdAt);
  source.append(provider, title, date);
  if (place === "changed" || place === "missing") {
    const changed = document.createElement("span");
    changed.className = "brin-changed";
    changed.textContent = "Le passage a changé depuis";
    source.append(changed);
  }
  // The way back to the passage, named as such: the conversation opens on it and shows it.
  const go = document.createElement("button");
  go.type = "button";
  go.className = "brin-go";
  go.innerHTML = '<span>Voir dans la conversation</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  go.setAttribute("aria-label", "Voir ce passage dans « " + summary.title + " »");
  go.addEventListener("click", () => actions.open(row));
  source.append(go);
  item.append(source);
  if (actions.fils?.length) {
    const supports = document.createElement("p");
    supports.className = "brin-fils";
    supports.append(actions.fils.length > 1 ? "Appuie les fils " : "Appuie le fil ");
    actions.fils.forEach((fil, index) => {
      if (index) supports.append(", ");
      const link = document.createElement("button");
      link.type = "button";
      link.className = "brin-fil";
      const flat = fil.statement.replace(/\s+/g, " ").trim();
      link.textContent = "« " + (flat.length > 90 ? flat.slice(0, 89).trimEnd() + "…" : flat) + " »";
      link.addEventListener("click", () => actions.openFil?.(fil.id));
      supports.append(link);
    });
    item.append(supports);
  }
  return item;
}

/** The label chips above the list: « Toutes » and each label in use, the shown one pressed. */
export function labelBar(rows: BrinRow[], shown: string, choose: (label: string) => void): HTMLElement[] {
  const counts = labelCounts(rows);
  if (!counts.length) return [];
  const chip = (label: string, text: string, count: number) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "label-chip";
    button.setAttribute("aria-pressed", String(label ? sameLabel(label, shown) : !shown));
    const name = document.createElement("span");
    name.textContent = text;
    const number = document.createElement("span");
    number.className = "count";
    number.textContent = String(count);
    button.append(name, number);
    button.addEventListener("click", () => choose(label && sameLabel(label, shown) ? "" : label));
    return button;
  };
  return [chip("", "Toutes", rows.length), ...counts.map(({ name, count }) => chip(name, name, count))];
}

/** « 3 brins », and the label they are filtered by. */
export function brinCountText(count: number, label: string): string {
  return plural(count, "brin") + (label ? " « " + label + " »" : "");
}

/** The labels shown in the view's filter, cleaned as brins' labels are. */
export function cleanLabel(value: string): string {
  return normalizeLabels([value])[0] ?? "";
}
