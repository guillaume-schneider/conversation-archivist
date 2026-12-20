import { relationKinds, relationLabels, relationsTo, statusLabels, filStatuses, type Fil, type FilRelation, type FilSource, type FilStatus, type RelationKind } from "../../data/fils";
import type { Provider } from "../../data/schema";
import { providerNames, yamlString } from "./ai-exporter";

/**
 * Fils as a folder of Markdown files, one per fil, for Obsidian, Logseq or any editor: a YAML
 * header (its id, status, labels, folder, dates, sources and relations, enough to read it back),
 * its statement, the passages of its sources quoted with their origin, and its relations as
 * [[…]] links, both ways. An index lists them by status. Read back, a file gives its statement,
 * status and labels (what one changes in an editor); a fil unknown here comes whole.
 */

export interface SourcePassage {
  quote: string;
  title: string;
  provider: Provider;
  url?: string;
  messageNumber?: number;
}

export interface MarkdownFile {
  name: string;
  text: string;
}

export interface FilsMarkdownInput {
  /** The fils to write; relations toward fils not in it are named, without a link. */
  fils: Fil[];
  /** Every fil, for the relations' other end. */
  all: Fil[];
  passage(source: FilSource): SourcePassage | undefined;
  folderName(id: string | undefined): string;
  title: string;
}

/** Back from a word of the header: « validé » → "validated". */
const statusWords: Record<FilStatus, string> = { validated: "validé", "to-check": "à vérifier", proposed: "proposé", replaced: "remplacé", dropped: "abandonné" };
const INDEX = "Index";
const NAME = 80;

export function filsMarkdown(input: FilsMarkdownInput): MarkdownFile[] {
  const names = fileNames(input.fils);
  const link = (fil: Fil) => names.has(fil.id) ? `[[${names.get(fil.id)}]]` : `« ${oneLine(fil.statement, 120)} »`;
  const byId = new Map(input.all.map(fil => [fil.id, fil]));
  const files = input.fils.map(fil => {
    const head = [
      "---",
      "id: " + fil.id,
      "statut: " + statusWords[fil.status],
      fil.labels?.length ? "étiquettes: [" + fil.labels.map(yamlString).join(", ") + "]" : "",
      "dossier: " + yamlString(input.folderName(fil.folderId)),
      fil.folderId ? "dossier_id: " + fil.folderId : "",
      "créé: " + fil.createdAt,
      "modifié: " + fil.updatedAt,
      fil.sources.length ? "sources:\n" + fil.sources.map(source => "  - " + yamlString(source.archiveKey + "#" + source.brinId)).join("\n") : "",
      fil.relations?.length ? "relations:\n" + fil.relations.map(relation => "  - " + yamlString(relation.kind + " " + relation.filId)).join("\n") : "",
      "---"
    ].filter(Boolean);
    const body = ["", fil.statement.trim()];
    if (fil.sources.length) {
      body.push("", "## Sources");
      for (const source of fil.sources) {
        const passage = input.passage(source);
        if (!passage) { body.push("", "> *Ce brin n’existe plus.*"); continue; }
        const title = passage.url ? `[${passage.title.replace(/[[\]]/g, "")}](${passage.url})` : passage.title;
        const origin = [providerNames[passage.provider], title, passage.messageNumber ? "message " + passage.messageNumber : ""].filter(Boolean).join(" · ");
        body.push("", ...passage.quote.trim().split("\n").map(line => line.trim() ? "> " + line : ">"), ">", "> — " + origin);
      }
    }
    const relations = [
      ...(fil.relations ?? []).map(relation => {
        const other = byId.get(relation.filId);
        return `- ${relationLabels[relation.kind].from} ${other && !other.deleted ? link(other) : "un fil supprimé"}`;
      }),
      ...relationsTo(input.all.filter(each => !each.deleted), fil.id).map(({ kind, fil: other }) => `- ${relationLabels[kind].to} ${link(other)}`)
    ];
    if (relations.length) body.push("", "## Relations", "", ...relations);
    return { name: names.get(fil.id)! + ".md", text: head.join("\n") + "\n" + body.join("\n") + "\n" };
  });
  const index = [`# ${input.title}`, ""];
  for (const status of filStatuses) {
    const group = input.fils.filter(fil => fil.status === status);
    if (!group.length) continue;
    index.push(`## ${statusLabels[status]}`, "", ...group.map(fil => "- " + link(fil)), "");
  }
  if (!input.fils.length) index.push("Aucun fil.", "");
  return [{ name: INDEX + ".md", text: index.join("\n") }, ...files];
}

