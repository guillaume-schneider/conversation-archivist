// Brinfolio — MCP server: agent toolkit for the central base (read context, explore sources
// by [n.k] passages, and propose verified brins, fil deltas, memory proposals and deliverables).
//
// Deterministic safety rules enforced by this server:
// - Every cited passage or quote is verified word-for-word against its source message.
// - Validated fils and pinned memory items are never overwritten directly: agent writes only
//   create proposals (« Proposé » / « À examiner ») for human review.
// - Pass `--read-only` to expose only read tools.
//
// Speaks MCP over stdio: JSON-RPC 2.0, one message per line.
//
//   node brinfolio-mcp.mjs [--root <dossier de la base>] [--read-only]
//
// Without --root, the folder chosen for the central base (config.json, next to the host).
import { randomUUID } from "node:crypto";
import { open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { isCopyOf, loadRoot } from "./archivist-host.mjs";
import {
  extractFacts,
  findExactQuote,
  foldText,
  laterIso,
  lostFacts,
  makeBrinQuote,
  MAX_BRIN_TEXT,
  MAX_NOTE,
  MAX_STATEMENT,
  messageText,
  normalizeLabels,
  resolvePassage,
  splitPassages,
  ungroundedFacts
} from "./mcp-checks.mjs";

export const SERVER = { name: "brinfolio", version: "2.0.0" };
const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];

const statusWords = { validated: "validé", "to-check": "à vérifier", proposed: "proposé", replaced: "remplacé", dropped: "abandonné" };
const relationWords = {
  replaces: ["remplace", "remplacé par"], contradicts: ["contredit", "contredit par"], refines: ["précise", "précisé par"],
  "depends-on": ["dépend de", "requis par"], answers: ["répond à", "répondu par"]
};
const providerNames = {
  chatgpt: "ChatGPT", claude: "Claude", gemini: "Gemini", deepseek: "DeepSeek",
  perplexity: "Perplexity", mistral: "Mistral", "claude-code": "Claude Code", codex: "Codex", brinfolio: "Brinfolio"
};
const memoryKinds = new Set(["decision", "contrainte", "fait", "preference", "question", "ecartee", "resume"]);
const memoryOps = new Set(["distill", "update", "aside", "open", "close", "split"]);
const deliverableKinds = new Set(["doc", "pr", "spec", "other"]);
const QUOTE = 240;
const UNSOURCED_DAYS = 30;
const ID_RE = /^[\w-]{1,64}$/;

/* Reading and atomic writing of the central base. */

async function readJson(path) {
  try {
    return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
  } catch {
    return undefined;
  }
}

async function replaceFile(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (!["EPERM", "EACCES", "EBUSY"].includes(error?.code) || attempt >= 40) throw error;
      await new Promise(done => setTimeout(done, 50));
    }
  }
}

async function withLock(root, lockName, action) {
  const lock = join(root, lockName);
  for (let attempt = 0; ; attempt++) {
    try {
      const handle = await open(lock, "wx");
      await handle.close();
      break;
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      const age = await stat(lock).then(info => Date.now() - info.mtimeMs, () => 0);
      if (age > 30_000 || attempt > 200) await rm(lock, { force: true });
      else await new Promise(done => setTimeout(done, 25));
    }
  }
  try {
    return await action();
  } finally {
    await rm(lock, { force: true });
  }
}

async function writeJsonAtomic(path, data) {
  const tmp = `${path}.${process.pid}.${Date.now()}.part`;
  await writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
  await replaceFile(tmp, path);
}

/**
 * Reads all records (including tombstones) from a list file and its sync copies,
 * merged as the extension does: later updatedAt wins, deletion on a tie.
 */
async function readAllListRecords(root, file, field) {
  const names = [file, ...(await readdir(root).catch(() => [])).filter(name => isCopyOf(name, file))];
  const records = new Map();
  for (const name of names) {
    const data = await readJson(join(root, name));
    const list = Array.isArray(data) ? data : data?.[field];
    if (!Array.isArray(list)) continue;
    for (const record of list) {
      if (typeof record?.id !== "string" || typeof record.updatedAt !== "string") continue;
      const known = records.get(record.id);
      if (!known || record.updatedAt > known.updatedAt || (record.updatedAt === known.updatedAt && record.deleted)) {
        records.set(record.id, record);
      }
    }
  }
  return [...records.values()];
}

async function readList(root, file, field) {
  return (await readAllListRecords(root, file, field)).filter(record => !record.deleted);
}

async function updateListFile(root, file, field, mutate) {
  return withLock(root, `.${file}.lock`, async () => {
    const records = await readAllListRecords(root, file, field);
    const result = mutate(records);
    records.sort((a, b) => a.id.localeCompare(b.id));
    await writeJsonAtomic(join(root, file), { [field]: records });
    return result;
  });
}

async function readIndexMerged(root) {
  const index = (await readJson(join(root, "index.json"))) ?? {};
  const merged = index && typeof index === "object" && !Array.isArray(index) ? { ...index } : {};
  const copies = (await readdir(root).catch(() => [])).filter(name => isCopyOf(name, "index.json"));
  for (const name of copies) {
    const copy = await readJson(join(root, name));
    if (!copy || typeof copy !== "object" || Array.isArray(copy)) continue;
    for (const [key, entry] of Object.entries(copy)) {
      if (!entry || typeof entry.folder !== "string") continue;
      if (!merged[key] || (entry.updatedAt && (!merged[key].updatedAt || entry.updatedAt > merged[key].updatedAt))) {
        merged[key] = entry;
      }
    }
  }
  return merged;
}

export class Base {
  constructor(root) {
    this.root = root;
    this.archives = new Map();
  }

