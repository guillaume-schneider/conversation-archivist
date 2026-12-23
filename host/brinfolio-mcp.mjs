// Brinfolio — MCP server: the fils of the central base, read by Claude Code or another agent.
//
// Reads the base folder the extension writes (fils.json, folders.json, index.json and each
// conversation's conversation.json), and nothing else; writes nothing. Speaks MCP over stdio:
// JSON-RPC 2.0, one message per line.
//
//   node brinfolio-mcp.mjs [--root <dossier de la base>]
//
// Without --root, the folder chosen for the central base (config.json, next to the host).
import { readdir, readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { isCopyOf, loadRoot } from "./archivist-host.mjs";

export const SERVER = { name: "brinfolio", version: "1.0.0" };
const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];

const statusWords = { validated: "validé", "to-check": "à vérifier", proposed: "proposé", replaced: "remplacé", dropped: "abandonné" };
const relationWords = {
  replaces: ["remplace", "remplacé par"], contradicts: ["contredit", "contredit par"], refines: ["précise", "précisé par"],
  "depends-on": ["dépend de", "requis par"], answers: ["répond à", "répondu par"]
};
const providerNames = { chatgpt: "ChatGPT", claude: "Claude", gemini: "Gemini", deepseek: "DeepSeek", perplexity: "Perplexity", mistral: "Mistral", "claude-code": "Claude Code", brinfolio: "Brinfolio" };
const QUOTE = 240;

/* Reading the base. */

async function readJson(path) {
  try {
    return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
  } catch {
    return undefined;
  }
}

/**
 * A list file (fils.json, folders.json) with the copies a sync app may have made beside it,
 * merged as the extension does: the later version of each record wins, a deletion on a tie.
 */
async function readList(root, file, field) {
  const names = [file, ...(await readdir(root).catch(() => [])).filter(name => isCopyOf(name, file))];
  const records = new Map();
  for (const name of names) {
    const data = await readJson(join(root, name));
    const list = Array.isArray(data) ? data : data?.[field];
    if (!Array.isArray(list)) continue;
    for (const record of list) {
      if (typeof record?.id !== "string" || typeof record.updatedAt !== "string") continue;
      const known = records.get(record.id);
      if (!known || record.updatedAt > known.updatedAt || (record.updatedAt === known.updatedAt && record.deleted)) records.set(record.id, record);
    }
  }
  return [...records.values()].filter(record => !record.deleted);
}

export class Base {
  constructor(root) {
    this.root = root;
    this.archives = new Map();
  }

  async load() {
    const [fils, folders, index] = await Promise.all([
      readList(this.root, "fils.json", "fils"),
      readList(this.root, "folders.json", "folders"),
      readJson(join(this.root, "index.json"))
    ]);
    if (!(await stat(this.root).then(info => info.isDirectory(), () => false))) {
      throw new Error("Dossier de la base introuvable : " + this.root);
    }
    this.fils = fils.filter(fil => typeof fil.statement === "string" && statusWords[fil.status]);
    this.folders = folders.filter(folder => typeof folder.name === "string");
    this.index = index && typeof index === "object" ? index : {};
    return this;
  }

  folderName(id) {
    if (!id) return "Sans dossier";
    return this.folders.find(folder => folder.id === id)?.name ?? "Dossier supprimé";
  }

  /** A folder named by its id or its name (accents and case aside); "none" for « Sans dossier ». */
  findFolder(wanted) {
    const value = String(wanted ?? "").trim();
    if (!value) return undefined;
    if (["none", "sans dossier", ""].includes(fold(value))) return "none";
    const found = this.folders.find(folder => folder.id === value) ?? this.folders.find(folder => fold(folder.name) === fold(value));
    if (!found) throw new Error("Aucun dossier « " + value + " ». Dossiers : " + ["Sans dossier", ...this.folders.map(folder => folder.name)].join(", ") + ".");
    return found.id;
  }