/** A name per fil, from its statement, unique, fit for a [[link]] and a file. */
function fileNames(fils: Fil[]): Map<string, string> {
  const taken = new Set([INDEX.toLocaleLowerCase("fr")]);
  const names = new Map<string, string>();
  for (const fil of fils) {
    const base = oneLine(fil.statement, NAME)
      .replace(/[<>:"/\\|?*#^[\]\x00-\x1f]/g, " ").replace(/\.+$/, "").replace(/^\.+/, "").replace(/\s+/g, " ").trim() || "Fil";
    let name = base;
    for (let n = 2; taken.has(name.toLocaleLowerCase("fr")); n++) name = `${base} (${n})`;
    taken.add(name.toLocaleLowerCase("fr"));
    names.set(fil.id, name);
  }
  return names;
}

function oneLine(text: string, length: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > length ? flat.slice(0, length - 1).trimEnd() + "…" : flat;
}

/** A fil read back from its file. */
export interface FilFromMarkdown {
  id: string;
  statement: string;
  status: FilStatus;
  labels: string[];
  folderId?: string;
  sources: FilSource[];
  relations: FilRelation[];
  createdAt?: string;
}

/**
 * Reads a file written by filsMarkdown, perhaps changed in an editor since. Undefined when it is
 * not one (no header, or no id): the index, a note of one's own.
 */
export function parseFilMarkdown(text: string): FilFromMarkdown | undefined {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) return undefined;
  const header = header_(match[1]!);
  const id = scalar(header.get("id"));
  if (!id || !/^[\w-]{1,64}$/.test(id)) return undefined;
  const statusWord = scalar(header.get("statut"))?.toLocaleLowerCase("fr");
  const status = (Object.keys(statusWords) as FilStatus[]).find(each => statusWords[each] === statusWord || each === statusWord) ?? "validated";
  // The statement: the body up to its first section.
  const statement = match[2]!.replace(/\r\n/g, "\n").split(/\n## (?:Sources|Relations)\s*\n/)[0]!.trim();
  const sources = list(header.get("sources")).flatMap(value => {
    const cut = value.lastIndexOf("#");
    return cut > 0 ? [{ archiveKey: value.slice(0, cut), brinId: value.slice(cut + 1) }] : [];
  });
  const relations = list(header.get("relations")).flatMap(value => {
    const [kind, filId] = value.split(/\s+/);
    return relationKinds.includes(kind as RelationKind) && filId ? [{ kind: kind as RelationKind, filId }] : [];
  });
  const folderId = scalar(header.get("dossier_id"));
  const createdAt = scalar(header.get("créé"));
  return {
    id, statement, status, labels: list(header.get("étiquettes")), sources, relations,
    ...(folderId ? { folderId } : {}), ...(createdAt && !Number.isNaN(Date.parse(createdAt)) ? { createdAt } : {})
  };
}

/** The header's keys, each with its raw value: what follows the colon, and the « - » lines under it. */
function header_(text: string): Map<string, string[]> {
  const keys = new Map<string, string[]>();
  let last: string[] | undefined;
  for (const line of text.split(/\r?\n/)) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && last) { last.push(item[1]!); continue; }
    const pair = /^([^\s:][^:]*):\s*(.*)$/.exec(line);
    if (!pair) continue;
    last = pair[2] ? [pair[2]] : [];
    keys.set(pair[1]!.trim(), last);
  }
  return keys;
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith("\"")) {
    try { return String(JSON.parse(trimmed)); } catch { return trimmed.slice(1, -1); }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) return trimmed.slice(1, -1).replace(/''/g, "'");
  return trimmed;
}

function scalar(values: string[] | undefined): string | undefined {
  const value = values?.[0];
  return value === undefined ? undefined : unquote(value);
}

/** A list, written [a, b] on its line or as « - » lines below. */
function list(values: string[] | undefined): string[] {
  if (!values?.length) return [];
  if (values.length === 1 && /^\[.*\]$/.test(values[0]!.trim())) {
    const inner = values[0]!.trim().slice(1, -1);
    try { return (JSON.parse("[" + inner + "]") as unknown[]).map(String); } catch { return inner.split(",").map(unquote).filter(Boolean); }
  }
  return values.map(unquote).filter(Boolean);
}