  async load() {
    if (!(await stat(this.root).then(info => info.isDirectory(), () => false))) {
      throw new Error("Dossier de la base introuvable : " + this.root);
    }
    const [fils, folders, folios, deliverables, index] = await Promise.all([
      readList(this.root, "fils.json", "fils"),
      readList(this.root, "folders.json", "folders"),
      readList(this.root, "folios.json", "folios"),
      readList(this.root, "deliverables.json", "deliverables"),
      readIndexMerged(this.root)
    ]);
    this.fils = fils.filter(fil => typeof fil.statement === "string" && statusWords[fil.status]);
    this.folders = folders.filter(folder => typeof folder.name === "string");
    this.folios = folios.filter(folio => typeof folio.title === "string" && Array.isArray(folio.items));
    this.deliverables = deliverables.filter(item => typeof item.path === "string");
    this.index = index;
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
    if (["none", "sans dossier", ""].includes(foldText(value))) return "none";
    const found = this.folders.find(folder => folder.id === value) ?? this.folders.find(folder => foldText(folder.name) === foldText(value));
    if (!found) throw new Error("Aucun dossier « " + value + " ». Dossiers : " + ["Sans dossier", ...this.folders.map(folder => folder.name)].join(", ") + ".");
    return found.id;
  }

  /** A conversation of the base, read once: its title, site, address, messages, brins and memory. */
  async archive(key) {
    if (this.archives.has(key)) return this.archives.get(key);
    const entry = this.index[key];
    let archive;
    if (entry && typeof entry.folder === "string" && !entry.folder.includes("..") && !entry.folder.includes("/") && !entry.folder.includes("\\")) {
      archive = await readJson(join(this.root, entry.folder, "conversation.json"));
    }
    this.archives.set(key, archive);
    return archive;
  }

  /** Persists an updated archive and bumps its index.json entry atomically. */
  async saveArchive(key, archive) {
    const entry = this.index[key];
    if (!entry || typeof entry.folder !== "string" || entry.folder.includes("..") || entry.folder.includes("/") || entry.folder.includes("\\")) {
      throw new Error("Conversation introuvable dans l’index : " + key);
    }
    const nextUpdatedAt = laterIso(archive.updatedAt ?? entry.updatedAt);
    archive.updatedAt = nextUpdatedAt;
    const convPath = join(this.root, entry.folder, "conversation.json");
    await writeJsonAtomic(convPath, archive);
    await withLock(this.root, ".index.lock", async () => {
      const current = await readIndexMerged(this.root);
      current[key] = { ...current[key], folder: entry.folder, updatedAt: nextUpdatedAt };
      await writeJsonAtomic(join(this.root, "index.json"), current);
      this.index = current;
    });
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

function short(text, length = QUOTE) {
  const flat = String(text ?? "").replace(/\s+/g, " ").trim();
  return flat.length > length ? flat.slice(0, length - 1).trimEnd() + "…" : flat;
}

function inFolder(item, folder) {
  return folder === undefined || (folder === "none" ? !item.folderId : item.folderId === folder);
}

function origin(passage) {
  return [passage.provider, passage.title, passage.messageNumber ? "message " + passage.messageNumber : ""].filter(Boolean).join(" · ");
}

function cleanStatement(statement) {
  const clean = String(statement ?? "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_STATEMENT);
  if (!clean) throw new Error("Indiquez un énoncé non vide.");
  return clean;
}

/* Tool definitions. */

const READ_TOOLS = [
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
  },
  {
    name: "search_sources",
    description: "Cherche des conversations et sessions d’agents archivées dans la base par mots (titre, messages, tags, projet, branche), dossier ou provenance. Renvoie leurs archive_key pour les lire avec read_passages.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Mots cherchés (tous doivent apparaître) ; vide pour lister les plus récentes." },
        folder: { type: "string", description: "Nom ou id du dossier ; « Sans dossier » pour les archives non classées." },
        provider: { type: "string", description: "Provenance : chatgpt, claude, gemini, claude-code, codex, brinfolio…" },
        limit: { type: "integer", minimum: 1, maximum: 50, description: "Nombre maximum de résultats (20 par défaut)." }
      },
      additionalProperties: false
    }
  },
  {
    name: "read_passages",
    description: "Lit une conversation découpée en passages numérotés [n.k] (message n, passage k) avec les faits repérés et les brins déjà retenus. Utilisez ces repères [n.k] dans propose_brin, propose_fil_delta et update_memory_delta.",
    inputSchema: {
      type: "object",
      properties: {
        archive_key: { type: "string", description: "Clé de la conversation (donnée par search_sources)." },
        from_message: { type: "integer", minimum: 1, description: "Premier message (1-indexé, défaut 1)." },
        to_message: { type: "integer", minimum: 1, description: "Dernier message (inclus, défaut from_message + 9)." },
        refs: { type: "array", items: { type: "string" }, description: "Liste ciblée de repères (ex. [\"2.1\", \"4.3\"]) au lieu d’une plage." },
        include_facts: { type: "boolean", description: "Inclure les faits repérés par message (oui par défaut)." }
      },
      required: ["archive_key"],
      additionalProperties: false
    }
  },
  {
    name: "list_review_items",
    description: "Liste tout ce qui attend un arbitrage humain (« À revoir » / « À examiner ») : fils proposés, fils à vérifier, fils validés contredits ou à source manquante/ancienne, et propositions de mémoire ouvertes.",
    inputSchema: {
      type: "object",
      properties: {
        folder: { type: "string", description: "Limiter à un dossier (nom ou id) ; absent pour toute la base." }
      },
      additionalProperties: false
    }
  },
  {
    name: "list_folios",
    description: "Liste les folios (dossiers de travail / livrables assemblés à partir de brins et de texte) de la base.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "get_folio",
    description: "Lit et exporte un folio complet (par id ou titre) avec tous ses brins résolus (citations, provenances, notes) et ses blocs Markdown.",
    inputSchema: {
      type: "object",
      properties: {
        folio: { type: "string", description: "L’id ou le titre du folio." },
        format: { type: "string", enum: ["markdown", "context"], description: "Format de sortie : markdown (défaut) ou context (balisé pour IA)." }
      },
      required: ["folio"],
      additionalProperties: false
    }
  }
];