  /** A conversation of the base, read once: its title, site, address and brins. */
  async archive(key) {
    if (this.archives.has(key)) return this.archives.get(key);
    const entry = this.index[key];
    let archive;
    if (entry && typeof entry.folder === "string" && !entry.folder.includes("..")) {
      archive = await readJson(join(this.root, entry.folder, "conversation.json"));
    }
    this.archives.set(key, archive);
    return archive;
  }

  /** A source's passage, with where it was said; undefined when the brin is gone. */
  async passage(source) {
    const archive = await this.archive(source.archiveKey);
    const brin = archive?.brins?.find(each => each.id === source.brinId && !each.deleted);
    if (!brin) return undefined;
    const number = (archive.messages ?? []).findIndex(message => message.id === brin.messageId) + 1;
    return {
      quote: brin.quote?.exact ?? "",
      note: brin.note,
      title: archive.conversation?.title ?? "Conversation",
      provider: providerNames[archive.provider] ?? archive.provider,
      url: archive.conversation?.url,
      messageNumber: number || undefined
    };
  }
}

function fold(text) {
  return String(text).normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr").replace(/\s+/g, " ").trim();
}

function short(text, length = QUOTE) {
  const flat = String(text).replace(/\s+/g, " ").trim();
  return flat.length > length ? flat.slice(0, length - 1).trimEnd() + "…" : flat;
}

function inFolder(fil, folder) {
  return folder === undefined || (folder === "none" ? !fil.folderId : fil.folderId === folder);
}

function origin(passage) {
  return [passage.provider, passage.title, passage.messageNumber ? "message " + passage.messageNumber : ""].filter(Boolean).join(" · ");
}

/* The tools. */

export const tools = [
  {
    name: "list_folders",
    description: "Liste les dossiers (projets) de la base Brinfolio, avec le nombre de fils de chacun par statut. Un fil est ce que l’utilisateur tient pour établi, dans ses mots, appuyé par des passages de ses conversations avec des IA.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "folder_context",
    description: "Le contexte d’un projet : ses fils validés (établis) et à vérifier, avec les passages de conversation qui les appuient et leurs relations. À lire avant de travailler sur ce projet. Les fils « à vérifier » restent à confirmer.",
    inputSchema: {
      type: "object",
      properties: {
        folder: { type: "string", description: "Le nom du dossier (ou son id) ; « Sans dossier » pour les fils hors dossier." },
        include_to_check: { type: "boolean", description: "Inclure les fils à vérifier (oui par défaut)." }
      },
      required: ["folder"],
      additionalProperties: false
    }
  },
  {
    name: "search_fils",
    description: "Cherche des fils par mots (dans leur énoncé, leurs étiquettes et les passages qui les appuient), dans un dossier ou partout, d’un statut donné ou en cours (validés, à vérifier, proposés).",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Les mots cherchés ; vide pour tous." },
        folder: { type: "string", description: "Le nom du dossier ; absent pour tous." },
        status: { type: "string", enum: Object.keys(statusWords), description: "Un statut ; absent pour ceux en cours." }
      },
      additionalProperties: false
    }
  },
  {
    name: "get_fil",
    description: "Un fil en entier : son énoncé, son statut, ses étiquettes, ses dates, chaque passage qui l’appuie avec sa conversation, et ses relations aux autres fils dans les deux sens.",
    inputSchema: { type: "object", properties: { id: { type: "string", description: "L’id du fil, donné par search_fils ou folder_context." } }, required: ["id"], additionalProperties: false }
  }
];

export async function callTool(base, name, args = {}) {
  switch (name) {
    case "list_folders": return listFolders(base);
    case "folder_context": return folderContext(base, args);
    case "search_fils": return searchFils(base, args);
    case "get_fil": return getFil(base, args);
    default: throw new Error("Outil inconnu : " + name);
  }
}

