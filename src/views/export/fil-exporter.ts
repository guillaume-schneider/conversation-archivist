import type { RelationKind } from "../../data/fils";
import type { Provider } from "../../data/schema";
import { attribute, day, providerNames, yamlString } from "./ai-exporter";

/**
 * A folder's context: its fils (what the person holds as established, or still to check),
 * each with the passages that support it, as one text for an AI or to read. The established
 * first, then those to check, each group in the order given.
 */

export interface ContextSource {
  /** The passage, as retained. */
  quote: string;
  title: string;
  provider: Provider;
  messageNumber?: number;
}

export interface ContextFil {
  statement: string;
  status: "validated" | "to-check";
  labels?: string[];
  sources: ContextSource[];
  /** Its relations to other fils of the same context, named by their statement. */
  relations?: { kind: Exclude<RelationKind, "replaces">; statement: string }[];
}

export interface FolderContext {
  title: string;
  fils: ContextFil[];
  date?: string;
}

const statusNames = { validated: "validé", "to-check": "à vérifier" } as const;
const relationNames = { contradicts: "contredit", refines: "précise", "depends-on": "dépend de", answers: "répond à" } as const;
const QUOTE = 240;

export function contextForAi(context: FolderContext): string {
  const ordered = order(context.fils);
  const head = [
    "---",
    "contexte: " + yamlString(context.title),
    "fils: " + ordered.length,
    "composé: " + day(context.date ?? new Date().toISOString()),
    "---"
  ].join("\n");
  const body = ordered.map(fil => {
    const attributes = [`statut="${statusNames[fil.status]}"`, fil.labels?.length ? `étiquettes="${attribute(fil.labels.join(", "))}"` : ""].filter(Boolean);
    const sources = fil.sources.length
      ? "\n<sources>\n" + fil.sources.map(source => `- ${origin(source)} : « ${short(source.quote)} »`).join("\n") + "\n</sources>"
      : "";
    const relations = fil.relations?.length
      ? "\n<relations>\n" + fil.relations.map(relation => `- ${relationNames[relation.kind]} : « ${short(relation.statement)} »`).join("\n") + "\n</relations>"
      : "";
    return `<fil ${attributes.join(" ")}>\n${fil.statement.trim()}${sources}${relations}\n</fil>`;
  });
  return [
    head, "",
    "Ce que l'utilisateur tient pour établi dans ce projet, avec les passages qui l'appuient. Les fils « à vérifier » restent à confirmer.",
    "", "<contexte>", body.join("\n\n"), "</contexte>", ""
  ].join("\n");
}

export function contextMarkdown(context: FolderContext): string {
  const ordered = order(context.fils);
  const date = new Date(context.date ?? new Date().toISOString());
  const lines = [`# ${context.title}`, "", `${date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })} · ${ordered.length} ${ordered.length > 1 ? "fils" : "fil"}`];
  for (const [status, heading] of [["validated", "Établi"], ["to-check", "À vérifier"]] as const) {
    const group = ordered.filter(fil => fil.status === status);
    if (!group.length) continue;
    lines.push("", `## ${heading}`, "");
    for (const fil of group) {
      const labels = fil.labels?.length ? " " + fil.labels.map(label => "#" + label).join(" ") : "";
      lines.push(`- ${fil.statement.trim().replace(/\n+/g, " ")}${labels}`);
      for (const source of fil.sources) lines.push(`  - ${origin(source)} : « ${short(source.quote)} »`);
      for (const relation of fil.relations ?? []) lines.push(`  - *${relationNames[relation.kind]}* « ${short(relation.statement)} »`);
    }
  }
  return lines.join("\n") + "\n";
}

function order(fils: ContextFil[]): ContextFil[] {
  return [...fils.filter(fil => fil.status === "validated"), ...fils.filter(fil => fil.status === "to-check")];
}

function origin(source: ContextSource): string {
  return [providerNames[source.provider], source.title, source.messageNumber ? "message " + source.messageNumber : ""].filter(Boolean).join(" · ");
}

function short(quote: string): string {
  const flat = quote.replace(/\s+/g, " ").trim();
  return flat.length > QUOTE ? flat.slice(0, QUOTE - 1).trimEnd() + "…" : flat;
}