const WRITE_TOOLS = [
  {
    name: "propose_brin",
    description: "Retient un brin dans une conversation à partir d’un repère [n.k] ou d’une citation vérifiée mot pour mot. Déduplique automatiquement si le passage est déjà retenu.",
    inputSchema: {
      type: "object",
      properties: {
        archive_key: { type: "string", description: "Clé de la conversation source." },
        passage_ref: { type: "string", description: "Repère [n.k] ou [n] donné par read_passages (ex. \"2.1\")." },
        message_number: { type: "integer", minimum: 1, description: "Numéro du message (1-indexé) si passage_ref n’est pas utilisé." },
        message_id: { type: "string", description: "Id du message si passage_ref et message_number ne sont pas utilisés." },
        quote: { type: "string", description: "Citation exacte (vérifiée mot pour mot dans le message) ; obligatoire sans passage_ref, ou sous-extrait exact du passage." },
        note: { type: "string", description: "Note courte expliquant pourquoi ce passage compte." },
        labels: { type: "array", items: { type: "string" }, description: "Étiquettes du brin (ex. [\"décision\", \"contrainte\"])." }
      },
      required: ["archive_key"],
      additionalProperties: false
    }
  },
  {
    name: "propose_fil_delta",
    description: "Propose un nouveau fil ou un delta sur un fil existant (add, refine, contradict, replace, close). Crée toujours un fil au statut « proposé » pour arbitrage humain : ne modifie jamais un fil validé.",
    inputSchema: {
      type: "object",
      properties: {
        op: { type: "string", enum: ["add", "refine", "contradict", "replace", "close"], description: "Type d’opération proposée." },
        statement: { type: "string", description: "Énoncé proposé du fil (ou raison de clôture pour close)." },
        folder: { type: "string", description: "Dossier (nom ou id) ; hérité du fil cible si absent." },
        target_fil_id: { type: "string", description: "Id du fil cible (requis pour refine, contradict, replace, close)." },
        labels: { type: "array", items: { type: "string" }, description: "Étiquettes du fil proposé." },
        sources: {
          type: "array",
          description: "Sources appuyant la proposition : brin existant (brin_id) ou passage vérifié mot pour mot (passage_ref ou message_number + quote).",
          items: {
            type: "object",
            properties: {
              archive_key: { type: "string" },
              brin_id: { type: "string" },
              passage_ref: { type: "string" },
              message_number: { type: "integer", minimum: 1 },
              quote: { type: "string" },
              note: { type: "string" }
            },
            required: ["archive_key"],
            additionalProperties: false
          }
        },
        relations: {
          type: "array",
          description: "Relations supplémentaires vers d’autres fils.",
          items: {
            type: "object",
            properties: {
              kind: { type: "string", enum: Object.keys(relationWords) },
              fil_id: { type: "string" }
            },
            required: ["kind", "fil_id"],
            additionalProperties: false
          }
        },
        strict_facts: { type: "boolean", description: "Si vrai, refuse la proposition si un fait chiffré/version/fichier/URL de l’énoncé est absent des sources." }
      },
      required: ["op", "statement"],
      additionalProperties: false
    }
  },
  {
    name: "update_memory_delta",
    description: "Propose une mise à jour de la mémoire d’une conversation (ajoutée dans « À examiner » pour arbitrage humain). Chaque citation est vérifiée mot pour mot ; un élément épinglé par l’utilisateur n’est jamais modifié directement.",
    inputSchema: {
      type: "object",
      properties: {
        archive_key: { type: "string", description: "Clé de la conversation." },
        op: { type: "string", enum: [...memoryOps], description: "Opération mémoire : distill, update, aside, open, close, split." },
        reason: { type: "string", description: "Justification courte affichée à l’utilisateur." },
        quotes: {
          type: "array",
          minItems: 1,
          description: "Passages exacts justifiant la proposition (vérifiés mot pour mot).",
          items: {
            type: "object",
            properties: {
              passage_ref: { type: "string" },
              message_number: { type: "integer", minimum: 1 },
              message_id: { type: "string" },
              text: { type: "string" }
            },
            additionalProperties: false
          }
        },
        text: { type: "string", description: "Texte de l’élément mémoire proposé (pour distill, update, open)." },
        kind: { type: "string", enum: [...memoryKinds], description: "Type d’élément : decision, contrainte, fait, preference, question, ecartee, resume." },
        target_item_id: { type: "string", description: "Id de l’élément mémoire ciblé (pour update, aside, close)." },
        message_number: { type: "integer", minimum: 1, description: "Numéro de message concerné (pour distill ou split)." }
      },
      required: ["archive_key", "op", "reason", "quotes"],
      additionalProperties: false
    }
  },
  {
    name: "link_deliverable",
    description: "Lie un livrable externe (page Markdown, CLAUDE.md, PR, spécification) aux fils et/ou folios qui l’alimentent, afin de tracer les dépendances documentaires.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Chemin du fichier ou URL du livrable (identifiant logique)." },
        title: { type: "string", description: "Titre lisible du livrable." },
        kind: { type: "string", enum: [...deliverableKinds], description: "Type : doc (défaut), pr, spec, other." },
        fil_ids: { type: "array", items: { type: "string" }, description: "Ids des fils utilisés dans ce livrable." },
        folio_ids: { type: "array", items: { type: "string" }, description: "Ids des folios utilisés dans ce livrable." },
        note: { type: "string", description: "Note facultative." }
      },
      required: ["path"],
      additionalProperties: false
    }
  }
];

export const tools = [...READ_TOOLS, ...WRITE_TOOLS];
const readOnlyToolNames = new Set(READ_TOOLS.map(tool => tool.name));

export function availableTools(readOnly = false) {
  return readOnly ? READ_TOOLS : tools;
}