function listFolders(base) {
  const rows = [{ id: "none", name: "Sans dossier" }, ...base.folders.map(folder => ({ id: folder.id, name: folder.name }))].map(folder => {
    const fils = base.fils.filter(fil => inFolder(fil, folder.id));
    const counts = Object.keys(statusWords).flatMap(status => {
      const count = fils.filter(fil => fil.status === status).length;
      return count ? [count + " " + statusWords[status]] : [];
    });
    return { ...folder, total: fils.length, counts };
  }).filter(folder => folder.id !== "none" || folder.total);
  if (!rows.length) return "Aucun dossier ni fil dans cette base.";
  return rows.map(folder => `- ${folder.name} (id ${folder.id}) : ${folder.total ? folder.total + (folder.total > 1 ? " fils" : " fil") + " — " + folder.counts.join(", ") : "aucun fil"}`).join("\n");
}

async function folderContext(base, args) {
  const folder = base.findFolder(args.folder);
  if (!folder) throw new Error("Indiquez le dossier.");
  const statuses = args.include_to_check === false ? ["validated"] : ["validated", "to-check"];
  const here = base.fils.filter(fil => inFolder(fil, folder) && statuses.includes(fil.status));
  const ordered = statuses.flatMap(status => here.filter(fil => fil.status === status));
  const chosen = new Set(ordered.map(fil => fil.id));
  const byId = new Map(base.fils.map(fil => [fil.id, fil]));
  const blocks = [];
  for (const fil of ordered) {
    const attributes = [`id="${fil.id}"`, `statut="${statusWords[fil.status]}"`, fil.labels?.length ? `étiquettes="${fil.labels.join(", ").replace(/"/g, "&quot;")}"` : ""].filter(Boolean);
    const sources = [];
    for (const source of fil.sources ?? []) {
      const passage = await base.passage(source);
      if (passage) sources.push(`- ${origin(passage)} : « ${short(passage.quote)} »`);
    }
    const relations = (fil.relations ?? []).flatMap(relation => {
      const other = byId.get(relation.filId);
      return other && chosen.has(other.id) && relation.kind !== "replaces" && relationWords[relation.kind] ? [`- ${relationWords[relation.kind][0]} : « ${short(other.statement)} »`] : [];
    });
    blocks.push(`<fil ${attributes.join(" ")}>\n${fil.statement.trim()}`
      + (sources.length ? "\n<sources>\n" + sources.join("\n") + "\n</sources>" : "")
      + (relations.length ? "\n<relations>\n" + relations.join("\n") + "\n</relations>" : "")
      + "\n</fil>");
  }
  const name = base.folderName(folder === "none" ? undefined : folder);
  if (!blocks.length) return `Aucun fil ${statuses.length > 1 ? "validé ou à vérifier" : "validé"} dans « ${name} ».`;
  return [
    "---", "contexte: " + JSON.stringify(name), "fils: " + blocks.length, "---", "",
    "Ce que l'utilisateur tient pour établi dans ce projet, avec les passages qui l'appuient." + (statuses.length > 1 ? " Les fils « à vérifier » restent à confirmer." : ""),
    "", "<contexte>", blocks.join("\n\n"), "</contexte>"
  ].join("\n");
}

async function searchFils(base, args) {
  const folder = args.folder ? base.findFolder(args.folder) : undefined;
  if (args.status !== undefined && !statusWords[args.status]) throw new Error("Statut inconnu : " + args.status);
  const terms = fold(args.query ?? "").split(" ").filter(Boolean);
  const found = [];
  for (const fil of base.fils) {
    if (!inFolder(fil, folder)) continue;
    if (args.status ? fil.status !== args.status : !["validated", "to-check", "proposed"].includes(fil.status)) continue;
    if (terms.length) {
      const texts = [fil.statement, ...(fil.labels ?? [])];
      for (const source of fil.sources ?? []) {
        const passage = await base.passage(source);
        if (passage) texts.push(passage.quote, passage.note ?? "");
      }
      const text = fold(texts.join("\n"));
      if (!terms.every(term => text.includes(term))) continue;
    }
    found.push(fil);
  }
  if (!found.length) return "Aucun fil trouvé.";
  found.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return found.slice(0, 100).map(fil => {
    const sources = fil.sources?.length ?? 0;
    return `- [${fil.id}] (${statusWords[fil.status]}) ${short(fil.statement, 300)} — ${base.folderName(fil.folderId)} · ${sources ? sources + (sources > 1 ? " sources" : " source") : "sans source"}`;
  }).join("\n") + (found.length > 100 ? `\n… et ${found.length - 100} autres : précisez la recherche.` : "");
}

