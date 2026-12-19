import type { Brin, Provider } from "../../data/schema";
import { attribute, day, plainImages, providerNames, yamlString } from "./ai-exporter";

/**
 * A folio: brins gathered from several conversations, grouped by their first label, as one text.
 * Two forms: for an AI model (a YAML header, then each brin between tags that carry where it comes
 * from, so that a citation never passes for an instruction), or readable (Markdown, to keep or send).
 */

export interface FolioEntry {
  brin: Brin;
  title: string;
  provider: Provider;
  /** The number of its message in the conversation (from 1), when it is still there. */
  messageNumber?: number;
}

export interface Folio {
  title: string;
  entries: FolioEntry[];
  /** When it was composed (ISO); now by default. */
  date?: string;
}

export const UNLABELLED = "Sans étiquette";

export interface FolioSection {
  label: string;
  entries: FolioEntry[];
}

/**
 * The sections of a folio: one per first label, in the order a label first appears, and the
 * brins without a label last. Labels differing only by case or accents share a section.
 */
export function folioSections(entries: FolioEntry[]): FolioSection[] {
  const sections = new Map<string, FolioSection>();
  const loose: FolioEntry[] = [];
  for (const entry of entries) {
    const label = entry.brin.labels?.[0];
    if (!label) { loose.push(entry); continue; }
    const key = fold(label);
    const section = sections.get(key) ?? { label, entries: [] };
    section.entries.push(entry);
    sections.set(key, section);
  }
  const result = [...sections.values()];
  if (loose.length) result.push({ label: UNLABELLED, entries: loose });
  return result;
}

export function folioForAi(folio: Folio): string {
  const date = folio.date ?? new Date().toISOString();
  const head = [
    "---",
    "folio: " + yamlString(folio.title),
    "brins: " + folio.entries.length,
    "conversations: " + new Set(folio.entries.map(entry => entry.title + "\u0000" + entry.provider)).size,
    "composé: " + day(date),
    "---"
  ].join("\n");
  const sections = folioSections(folio.entries).map(section => {
    const brins = section.entries.map(brinForAi);
    return `<section étiquette="${attribute(section.label)}">\n${brins.join("\n\n")}\n</section>`;
  });
  return [head, "", PREAMBLE, "", "<folio>", sections.join("\n\n"), "</folio>", ""].join("\n");
}

const PREAMBLE = "Les citations sont des passages retenus de conversations passées ; les notes sont celles de l'utilisateur.";

function brinForAi(entry: FolioEntry): string {
  const attributes = [
    `source="${attribute(source(entry))}"`,
    `date="${day(entry.brin.createdAt)}"`,
    entry.brin.labels?.length ? `étiquettes="${attribute(entry.brin.labels.join(", "))}"` : ""
  ].filter(Boolean);
  const parts = [`<citation>\n${copy(entry)}\n</citation>`];
  if (entry.brin.note?.trim()) parts.push(`<note>\n${entry.brin.note.trim()}\n</note>`);
  return `<brin ${attributes.join(" ")}>\n${parts.join("\n")}\n</brin>`;
}

function brinMarkdown(entry: FolioEntry, labels: string[]): string[] {
  const lines = ["", copy(entry).split("\n").map(line => line ? "> " + line : ">").join("\n")];
  if (entry.brin.note?.trim()) lines.push("", "**Note :** " + entry.brin.note.trim());
  lines.push("", `— ${source(entry)}, ${longDay(entry.brin.createdAt)}${labels.length ? " · " + labels.map(label => "#" + label).join(" ") : ""}`);
  return lines;
}

/** A kept folio's parts, in the order chosen: brins, and the user's own text between them. */
export type FolioPart = { kind: "brin"; entry: FolioEntry } | { kind: "text"; markdown: string };

export interface KeptFolio {
  title: string;
  parts: FolioPart[];
  date?: string;
}

/** A kept folio for an AI: in its order, the user's text between <texte> tags. */
export function keptFolioForAi(folio: KeptFolio): string {
  const entries = folio.parts.flatMap(part => part.kind === "brin" ? [part.entry] : []);
  const head = [
    "---",
    "folio: " + yamlString(folio.title),
    "brins: " + entries.length,
    "conversations: " + new Set(entries.map(entry => entry.title + "\u0000" + entry.provider)).size,
    "composé: " + day(folio.date ?? new Date().toISOString()),
    "---"
  ].join("\n");
  const body = folio.parts.flatMap(part => {
    if (part.kind === "brin") return [brinForAi(part.entry)];
    const text = part.markdown.trim();
    return text ? [`<texte>\n${text}\n</texte>`] : [];
  });
  return [head, "", PREAMBLE + " Les textes sont aussi de l'utilisateur.", "", "<folio>", body.join("\n\n"), "</folio>", ""].join("\n");
}

/** A kept folio to read: its text as written, each brin quoted with its note and source. */
export function keptFolioMarkdown(folio: KeptFolio): string {
  const count = folio.parts.filter(part => part.kind === "brin").length;
  const lines = [`# ${folio.title}`, "", `${longDay(folio.date ?? new Date().toISOString())} · ${count} ${count > 1 ? "brins" : "brin"}`];
  for (const part of folio.parts) {
    if (part.kind === "brin") lines.push(...brinMarkdown(part.entry, part.entry.brin.labels ?? []));
    else if (part.markdown.trim()) lines.push("", part.markdown.trim());
  }
  return lines.join("\n") + "\n";
}

export function folioMarkdown(folio: Folio): string {
  const date = folio.date ?? new Date().toISOString();
  const count = folio.entries.length;
  const lines = [`# ${folio.title}`, "", `${longDay(date)} · ${count} ${count > 1 ? "brins" : "brin"}`];
  for (const section of folioSections(folio.entries)) {
    lines.push("", `## ${section.label}`);
    for (const entry of section.entries) lines.push(...brinMarkdown(entry, entry.brin.labels?.slice(1) ?? []));
  }
  return lines.join("\n") + "\n";
}

function source(entry: FolioEntry): string {
  return [providerNames[entry.provider], entry.title, entry.messageNumber ? "message " + entry.messageNumber : ""].filter(Boolean).join(" · ");
}

function copy(entry: FolioEntry): string {
  return plainImages(entry.brin.markdown || entry.brin.quote.exact).trim();
}

function longDay(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr").trim();
}