export async function callTool(base, name, args = {}, { readOnly = false } = {}) {
  if (readOnly && !readOnlyToolNames.has(name)) {
    throw new Error("Serveur MCP démarré en mode lecture seule (--read-only) : outil « " + name + " » désactivé.");
  }
  switch (name) {
    case "list_folders": return listFolders(base);
    case "folder_context": return folderContext(base, args);
    case "search_fils": return searchFils(base, args);
    case "get_fil": return getFil(base, args);
    case "search_sources": return searchSources(base, args);
    case "read_passages": return readPassages(base, args);
    case "list_review_items": return listReviewItems(base, args);
    case "list_folios": return listFolios(base);
    case "get_folio": return getFolio(base, args);
    case "propose_brin": return proposeBrin(base, args);
    case "propose_fil_delta": return proposeFilDelta(base, args);
    case "update_memory_delta": return updateMemoryDelta(base, args);
    case "link_deliverable": return linkDeliverable(base, args);
    default: throw new Error("Outil inconnu : " + name);
  }
}

/* Read tools. */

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
  const terms = foldText(args.query ?? "").split(" ").filter(Boolean);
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
      const text = foldText(texts.join("\n"));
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
  const linked = base.deliverables.filter(item => Array.isArray(item.filIds) && item.filIds.includes(fil.id));
  if (linked.length) {
    lines.push("", "Livrables liés :", ...linked.map(item => `- [${item.kind ?? "doc"}] ${item.title ? item.title + " — " : ""}${item.path}`));
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}

async function searchSources(base, args) {
  const folder = args.folder ? base.findFolder(args.folder) : undefined;
  const providerWanted = args.provider ? foldText(args.provider) : undefined;
  const terms = foldText(args.query ?? "").split(" ").filter(Boolean);
  const limit = Math.max(1, Math.min(50, Number(args.limit) || 20));
  const matches = [];
  for (const [key, entry] of Object.entries(base.index)) {
    const archive = await base.archive(key);
    if (!archive) continue;
    if (!inFolder(archive, folder)) continue;
    if (providerWanted && foldText(archive.provider) !== providerWanted && foldText(providerNames[archive.provider] ?? "") !== providerWanted) continue;
    const title = archive.conversation?.title ?? "Conversation";
    const meta = [title, ...(archive.tags ?? []), archive.conversation?.project ?? "", archive.conversation?.branch ?? ""].join(" ");
    const messages = Array.isArray(archive.messages) ? archive.messages : [];
    const snippets = [];
    if (terms.length) {
      const allText = foldText(meta + "\n" + messages.map(messageText).join("\n"));
      if (!terms.every(term => allText.includes(term))) continue;
      for (let i = 0; i < messages.length && snippets.length < 2; i++) {
        const parts = splitPassages(messageText(messages[i]));
        for (let k = 0; k < parts.length && snippets.length < 2; k++) {
          const folded = foldText(parts[k]);
          if (terms.some(term => folded.includes(term))) {
            snippets.push(`[${i + 1}.${k + 1}] ${short(parts[k], 160)}`);
          }
        }
      }
    }
    const brinCount = (archive.brins ?? []).filter(brin => !brin.deleted).length;
    matches.push({
      key,
      title,
      provider: providerNames[archive.provider] ?? archive.provider ?? "?",
      folder: base.folderName(archive.folderId),
      updatedAt: archive.updatedAt ?? entry.updatedAt ?? "",
      messageCount: messages.length,
      brinCount,
      project: archive.conversation?.project,
      branch: archive.conversation?.branch,
      snippets
    });
  }
  if (!matches.length) return "Aucune source trouvée.";
  matches.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return matches.slice(0, limit).map(item => {
    const extra = [
      item.folder,
      `${item.messageCount} message${item.messageCount > 1 ? "s" : ""}`,
      item.brinCount ? `${item.brinCount} brin${item.brinCount > 1 ? "s" : ""}` : "",
      item.project ? `projet ${item.project}${item.branch ? " (" + item.branch + ")" : ""}` : ""
    ].filter(Boolean).join(" · ");
    const head = `- [${item.key}] ${item.provider} · ${item.title} — ${extra}`;
    return item.snippets.length ? head + "\n  " + item.snippets.join("\n  ") : head;
  }).join("\n") + (matches.length > limit ? `\n… et ${matches.length - limit} autres : affinez la recherche.` : "");
}

async function readPassages(base, args) {
  const archive = await base.archive(args.archive_key);
  if (!archive) throw new Error("Conversation introuvable : " + args.archive_key);
  const messages = Array.isArray(archive.messages) ? archive.messages : [];
  if (!messages.length) return `La conversation « ${archive.conversation?.title ?? args.archive_key} » ne contient aucun message.`;
  const includeFacts = args.include_facts !== false;
  const activeBrins = (archive.brins ?? []).filter(brin => !brin.deleted);
  const title = archive.conversation?.title ?? "Conversation";
  const provider = providerNames[archive.provider] ?? archive.provider ?? "?";
  const header = [
    `${provider} · ${title} (${args.archive_key})`,
    `Dossier : ${base.folderName(archive.folderId)} · ${messages.length} message${messages.length > 1 ? "s" : ""} · ${activeBrins.length} brin${activeBrins.length > 1 ? "s" : ""}`
  ];

  if (Array.isArray(args.refs) && args.refs.length) {
    const blocks = [];
    for (const ref of args.refs) {
      const resolved = resolvePassage(messages, ref);
      if (!resolved) {
        blocks.push(`${ref} : introuvable.`);
        continue;
      }
      const role = resolved.message.role === "user" ? "Vous" : (resolved.message.authorName ?? "Assistant");
      const foundFacts = includeFacts ? extractFacts(resolved.text) : [];
      blocks.push(`${resolved.ref} (${role}, id=${resolved.message.id})\n${resolved.text}` + (foundFacts.length ? `\nFaits repérés : ${foundFacts.join(", ")}` : ""));
    }
    return [...header, "", ...blocks].join("\n\n").replace(/\n{3,}/g, "\n\n");
  }

  const from = Math.max(1, Number(args.from_message) || 1);
  const to = Math.min(messages.length, Number(args.to_message) || Math.min(messages.length, from + 9));
  if (from > messages.length) throw new Error(`from_message (${from}) dépasse le nombre de messages (${messages.length}).`);
  const blocks = [];
  for (let n = from; n <= to; n++) {
    const message = messages[n - 1];
    const role = message.role === "user" ? "Vous" : (message.authorName ?? "Assistant");
    const parts = splitPassages(messageText(message));
    const lines = [`### Message ${n} — ${role} (id=${message.id})`];
    parts.forEach((part, idx) => lines.push(`[${n}.${idx + 1}] ${part}`));
    if (includeFacts) {
      const foundFacts = extractFacts(messageText(message));
      if (foundFacts.length) lines.push(`Faits repérés : ${foundFacts.join(", ")}`);
    }
    const msgBrins = activeBrins.filter(brin => brin.messageId === message.id);
    if (msgBrins.length) {
      lines.push("Brins déjà retenus : " + msgBrins.map(brin => `[${brin.id}] « ${short(brin.quote?.exact ?? "", 100)} »`).join(" ; "));
    }
    blocks.push(lines.join("\n"));
  }
  const footer = to < messages.length ? `\nMessages ${from}–${to} sur ${messages.length} (utilisez from_message=${to + 1} pour la suite).` : "";
  return [...header, "", blocks.join("\n\n"), footer].filter(Boolean).join("\n");
}