async function getFil(base, args) {
  const fil = base.fils.find(each => each.id === args.id);
  if (!fil) throw new Error("Aucun fil d’id « " + args.id + " ».");
  const lines = [
    fil.statement.trim(), "",
    ...[
      `Statut : ${statusWords[fil.status]}`,
      fil.labels?.length ? "Étiquettes : " + fil.labels.join(", ") : "",
      `Dossier : ${base.folderName(fil.folderId)}`,
      `Créé : ${fil.createdAt ?? "?"} · modifié : ${fil.updatedAt}`
    ].filter(Boolean)
  ];
  const sources = [];
  for (const source of fil.sources ?? []) {
    const passage = await base.passage(source);
    sources.push(passage
      ? `> ${passage.quote.trim().replace(/\n/g, "\n> ")}\n— ${origin(passage)}${passage.url ? " (" + passage.url + ")" : ""}${passage.note ? "\nNote : " + passage.note : ""}`
      : "> (ce brin n’existe plus)");
  }
  lines.push("", "Sources :", sources.length ? sources.join("\n\n") : "aucune");
  const byId = new Map(base.fils.map(each => [each.id, each]));
  const relations = [
    ...(fil.relations ?? []).map(relation => {
      const other = byId.get(relation.filId);
      return `- ${relationWords[relation.kind]?.[0] ?? relation.kind} ${other ? `[${other.id}] « ${short(other.statement, 200)} » (${statusWords[other.status]})` : "un fil supprimé"}`;
    }),
    ...base.fils.flatMap(other => (other.relations ?? []).filter(relation => relation.filId === fil.id)
      .map(relation => `- ${relationWords[relation.kind]?.[1] ?? relation.kind} [${other.id}] « ${short(other.statement, 200)} » (${statusWords[other.status]})`))
  ];
  if (relations.length) lines.push("", "Relations :", ...relations);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}

/* MCP over stdio. */

export async function respond(message, root) {
  const { id, method, params } = message ?? {};
  const reply = result => ({ jsonrpc: "2.0", id, result });
  const failure = (code, text) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message: text } });
  if (typeof method !== "string") return id === undefined ? undefined : failure(-32600, "Requête invalide");
  if (id === undefined) return undefined; // A notification (initialized, cancelled): nothing to say.
  switch (method) {
    case "initialize":
      return reply({
        protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER,
        instructions: "Brinfolio garde les conversations de l’utilisateur avec ChatGPT, Claude et Gemini. Ses fils sont ce qu’il tient pour établi dans chaque projet, avec les passages qui l’appuient. Lisez le contexte du projet (folder_context) avant d’y travailler ; ne tenez pas pour acquis un fil « à vérifier » ou « proposé »."
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools });
    case "tools/call": {
      const tool = tools.find(each => each.name === params?.name);
      if (!tool) return failure(-32602, "Outil inconnu : " + params?.name);
      try {
        const base = await new Base(await root()).load();
        return reply({ content: [{ type: "text", text: await callTool(base, tool.name, params.arguments ?? {}) }] });
      } catch (error) {
        return reply({ content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true });
      }
    }
    default:
      return failure(-32601, "Méthode inconnue : " + method);
  }
}

async function main() {
  const at = process.argv.indexOf("--root");
  const given = at !== -1 ? process.argv[at + 1] : undefined;
  // The base folder, read again at each call: it may be moved from the extension meanwhile.
  const root = async () => resolve(given ?? await loadRoot());
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  let queue = Promise.resolve();
  lines.on("line", line => {
    if (!line.trim()) return;
    queue = queue.then(async () => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON illisible" } }) + "\n");
        return;
      }
      for (const each of Array.isArray(message) ? message : [message]) {
        const answer = await respond(each, root);
        if (answer) process.stdout.write(JSON.stringify(answer) + "\n");
      }
    });
  });
  lines.on("close", () => void queue.then(() => process.exit(0)));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main();