async function listReviewItems(base, args) {
  const folder = args.folder ? base.findFolder(args.folder) : undefined;
  const byId = new Map(base.fils.map(fil => [fil.id, fil]));
  const sections = [];

  const proposed = base.fils.filter(fil => inFolder(fil, folder) && fil.status === "proposed");
  if (proposed.length) {
    sections.push("## Fils proposés (" + proposed.length + ")\n" + proposed.map(fil =>
      `- [${fil.id}] ${short(fil.statement, 240)} — ${base.folderName(fil.folderId)} · ${(fil.sources?.length ?? 0)} source(s)`
    ).join("\n"));
  }

  const toCheck = base.fils.filter(fil => inFolder(fil, folder) && fil.status === "to-check");
  if (toCheck.length) {
    sections.push("## Fils à vérifier (" + toCheck.length + ")\n" + toCheck.map(fil =>
      `- [${fil.id}] ${short(fil.statement, 240)} — ${base.folderName(fil.folderId)}`
    ).join("\n"));
  }

  const alerts = [];
  const now = Date.now();
  for (const fil of base.fils) {
    if (!inFolder(fil, folder) || fil.status !== "validated") continue;
    const reasons = [];
    const contradicted = (fil.relations ?? []).some(rel => rel.kind === "contradicts" && byId.get(rel.filId)?.status === "validated")
      || base.fils.some(other => other.id !== fil.id && other.status === "validated" && (other.relations ?? []).some(rel => rel.kind === "contradicts" && rel.filId === fil.id));
    if (contradicted) reasons.push("contredit un autre fil validé");
    const proposedContra = base.fils.some(other => other.status === "proposed" && (other.relations ?? []).some(rel => (rel.kind === "contradicts" || rel.kind === "replaces") && rel.filId === fil.id));
    if (proposedContra) reasons.push("visé par une proposition de contradiction ou remplacement");
    let missingSources = 0;
    for (const src of fil.sources ?? []) {
      if (!(await base.passage(src))) missingSources++;
    }
    if (missingSources) reasons.push(`${missingSources} source(s) disparue(s)`);
    if (!(fil.sources?.length) && fil.createdAt && now - Date.parse(fil.createdAt) > UNSOURCED_DAYS * 86_400_000) {
      reasons.push(`sans source depuis plus de ${UNSOURCED_DAYS} jours`);
    }
    if (reasons.length) alerts.push(`- [${fil.id}] ${short(fil.statement, 200)} — ${reasons.join(" ; ")}`);
  }
  if (alerts.length) sections.push("## Fils validés à revoir (" + alerts.length + ")\n" + alerts.join("\n"));

  const memProposals = [];
  for (const key of Object.keys(base.index)) {
    const archive = await base.archive(key);
    if (!archive || !inFolder(archive, folder)) continue;
    const openOnes = (archive.memory?.proposals ?? []).filter(prop => !prop.deleted && prop.state === "open");
    for (const prop of openOnes) {
      const flag = prop.contradicts ? " [contredit un élément épinglé]" : "";
      memProposals.push(`- [${key} · ${prop.id}] (${prop.op})${flag} ${short(prop.text ?? prop.reason, 200)} — raison : ${short(prop.reason, 140)}`);
    }
  }
  if (memProposals.length) sections.push("## Propositions de mémoire à examiner (" + memProposals.length + ")\n" + memProposals.join("\n"));

  if (!sections.length) return "Aucun élément à revoir.";
  return sections.join("\n\n");
}

function listFolios(base) {
  if (!base.folios.length) return "Aucun folio dans cette base.";
  const sorted = [...base.folios].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return sorted.map(folio => {
    const brins = folio.items.filter(item => item.kind === "brin").length;
    const texts = folio.items.filter(item => item.kind === "text").length;
    return `- [${folio.id}] ${folio.title} — ${brins} brin(s), ${texts} bloc(s) texte · modifié ${folio.updatedAt}`;
  }).join("\n");
}

async function getFolio(base, args) {
  const wanted = String(args.folio ?? "").trim();
  const folio = base.folios.find(each => each.id === wanted) ?? base.folios.find(each => foldText(each.title) === foldText(wanted));
  if (!folio) throw new Error("Aucun folio « " + wanted + " ».");
  const format = args.format === "context" ? "context" : "markdown";
  const parts = [];
  for (const item of folio.items) {
    if (item.kind === "text") {
      if (item.markdown?.trim()) parts.push(item.markdown.trim());
    } else if (item.kind === "brin") {
      const passage = await base.passage({ archiveKey: item.archiveKey, brinId: item.brinId });
      if (!passage) {
        parts.push("> (ce brin n’existe plus)");
      } else if (format === "context") {
        parts.push(`<brin archive="${item.archiveKey}" id="${item.brinId}" source="${origin(passage).replace(/"/g, "&quot;")}">\n${passage.quote.trim()}${passage.note ? "\nNote : " + passage.note : ""}\n</brin>`);
      } else {
        parts.push(`> ${passage.quote.trim().replace(/\n/g, "\n> ")}\n— ${origin(passage)}${passage.note ? "\n*Note : " + passage.note + "*" : ""}`);
      }
    }
  }
  if (format === "context") {
    return [`---`, `folio: ${JSON.stringify(folio.title)}`, `id: ${JSON.stringify(folio.id)}`, `elements: ${folio.items.length}`, `---`, "", "<folio>", parts.join("\n\n"), "</folio>"].join("\n");
  }
  return `# ${folio.title}\n\n` + (parts.length ? parts.join("\n\n") : "(Folio vide)");
}

/* Write-safe proposal tools (deterministic anchoring + human arbitration preserved). */

function locateMessageAndQuote(archive, spec) {
  const messages = Array.isArray(archive.messages) ? archive.messages : [];
  let message;
  let messageNumber;
  let candidateQuote = typeof spec.quote === "string" ? spec.quote.trim() : (typeof spec.text === "string" ? spec.text.trim() : "");

  if (spec.passage_ref) {
    const resolved = resolvePassage(messages, spec.passage_ref);
    if (!resolved) throw new Error(`Repère de passage introuvable : « ${spec.passage_ref} » dans ${archive.key ?? "la conversation"}.`);
    message = resolved.message;
    messageNumber = resolved.messageNumber;
    if (!candidateQuote) candidateQuote = resolved.text;
  } else if (spec.message_number !== undefined) {
    const idx = Number(spec.message_number) - 1;
    if (!Number.isInteger(idx) || idx < 0 || idx >= messages.length) {
      throw new Error(`Message n°${spec.message_number} introuvable (la conversation compte ${messages.length} message(s)).`);
    }
    message = messages[idx];
    messageNumber = idx + 1;
  } else if (spec.message_id) {
    const idx = messages.findIndex(each => each.id === spec.message_id);
    if (idx === -1) throw new Error(`Message d’id « ${spec.message_id} » introuvable.`);
    message = messages[idx];
    messageNumber = idx + 1;
  } else {
    throw new Error("Indiquez passage_ref (ex. \"2.1\"), message_number ou message_id.");
  }

  if (!candidateQuote) throw new Error("Indiquez une citation (quote/text) ou un passage_ref valide.");
  const full = messageText(message);
  const found = findExactQuote(full, candidateQuote);
  if (!found) {
    throw new Error(`Citation introuvable mot pour mot dans le message ${messageNumber} : « ${short(candidateQuote, 120)} ».`);
  }
  const quote = makeBrinQuote(full, found.start, found.end);
  return { message, messageNumber, quote, markdown: full.slice(found.start, found.end).trim().slice(0, MAX_BRIN_TEXT) };
}

async function ensureBrin(base, archiveKey, spec, defaultLabels = ["proposé"]) {
  const archive = await base.archive(archiveKey);
  if (!archive) throw new Error("Conversation introuvable : " + archiveKey);
  const { message, messageNumber, quote, markdown } = locateMessageAndQuote(archive, spec);
  const brins = Array.isArray(archive.brins) ? archive.brins : (archive.brins = []);
  const existing = brins.find(brin => !brin.deleted && brin.messageId === message.id && foldText(brin.quote?.exact) === foldText(quote.exact));
  if (existing) return { brin: existing, created: false, messageNumber };

  const now = laterIso();
  const labels = normalizeLabels([...(spec.labels ?? []), ...defaultLabels]);
  const note = typeof spec.note === "string" && spec.note.trim() ? spec.note.trim().slice(0, MAX_NOTE) : undefined;
  const brin = {
    id: randomUUID(),
    messageId: message.id,
    quote,
    markdown,
    ...(note ? { note } : {}),
    ...(labels.length ? { labels } : {}),
    createdAt: now,
    updatedAt: now
  };
  brins.push(brin);
  await base.saveArchive(archiveKey, archive);
  return { brin, created: true, messageNumber };
}

async function proposeBrin(base, args) {
  const { brin, created, messageNumber } = await ensureBrin(base, args.archive_key, args, ["proposé"]);
  return [
    created ? `Brin créé : [${brin.id}]` : `Brin déjà existant réutilisé : [${brin.id}]`,
    `Source : ${args.archive_key} · message ${messageNumber}`,
    `Citation vérifiée : « ${short(brin.quote.exact, 240)} »`,
    brin.labels?.length ? `Étiquettes : ${brin.labels.join(", ")}` : "",
    brin.note ? `Note : ${brin.note}` : ""
  ].filter(Boolean).join("\n");
}

async function proposeFilDelta(base, args) {
  const op = args.op;
  if (!["add", "refine", "contradict", "replace", "close"].includes(op)) {
    throw new Error("Opération inconnue : " + op);
  }
  const statement = cleanStatement(args.statement);
  let target;
  if (op !== "add") {
    if (!args.target_fil_id) throw new Error(`target_fil_id est requis pour l’opération « ${op} ».`);
    target = base.fils.find(fil => fil.id === args.target_fil_id);
    if (!target) throw new Error("Fil cible introuvable : " + args.target_fil_id);
  } else if (args.target_fil_id) {
    target = base.fils.find(fil => fil.id === args.target_fil_id);
    if (!target) throw new Error("Fil cible introuvable : " + args.target_fil_id);
  }

  let folderId;
  if (args.folder) {
    const resolved = base.findFolder(args.folder);
    folderId = resolved === "none" ? undefined : resolved;
  } else if (target?.folderId) {
    folderId = target.folderId;
  }

  // Resolve and verify all sources (existing brins or exact passages/quotes).
  const sources = [];
  const sourceQuotes = [];
  const createdBrins = [];
  for (const src of Array.isArray(args.sources) ? args.sources : []) {
    if (src.brin_id) {
      if (!ID_RE.test(src.brin_id)) throw new Error("Identifiant de brin invalide : " + src.brin_id);
      const passage = await base.passage({ archiveKey: src.archive_key, brinId: src.brin_id });
      if (!passage) throw new Error(`Brin introuvable ou supprimé : ${src.archive_key} / ${src.brin_id}.`);
      if (!sources.some(each => each.archiveKey === src.archive_key && each.brinId === src.brin_id)) {
        sources.push({ archiveKey: src.archive_key, brinId: src.brin_id });
      }
      sourceQuotes.push(passage.quote);
    } else {
      const { brin, created } = await ensureBrin(base, src.archive_key, src, ["proposé"]);
      if (created) createdBrins.push(brin.id);
      if (!sources.some(each => each.archiveKey === src.archive_key && each.brinId === brin.id)) {
        sources.push({ archiveKey: src.archive_key, brinId: brin.id });
      }
      sourceQuotes.push(brin.quote.exact);
    }
  }

  // Deterministic fact checks.
  const warnings = [];
  const corpus = [...sourceQuotes, ...(target ? [target.statement] : [])];
  const ungrounded = corpus.length ? ungroundedFacts(statement, corpus) : [];
  if (ungrounded.length) {
    if (args.strict_facts) {
      throw new Error(`Faits absents des sources (strict_facts) : ${ungrounded.join(", ")}.`);
    }
    warnings.push(`Faits non retrouvés dans les sources : ${ungrounded.join(", ")}`);
  }
  const lost = target && (op === "refine" || op === "replace") ? lostFacts(target.statement, statement) : [];
  if (lost.length) {
    warnings.push(`Faits du fil cible absents de la proposition : ${lost.join(", ")}`);
  }

  // Build relations: a proposed fil never mutates its target directly.
  const relations = [];
  const addRelation = (kind, filId) => {
    if (!relationWords[kind]) throw new Error("Type de relation inconnu : " + kind);
    if (!base.fils.some(fil => fil.id === filId)) throw new Error("Fil relié introuvable : " + filId);
    if (!relations.some(rel => rel.kind === kind && rel.filId === filId)) relations.push({ kind, filId });
  };
  if (target) {
    const opRelation = { refine: "refines", contradict: "contradicts", replace: "replaces", close: "contradicts" }[op];
    if (opRelation) addRelation(opRelation, target.id);
  }
  for (const rel of Array.isArray(args.relations) ? args.relations : []) {
    addRelation(rel.kind, rel.fil_id);
  }

  const extraLabels = op === "close" ? ["à-clore"] : [];
  const labels = normalizeLabels([...(args.labels ?? []), ...extraLabels]);
  const now = laterIso();
  const newFil = {
    id: randomUUID(),
    statement,
    status: "proposed",
    ...(labels.length ? { labels } : {}),
    ...(folderId ? { folderId } : {}),
    sources,
    ...(relations.length ? { relations } : {}),
    createdAt: now,
    updatedAt: now
  };

  await updateListFile(base.root, "fils.json", "fils", records => {
    records.push(newFil);
  });

  const out = [
    `Proposition de fil enregistrée (${op}) : [${newFil.id}]`,
    `Statut : proposé (en attente d’arbitrage humain dans « À revoir »)`,
    `Dossier : ${base.folderName(folderId)}`,
    `Énoncé : ${newFil.statement}`,
    sources.length ? `Sources vérifiées : ${sources.length}${createdBrins.length ? ` (${createdBrins.length} brin(s) créé(s))` : ""}` : "Sources : aucune",
    relations.length ? `Relations : ${relations.map(rel => `${relationWords[rel.kind][0]} [${rel.filId}]`).join(", ")}` : "",
    warnings.length ? `Contrôle des faits :\n- ${warnings.join("\n- ")}` : "Contrôle des faits : OK"
  ];
  return out.filter(Boolean).join("\n");
}

async function updateMemoryDelta(base, args) {
  const archive = await base.archive(args.archive_key);
  if (!archive) throw new Error("Conversation introuvable : " + args.archive_key);
  if (!memoryOps.has(args.op)) throw new Error("Opération mémoire inconnue : " + args.op);
  const reason = String(args.reason ?? "").trim().slice(0, 500);
  if (!reason) throw new Error("Indiquez la raison (reason) de la proposition mémoire.");
  if (!Array.isArray(args.quotes) || !args.quotes.length) {
    throw new Error("Au moins une citation vérifiée (quotes) est requise.");
  }
  if (args.kind !== undefined && !memoryKinds.has(args.kind)) {
    throw new Error("Type d’élément mémoire inconnu : " + args.kind);
  }

  // Verify every quote word-for-word against its source message.
  const verifiedQuotes = args.quotes.map(spec => {
    const { message, quote } = locateMessageAndQuote(archive, spec);
    return { messageId: message.id, text: quote.exact };
  });

  const memory = archive.memory ?? { items: [], proposals: [], passes: [] };
  if (!Array.isArray(memory.items)) memory.items = [];
  if (!Array.isArray(memory.proposals)) memory.proposals = [];
  if (!Array.isArray(memory.passes)) memory.passes = [];

  let targetItem;
  if (args.target_item_id) {
    targetItem = memory.items.find(item => item.id === args.target_item_id && !item.deleted);
    if (!targetItem) throw new Error("Élément mémoire cible introuvable : " + args.target_item_id);
  }
  const contradictsPinned = Boolean(targetItem?.pinned);

  let messageId;
  if (args.message_number !== undefined) {
    const msg = (archive.messages ?? [])[Number(args.message_number) - 1];
    if (!msg) throw new Error(`Message n°${args.message_number} introuvable.`);
    messageId = msg.id;
  } else {
    messageId = verifiedQuotes[verifiedQuotes.length - 1].messageId;
  }

  const now = laterIso();
  const proposal = {
    id: randomUUID(),
    op: args.op,
    reason,
    quotes: verifiedQuotes,
    ...(contradictsPinned ? { contradicts: true } : {}),
    ...(typeof args.text === "string" && args.text.trim() ? { text: args.text.trim().slice(0, MAX_STATEMENT) } : {}),
    ...(args.kind ? { kind: args.kind } : {}),
    ...(targetItem ? { target: targetItem.id } : {}),
    ...(messageId ? { messageId } : {}),
    state: "open",
    engine: "mcp",
    createdAt: now,
    updatedAt: now
  };

  memory.proposals.push(proposal);
  archive.memory = memory;
  await base.saveArchive(args.archive_key, archive);

  return [
    `Proposition mémoire enregistrée : [${proposal.id}] (${proposal.op})`,
    `Conversation : ${args.archive_key}`,
    `État : en attente dans « À examiner »`,
    contradictsPinned ? `Protection : l’élément cible [${targetItem.id}] est épinglé par l’utilisateur — non modifié, marqué comme contradiction à arbitrer.` : "",
    proposal.text ? `Texte proposé : ${proposal.text}` : "",
    `Citations vérifiées mot pour mot : ${verifiedQuotes.length}`
  ].filter(Boolean).join("\n");
}

async function linkDeliverable(base, args) {
  const path = String(args.path ?? "").trim();
  if (!path) throw new Error("Indiquez le chemin ou l’URL du livrable (path).");
  const kind = args.kind ?? "doc";
  if (!deliverableKinds.has(kind)) throw new Error("Type de livrable inconnu : " + kind);

  const filIds = [...new Set((args.fil_ids ?? []).map(String))];
  for (const id of filIds) {
    if (!base.fils.some(fil => fil.id === id)) throw new Error("Fil introuvable : " + id);
  }
  const folioIds = [...new Set((args.folio_ids ?? []).map(String))];
  for (const id of folioIds) {
    if (!base.folios.some(folio => folio.id === id)) throw new Error("Folio introuvable : " + id);
  }
  if (!filIds.length && !folioIds.length) {
    throw new Error("Indiquez au moins un fil (fil_ids) ou un folio (folio_ids) à lier.");
  }

  const title = typeof args.title === "string" && args.title.trim() ? args.title.trim().slice(0, 200) : undefined;
  const note = typeof args.note === "string" && args.note.trim() ? args.note.trim().slice(0, 2000) : undefined;

  const saved = await updateListFile(base.root, "deliverables.json", "deliverables", records => {
    const existing = records.find(item => !item.deleted && foldText(item.path) === foldText(path));
    if (existing) {
      existing.kind = kind;
      if (title) existing.title = title;
      if (note !== undefined) existing.note = note;
      existing.filIds = [...new Set([...(existing.filIds ?? []), ...filIds])];
      existing.folioIds = [...new Set([...(existing.folioIds ?? []), ...folioIds])];
      existing.updatedAt = laterIso(existing.updatedAt);
      return { record: existing, created: false };
    }
    const now = laterIso();
    const record = {
      id: randomUUID(),
      path,
      kind,
      ...(title ? { title } : {}),
      ...(note ? { note } : {}),
      filIds,
      folioIds,
      createdAt: now,
      updatedAt: now
    };
    records.push(record);
    return { record, created: true };
  });

  return [
    saved.created ? `Livrable lié : [${saved.record.id}]` : `Livrable mis à jour : [${saved.record.id}]`,
    `Cible : [${saved.record.kind}] ${saved.record.title ? saved.record.title + " — " : ""}${saved.record.path}`,
    `Fils liés : ${saved.record.filIds.length} · Folios liés : ${saved.record.folioIds.length}`
  ].join("\n");
}

/* MCP over stdio. */

export async function respond(message, root, { readOnly = false } = {}) {
  const { id, method, params } = message ?? {};
  const reply = result => ({ jsonrpc: "2.0", id, result });
  const failure = (code, text) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message: text } });
  if (typeof method !== "string") return id === undefined ? undefined : failure(-32600, "Requête invalide");
  if (id === undefined) return undefined; // A notification (initialized, cancelled): nothing to say.
  const exposed = availableTools(readOnly);
  switch (method) {
    case "initialize":
      return reply({
        protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER,
        instructions: readOnly
          ? "Brinfolio garde les conversations de l’utilisateur avec ChatGPT, Claude, Gemini et ses agents de code. Ses fils sont ce qu’il tient pour établi dans chaque projet, avec les passages qui l’appuient. Lisez le contexte du projet (folder_context) avant d’y travailler ; ne tenez pas pour acquis un fil « à vérifier » ou « proposé »."
          : "Brinfolio garde les conversations de l’utilisateur et ses fils de connaissance vérifiés. Lisez folder_context avant de travailler sur un projet ; explorez les sources avec search_sources et read_passages ([n.k]) ; proposez des brins (propose_brin), des deltas de fils (propose_fil_delta) ou des propositions mémoire (update_memory_delta) toujours sourcés mot pour mot pour arbitrage humain. Ne tenez jamais pour acquis un fil « à vérifier » ou « proposé »."
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: exposed });
    case "tools/call": {
      const tool = exposed.find(each => each.name === params?.name);
      if (!tool) return failure(-32602, "Outil inconnu : " + params?.name);
      try {
        const base = await new Base(await root()).load();
        return reply({ content: [{ type: "text", text: await callTool(base, tool.name, params.arguments ?? {}, { readOnly }) }] });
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
  const readOnly = process.argv.includes("--read-only");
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
        const answer = await respond(each, root, { readOnly });
        if (answer) process.stdout.write(JSON.stringify(answer) + "\n");
      }
    });
  });
  lines.on("close", () => void queue.then(() => process.exit(0)));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main();
